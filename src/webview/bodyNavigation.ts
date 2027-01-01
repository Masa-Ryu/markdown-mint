import type { Node as PMNode } from "prosemirror-model";
import { NodeSelection, Selection, TextSelection } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { BlockBoundarySelection, isBlockBoundary } from "./blockBoundary";

type Direction = -1 | 1;
type NavigationResult = "unhandled" | "handled-no-move" | "moved";
type CaretRect = { left: number; top: number; bottom: number };

export interface NavigationTarget {
  position: number;
  node: PMNode;
}

const structuralNodeTypes = new Set([
  "code_block",
  "details",
  "horizontal_rule",
  "raw_block",
]);

/** Classify an actual navigation target without treating every PM block alike. */
export function isStructuralNavigationTarget(node: PMNode): boolean {
  if (structuralNodeTypes.has(node.type.name)) return true;
  if (node.type.spec.tableRole === "table") return true;
  if (
    node.type.name === "paragraph" &&
    node.childCount === 1 &&
    node.firstChild?.type.name === "image"
  )
    return true;
  // Keep future raw/protected atomic block nodes structural without making
  // ordinary paragraphs, headings, lists, or blockquotes structural merely
  // because they belong to the `block` group.
  return Boolean(
    node.type.spec.atom && node.type.spec.group?.split(/\s+/).includes("block"),
  );
}

/** Only adjacent structural actual targets expose a virtual insertion gap. */
export function shouldStopAtStructuralGap(
  previous: NavigationTarget | null,
  next: NavigationTarget | null,
): boolean {
  return Boolean(
    previous &&
    next &&
    previous.position + previous.node.nodeSize === next.position &&
    isStructuralNavigationTarget(previous.node) &&
    isStructuralNavigationTarget(next.node),
  );
}

/** Return an insertion edge only for the first or last structural document child. */
export function structuralDocumentEdgeFor(
  origin: NavigationTarget | null,
  direction: Direction,
  position: number,
  doc: PMNode,
): number | null {
  if (!origin || !isBlockBoundary(doc, origin.position)) return null;
  if (!isStructuralNavigationTarget(origin.node)) return null;
  if (
    direction > 0 &&
    position === doc.content.size &&
    origin.position + origin.node.nodeSize === doc.content.size
  )
    return position;
  if (direction < 0 && position === 0 && origin.position === 0) return position;
  return null;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

function textareaCaret(value: string, offset: number): number {
  // Range rectangles are indexed by UTF-16 offsets, while a user caret must
  // not split a surrogate pair, combining sequence, or joined emoji.
  return offset >= value.length
    ? value.length
    : (graphemes.segment(value).containing(offset)?.index ?? offset);
}

function plainArrow(event: KeyboardEvent): boolean {
  return (
    /^Arrow(Left|Right|Up|Down)$/.test(event.key) &&
    !event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.isComposing &&
    event.keyCode !== 229
  );
}

/** A layout mirror uses the browser's own shaping and wrapping, including tabs,
 * proportional fonts and textarea padding. It exists only during a key event. */
export function withTextareaLayout<T>(
  editor: HTMLTextAreaElement,
  read: (caret: (offset: number) => CaretRect) => T,
): T | undefined {
  const owner = editor.ownerDocument;
  const window = owner.defaultView;
  const bounds = editor.getBoundingClientRect();
  if (!window || !bounds.width || !bounds.height) return undefined;
  const computed = window.getComputedStyle(editor);
  const mirror = owner.createElement("div");
  for (const property of [
    "font-family",
    "font-size",
    "font-style",
    "font-weight",
    "font-stretch",
    "font-variant",
    "font-feature-settings",
    "font-variation-settings",
    "line-height",
    "letter-spacing",
    "word-spacing",
    "text-indent",
    "text-align",
    "text-transform",
    "direction",
    "tab-size",
    "padding-top",
    "padding-right",
    "padding-bottom",
    "padding-left",
    "border-top-width",
    "border-right-width",
    "border-bottom-width",
    "border-left-width",
  ])
    mirror.style.setProperty(property, computed.getPropertyValue(property));
  Object.assign(mirror.style, {
    position: "fixed",
    visibility: "hidden",
    pointerEvents: "none",
    boxSizing: "border-box",
    borderStyle: "solid",
    margin: "0",
    left: `${bounds.left}px`,
    top: `${bounds.top - editor.scrollTop}px`,
    width: `${bounds.width}px`,
    height: "auto",
    minHeight: "0",
    whiteSpace: editor.wrap === "off" ? "pre" : "pre-wrap",
    overflowWrap: "break-word",
    wordBreak: "normal",
  });
  // A trailing zero-width character gives empty and newline-terminated values
  // a measurable final caret without changing the user's textarea value.
  const text = owner.createTextNode(`${editor.value}\u200b`);
  mirror.append(text);
  owner.body.append(mirror);
  const range = owner.createRange();
  try {
    return read((offset) => {
      const index = Math.max(0, Math.min(offset, editor.value.length));
      range.setStart(text, index);
      range.setEnd(text, index + 1);
      const rect = range.getBoundingClientRect();
      return {
        left: rect.left - editor.scrollLeft,
        top: rect.top,
        bottom: rect.bottom,
      };
    });
  } finally {
    mirror.remove();
  }
}

/** Find a caret on the requested displayed row. The search visits only the
 * target row after locating it logarithmically; it does not count newlines. */
function caretOnRow(
  length: number,
  caret: (offset: number) => CaretRect,
  top: number,
  goal: number,
): number {
  let low = 0;
  let high = length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (caret(mid).top < top - 1) low = mid + 1;
    else high = mid;
  }
  let best = low;
  let distance = Infinity;
  for (let index = low; index <= length; index += 1) {
    const rect = caret(index);
    if (rect.top > top + 1) break;
    const nextDistance = Math.abs(rect.left - goal);
    if (nextDistance < distance) {
      best = index;
      distance = nextDistance;
    }
  }
  return best;
}

