import type { Node as PMNode } from "prosemirror-model";
import { Plugin, PluginKey } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { isBlankSpacingNode, parseMarkdown, type Profile } from "../core";
import {
  locateSourceChanges,
  type SourceChange,
  type SourceChangeKind,
  type SourceChangePath,
} from "../core/sourceChanges";

const CHANGE_DELAY_MS = 250;
/** Distance from the text, clear of list markers and table row handles. */
const GUTTER_OFFSET = 36;
const MINIMUM_LEFT = 4;
const BAR_WIDTH = 3;

interface GitChangeMark {
  /** Position before the changed node. */
  readonly position: number;
  readonly kind: SourceChangeKind;
}

const gitChangesKey = new PluginKey<readonly GitChangeMark[]>(
  "markdownMintGitChanges",
);

interface GitChangesOptions {
  readonly markdown: () => string;
  readonly profile: () => Profile;
}

/**
 * Shows what differs from the staged Git content beside the document. The
 * markers live in a layer outside the editable DOM, so they cannot affect the
 * document, its layout, or its history.
 */
export class GitChangesController {
  readonly plugin: Plugin<readonly GitChangeMark[]>;
  private readonly layer: HTMLElement;
  private readonly resizeObserver: ResizeObserver | undefined;
  private view: EditorView | undefined;
  private baseline: string | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private frame: number | undefined;
  private compared:
    | {
        readonly baseline: string;
        readonly markdown: string;
        readonly profile: Profile;
        readonly doc: PMNode;
      }
    | undefined;

  constructor(
    panel: HTMLElement,
    private readonly options: GitChangesOptions,
  ) {
    const { ownerDocument } = panel;
    this.layer = ownerDocument.createElement("div");
    this.layer.className = "mm-git-changes";
    this.layer.setAttribute("aria-hidden", "true");
    panel.append(this.layer);
    const Observer = ownerDocument.defaultView?.ResizeObserver;
    if (Observer)
      // This runs after layout and before paint, so markers never lag a frame.
      this.resizeObserver = new Observer(() => this.layout());
    this.plugin = new Plugin<readonly GitChangeMark[]>({
      key: gitChangesKey,
      state: {
        init: () => [],
        apply: (transaction, marks) => {
          const next = transaction.getMeta(gitChangesKey) as
            readonly GitChangeMark[] | undefined;
          if (next) return next;
          if (!transaction.docChanged || marks.length === 0) return marks;
          // Keep the markers on their blocks until the next comparison.
          return marks
            .map((mark) => ({
              ...mark,
              position: transaction.mapping.map(mark.position),
            }))
            .filter((mark) => transaction.doc.nodeAt(mark.position) !== null);
        },
      },
      view: (view) => {
        this.view = view;
        this.resizeObserver?.observe(view.dom);
        return {
          update: (current, previous) => {
            if (
              current.state.doc !== previous.doc ||
              gitChangesKey.getState(current.state) !==
                gitChangesKey.getState(previous)
            )
              this.requestLayout();
          },
          destroy: () => {
            this.resizeObserver?.unobserve(view.dom);
            if (this.view === view) this.view = undefined;
          },
        };
      },
    });
  }

  destroy(): void {
    clearTimeout(this.timer);
    if (this.frame !== undefined)
      this.layer.ownerDocument.defaultView?.cancelAnimationFrame(this.frame);
    this.resizeObserver?.disconnect();
    this.layer.remove();
    this.view = undefined;
  }

  setBaseline(markdown: string | undefined): void {
    this.baseline = markdown;
    clearTimeout(this.timer);
    this.compare();
  }