const SELECTION_RESET_MS = 500;

export class BodyNavigation {
  private goalX: number | undefined;
  private readonly resetGoal = (): void => {
    this.goalX = undefined;
  };
  private readonly resetForKey = (event: Event): void => {
    if (
      !(event instanceof KeyboardEvent) ||
      (event.key !== "ArrowUp" && event.key !== "ArrowDown") ||
      !plainArrow(event)
    )
      this.resetGoal();
  };

  constructor(private readonly view: EditorView) {
    view.dom.addEventListener("pointerdown", this.resetGoal, true);
    view.dom.addEventListener("input", this.resetGoal, true);
    view.dom.addEventListener("keydown", this.resetForKey, true);
  }

  destroy(): void {
    this.view.dom.removeEventListener("pointerdown", this.resetGoal, true);
    this.view.dom.removeEventListener("input", this.resetGoal, true);
    this.view.dom.removeEventListener("keydown", this.resetForKey, true);
  }

  handleKeyDown(event: KeyboardEvent, composing = false): boolean {
    if (composing || !plainArrow(event) || !this.view.editable) return false;
    const target = event.target;
    const active = this.view.dom.ownerDocument.activeElement;
    if (
      (target instanceof Element &&
        target.closest("input,textarea,select,button")) ||
      (active instanceof Element &&
        this.view.dom.contains(active) &&
        active.closest("input,textarea,select,button"))
    )
      return false;
    const { selection } = this.view.state;
    const direction: Direction =
      event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 1;
    const vertical = event.key === "ArrowUp" || event.key === "ArrowDown";
    if (!vertical) this.resetGoal();
    let result: NavigationResult = "unhandled";
    if (selection instanceof BlockBoundarySelection) {
      result = this.moveFromBoundary(selection.head, direction, vertical);
    } else if (
      selection instanceof NodeSelection &&
      (selection.node.isBlock || selection.node.isAtom)
    ) {
      result = this.moveFromBlock(
        selection.from,
        selection.node,
        direction,
        vertical,
      );
    } else if (selection instanceof TextSelection && selection.empty) {
      // Table cell navigation remains owned by the existing table keymap.
      for (let depth = selection.$from.depth; depth > 0; depth -= 1)
        if (selection.$from.node(depth).type.spec.tableRole) return false;
      const block = selection.$from.parent;
      if (!block.isTextblock) return false;
      const position = selection.$from.before();
      let atBoundary: boolean;
      if (vertical) {
        this.captureGoal(selection.head);
        try {
          atBoundary = this.view.endOfTextblock(direction < 0 ? "up" : "down");
        } catch {
          return false;
        }
      } else {
        atBoundary =
          selection.$from.parentOffset ===
          (direction < 0 ? 0 : block.content.size);
      }
      if (atBoundary) {
        const nodeDOM = this.view.nodeDOM(position);
        // Expanded code shares the existing editor DOM: only prevent an exit
        // to the obscured document, retaining normal displayed-row movement.
        if (
          vertical &&
          block.type.name === "code_block" &&
          nodeDOM instanceof Element &&
          (nodeDOM.classList.contains("mm-code-block-expanded") ||
            Boolean(nodeDOM.querySelector(".mm-code-block-expanded")))
        ) {
          event.preventDefault();
          return true;
        }
        result = this.moveFromBlock(position, block, direction, vertical);
      }
      // Interior vertical motion belongs to the browser. It keeps the native
      // caret's visual-row and scroll behavior, including wrapped and
      // decorated code. We only take over when endOfTextblock() confirms that
      // the next arrow would leave this textblock.
    }
    if (result !== "unhandled") event.preventDefault();
    return result !== "unhandled";
  }

  moveFromTextarea(
    direction: "before" | "after",
    position: number,
    event?: KeyboardEvent,
  ): boolean {
    const block = this.view.state.doc.nodeAt(position);
    const editor = this.alertEditor(position);
    if (
      !block ||
      !editor ||
      !this.view.editable ||
      editor.selectionStart !== editor.selectionEnd ||
      (event && !plainArrow(event))
    )
      return false;
    const step: Direction = direction === "before" ? -1 : 1;
    const vertical = event?.key === "ArrowUp" || event?.key === "ArrowDown";
    if (!vertical) {
      this.resetGoal();
      if (editor.selectionStart !== (step < 0 ? 0 : editor.value.length))
        return false;
      return this.moveFromBlock(position, block, step, false) !== "unhandled";
    }
    return (
      withTextareaLayout(editor, (caret) => {
        const current = caret(editor.selectionStart);
        this.goalX ??= current.left;
        const edge = caret(step < 0 ? 0 : editor.value.length);
        if (Math.abs(current.top - edge.top) < 1)
          return (
            this.moveFromBlock(position, block, step, true) !== "unhandled"
          );
        let low = step < 0 ? 0 : editor.selectionStart + 1;
        let high = step < 0 ? editor.selectionStart : editor.value.length;
        while (low < high) {
          const mid = Math.floor((low + high) / 2);
          const sameOrBefore = caret(mid).top <= current.top + 1;
          if (step < 0 ? caret(mid).top < current.top - 1 : sameOrBefore)
            low = mid + 1;
          else high = mid;
        }
        const next = caret(step < 0 ? Math.max(0, low - 1) : low);
        const offset = caretOnRow(
          editor.value.length,
          caret,
          next.top,
          this.goalX,
        );
        const safeOffset = textareaCaret(editor.value, offset);
        editor.setSelectionRange(safeOffset, safeOffset);
        return true;
      }) ?? false
    );
  }

  /**
   * Leave an existing insertion boundary in one key press. Table navigation
   * uses this entry point because its keymap runs before the editor's general
   * keydown handler.
   */
  moveVerticallyFromBoundary(
    position: number,
    direction: Direction,
    goalPosition?: number,
  ): boolean {
    if (!isBlockBoundary(this.view.state.doc, position)) return false;
    if (goalPosition !== undefined) this.captureGoal(goalPosition);
    return this.moveFromBoundary(position, direction, true) !== "unhandled";
  }

  /**
   * Arrow navigation from a block edge shares the same actual-target graph as
   * the editor-level handler. A boundary is exposed only for adjacent
   * structural top-level targets.
   */
  moveFromBlockEdge(
    position: number,
    direction: Direction,
    vertical: boolean,
    goalPosition?: number,
  ): boolean {
    if (vertical && goalPosition !== undefined) this.captureGoal(goalPosition);
    return (
      this.moveFromPosition(
        position,
        direction,
        vertical,
        this.targetAtBlockEdge(position, direction),
      ) !== "unhandled"
    );
  }

  moveVerticallyFromBlockEdge(
    position: number,
    direction: Direction,
    goalPosition?: number,
  ): boolean {
    return this.moveFromBlockEdge(position, direction, true, goalPosition);
  }

  private captureGoal(position: number): void {
    if (this.goalX !== undefined) return;
    try {
      const rect = this.view.coordsAtPos(position);
      if (rect.bottom > rect.top) this.goalX = rect.left;
    } catch {
      /* No layout: preserve the native/default edge placement. */
    }
  }