  /** Compare again once the current burst of document changes has settled. */
  documentChanged(): void {
    if (this.baseline === undefined) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.compare(), CHANGE_DELAY_MS);
  }

  private compare(): void {
    const { view, baseline } = this;
    if (!view) return;
    if (view.composing) {
      // Leave the editor state alone until the IME has finished.
      this.timer = setTimeout(() => this.compare(), CHANGE_DELAY_MS);
      return;
    }
    let marks: readonly GitChangeMark[] = [];
    if (baseline === undefined) this.compared = undefined;
    else {
      const markdown = this.options.markdown();
      const profile = this.options.profile();
      const { doc } = view.state;
      if (
        this.compared?.baseline === baseline &&
        this.compared.markdown === markdown &&
        this.compared.profile === profile &&
        this.compared.doc === doc
      )
        return;
      this.compared = { baseline, markdown, profile, doc };
      try {
        const snapshot = parseMarkdown(markdown, profile);
        marks = markPositions(
          doc,
          snapshot.doc,
          locateSourceChanges(baseline, snapshot, profile),
        );
      } catch {
        // Unparseable source has its own error display and no block positions.
      }
    }
    if (marks.length === 0 && gitChangesKey.getState(view.state)?.length === 0)
      return;
    view.dispatch(
      view.state.tr
        .setMeta(gitChangesKey, marks)
        .setMeta("addToHistory", false),
    );
  }

  private requestLayout(): void {
    const window = this.layer.ownerDocument.defaultView;
    if (!window || this.frame !== undefined) return;
    // Most documents have no markers; give them no work on each keystroke.
    if (
      this.layer.childElementCount === 0 &&
      !(this.view && gitChangesKey.getState(this.view.state)?.length)
    )
      return;
    this.frame = window.requestAnimationFrame(() => {
      this.frame = undefined;
      this.layout();
    });
  }

  private layout(): void {
    const { view } = this;
    if (!view) return;
    const marks = gitChangesKey.getState(view.state) ?? [];
    if (marks.length === 0) {
      if (this.layer.childElementCount > 0) this.layer.replaceChildren();
      return;
    }
    const origin = this.layer.getBoundingClientRect();
    const editor = view.dom.getBoundingClientRect();
    const padding = Number.parseFloat(
      this.layer.ownerDocument.defaultView?.getComputedStyle(view.dom)
        .paddingLeft ?? "",
    );
    const left =
      editor.left -
      origin.left +
      Math.max(
        MINIMUM_LEFT,
        (Number.isFinite(padding) ? padding : 0) - GUTTER_OFFSET,
      );
    // Read every position before writing so that the browser lays out once.
    const bars = marks.flatMap(({ position, kind }) => {
      const dom = view.nodeDOM(position);
      if (!(dom instanceof HTMLElement)) return [];
      const rect = dom.getBoundingClientRect();
      if (rect.height === 0 || dom.closest(".mm-code-block-expanded"))
        return [];
      const top = rect.top - origin.top;
      const bar = this.layer.ownerDocument.createElement("div");
      bar.className = "mm-git-change";
      bar.dataset.change = kind;
      bar.style.left = `${left}px`;
      if (kind === "added" || kind === "modified") {
        bar.style.top = `${top}px`;
        bar.style.width = `${BAR_WIDTH}px`;
        bar.style.height = `${rect.height}px`;
      } else
        bar.style.top = `${kind === "deleted-before" ? top : top + rect.height}px`;
      return [bar];
    });
    this.layer.replaceChildren(...bars);
  }
}

/** Translate parsed block paths into positions in the live document. */
export function markPositions(
  live: PMNode,
  parsed: PMNode,
  changes: readonly SourceChange[],
): GitChangeMark[] {
  const blockIndex = alignBlocks(live, parsed);
  const starts: number[] = [];
  live.forEach((_node, offset) => starts.push(offset));
  const marks = new Map<string, GitChangeMark>();
  for (const { path, kind } of changes) {
    const top = blockIndex(path[0]?.index ?? 0);
    const start = top === undefined ? undefined : starts[top];
    if (top === undefined || start === undefined) continue;
    const target = descend(live.child(top), start, path.slice(1));
    const mark = {
      position: target.position,
      // A node that could not be divided as expected is shown as a whole.
      kind: target.exact ? kind : "modified",
    } satisfies GitChangeMark;
    marks.set(`${mark.position}:${mark.kind}`, mark);
  }
  return [...marks.values()];
}

function descend(
  block: PMNode,
  start: number,
  path: SourceChangePath,
): { position: number; exact: boolean } {
  let node = block;
  let position = start;
  for (const { index, count } of path) {
    if (node.childCount !== count) return { position, exact: false };
    position += 1;
    for (let sibling = 0; sibling < index; sibling += 1)
      position += node.child(sibling).nodeSize;
    node = node.child(index);
  }
  return { position, exact: true };
}

/**
 * The live document can hold empty paragraphs that are not in its source, such
 * as the line being written. Match the blocks around them.
 */
function alignBlocks(
  live: PMNode,
  parsed: PMNode,
): (index: number) => number | undefined {
  if (live.childCount === parsed.childCount) return (index) => index;
  const shorter = Math.min(live.childCount, parsed.childCount);
  let prefix = 0;
  while (prefix < shorter && live.child(prefix).eq(parsed.child(prefix)))
    prefix += 1;
  let suffix = 0;
  while (
    suffix < shorter - prefix &&
    live
      .child(live.childCount - suffix - 1)
      .eq(parsed.child(parsed.childCount - suffix - 1))
  )
    suffix += 1;
  const written = (doc: PMNode): number[] => {
    const indexes: number[] = [];
    for (let index = prefix; index < doc.childCount - suffix; index += 1)
      if (!isBlankSpacingNode(doc.child(index))) indexes.push(index);
    return indexes;
  };
  const liveBlocks = written(live);
  const parsedBlocks = written(parsed);
  return (index) => {
    if (index < prefix) return index;
    if (index >= parsed.childCount - suffix)
      return index + live.childCount - parsed.childCount;
    const order = parsedBlocks.indexOf(index);
    return order < 0
      ? undefined
      : liveBlocks[Math.min(order, liveBlocks.length - 1)];
  };
}