  private targetForBlock(
    position: number,
    block: PMNode,
  ): NavigationTarget | null {
    const doc = this.view.state.doc;
    try {
      const resolved = doc.resolve(position);
      if (resolved.depth === 0) {
        const direct = doc.nodeAt(position);
        return direct === block ? { position, node: direct } : null;
      }
      return {
        position: resolved.before(1),
        node: resolved.node(1),
      };
    } catch {
      return null;
    }
  }

  private targetAtBlockEdge(
    position: number,
    direction: Direction,
  ): NavigationTarget | null {
    const doc = this.view.state.doc;
    if (!isBlockBoundary(doc, position)) return null;
    try {
      const resolved = doc.resolve(position);
      const node = direction > 0 ? resolved.nodeBefore : resolved.nodeAfter;
      if (!node) return null;
      return {
        position: direction > 0 ? position - node.nodeSize : position,
        node,
      };
    } catch {
      return null;
    }
  }

  private targetForSelection(selection: Selection): NavigationTarget | null {
    const doc = this.view.state.doc;
    try {
      if (selection.$from.depth === 0) {
        const node = doc.nodeAt(selection.from);
        return node ? { position: selection.from, node } : null;
      }
      return {
        position: selection.$from.before(1),
        node: selection.$from.node(1),
      };
    } catch {
      return null;
    }
  }

  private structuralBoundaryFor(
    origin: NavigationTarget | null,
    candidate: NavigationTarget | null,
    direction: Direction,
  ): number | null {
    const previous = direction < 0 ? candidate : origin;
    const next = direction < 0 ? origin : candidate;
    if (!shouldStopAtStructuralGap(previous, next)) return null;
    return next!.position;
  }

  private moveFromBlock(
    position: number,
    block: PMNode,
    direction: Direction,
    vertical: boolean,
  ): NavigationResult {
    const doc = this.view.state.doc;
    const origin = doc.resolve(position);
    let cursor = direction < 0 ? position : position + block.nodeSize;
    // An inline atom that occupies its paragraph is already the complete
    // displayed target. Skip the caret positions around its wrapper in every
    // direction so the next key reaches the adjacent actual block.
    if (
      block.isInline &&
      block.isAtom &&
      origin.parent.isTextblock &&
      origin.parent.childCount === 1
    )
      cursor = direction < 0 ? origin.before() : origin.after();
    return this.moveFromPosition(
      cursor,
      direction,
      vertical,
      this.targetForBlock(position, block),
    );
  }

  private moveFromBoundary(
    position: number,
    direction: Direction,
    vertical: boolean,
  ): NavigationResult {
    if (!isBlockBoundary(this.view.state.doc, position)) return "unhandled";
    return this.moveFromPosition(position, direction, vertical, null);
  }

  private moveFromPosition(
    position: number,
    direction: Direction,
    vertical: boolean,
    origin: NavigationTarget | null,
  ): NavigationResult {
    const doc = this.view.state.doc;
    let cursor = position;
    while (cursor >= 0 && cursor <= doc.content.size) {
      let selection = Selection.findFrom(doc.resolve(cursor), direction);
      if (!selection) {
        const documentEdge = structuralDocumentEdgeFor(
          origin,
          direction,
          direction > 0 ? doc.content.size : 0,
          doc,
        );
        if (documentEdge !== null) return this.selectBoundary(documentEdge);
        break;
      }
      // A collapsed structured Details remains one visible stop, regardless
      // of the depth of the hidden text position found by ProseMirror.
      for (let depth = 1; depth <= selection.$from.depth; depth += 1) {
        if (selection.$from.node(depth).type.name !== "details") continue;
        const container = selection.$from.before(depth);
        const dom = this.view.nodeDOM(container);
        if (
          dom instanceof HTMLElement &&
          dom.dataset.mmDetailsOpen === "false"
        ) {
          selection = NodeSelection.create(doc, container);
          break;
        }
      }
      selection = this.atomicInlineSelection(selection);
      if (selection instanceof NodeSelection) {
        const dom = this.view.nodeDOM(selection.from);
        if (dom instanceof HTMLElement && dom.hidden) {
          cursor = direction < 0 ? selection.from : selection.to;
          continue;
        }
      }
      if (
        selection instanceof TextSelection &&
        vertical &&
        this.goalX !== undefined
      )
        selection = this.textSelectionAtX(selection);

      const boundary = this.structuralBoundaryFor(
        origin,
        this.targetForSelection(selection),
        direction,
      );
      if (boundary !== null) return this.selectBoundary(boundary);

      if (selection instanceof NodeSelection) {
        const editor = this.alertEditor(selection.from);
        if (editor) {
          this.view.dispatch(
            this.view.state.tr
              .setSelection(selection)
              .setMeta("addToHistory", false),
          );
          editor.focus({ preventScroll: true });
          let offset = direction < 0 ? editor.value.length : 0;
          if (vertical && this.goalX !== undefined) {
            offset =
              withTextareaLayout(editor, (caret) =>
                caretOnRow(
                  editor.value.length,
                  caret,
                  caret(offset).top,
                  this.goalX!,
                ),
              ) ?? offset;
          }
          const safeOffset = textareaCaret(editor.value, offset);
          editor.setSelectionRange(safeOffset, safeOffset);
          editor.scrollIntoView?.({ block: "nearest" });
          return "moved";
        }
      }
      return this.select(selection);
    }
    return "handled-no-move";
  }

  /** A paragraph containing only an atom is one displayed atomic target. */
  private atomicInlineSelection(selection: Selection): Selection {
    if (!(selection instanceof TextSelection) || !selection.empty)
      return selection;
    const parent = selection.$from.parent;
    const atom = parent.childCount === 1 ? parent.firstChild : null;
    if (
      !parent.isTextblock ||
      !atom?.isAtom ||
      !["image", "raw_inline"].includes(atom.type.name) ||
      atom.type.spec.selectable === false
    )
      return selection;
    try {
      return NodeSelection.create(this.view.state.doc, selection.$from.start());
    } catch {
      return selection;
    }
  }

  private textSelectionAtX(selection: TextSelection): TextSelection {
    try {
      const rect = this.view.coordsAtPos(selection.head);
      const found = this.view.posAtCoords({
        left: this.goalX!,
        top: (rect.top + rect.bottom) / 2,
      });
      if (
        found &&
        this.view.state.doc.resolve(found.pos).sameParent(selection.$from)
      )
        return TextSelection.create(this.view.state.doc, found.pos);
    } catch {
      /* Fall back to the valid edge position in layout-less hosts. */
    }
    return selection;
  }

  private alertEditor(position: number): HTMLTextAreaElement | null {
    const node = this.view.state.doc.nodeAt(position);
    if (node?.type.name !== "raw_block" || node.attrs.kind !== "alert")
      return null;
    const dom = this.view.nodeDOM(position);
    return dom instanceof Element
      ? dom.querySelector<HTMLTextAreaElement>(".mm-alert-body-editor")
      : null;
  }

  private selectBoundary(position: number): NavigationResult {
    const doc = this.view.state.doc;
    if (!isBlockBoundary(doc, position)) return "unhandled";
    try {
      return this.select(new BlockBoundarySelection(doc.resolve(position)));
    } catch {
      return "unhandled";
    }
  }

  private select(selection: Selection): NavigationResult {
    const transaction = this.view.state.tr
      .setSelection(selection)
      .setMeta("addToHistory", false);
    this.view.dispatch(transaction.scrollIntoView());
    this.view.focus();
    if (selection instanceof NodeSelection) this.keepNodeSelection(selection);
    return "moved";
  }

  /**
   * Chromium can move the DOM selection around a non-editable block to the
   * start of the document right after it is set. ProseMirror only repairs this
   * shortly after focus, so restore it before ProseMirror reads the change.
   * The reset can follow the event for the intended selection, so keep listening.
   */
  private keepNodeSelection(selection: NodeSelection): void {
    const { view } = this;
    const { ownerDocument } = view.dom;
    const reset = new AbortController();
    const { signal } = reset;
    const stop = (): void => reset.abort();
    setTimeout(stop, SELECTION_RESET_MS);
    // The next input can move to the start of the document on purpose.
    for (const type of ["pointerdown", "mousedown", "keydown"])
      ownerDocument.addEventListener(type, stop, { capture: true, signal });
    ownerDocument.addEventListener(
      "selectionchange",
      () => {
        if (
          view.isDestroyed ||
          !view.hasFocus() ||
          !view.state.selection.eq(selection)
        )
          return;
        const current = ownerDocument.getSelection();
        if (!current?.isCollapsed || !current.anchorNode) return;
        if (!view.dom.contains(current.anchorNode)) return;
        const start = Selection.atStart(view.state.doc).from;
        if (view.posAtDOM(current.anchorNode, current.anchorOffset) === start)
          view.focus();
      },
      { capture: true, signal },
    );
  }
}
