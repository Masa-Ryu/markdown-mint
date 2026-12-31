import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Node as PMNode } from "prosemirror-model";
import { EditorState } from "prosemirror-state";
import type { MarkdownSnapshot, Profile } from "../../src/core/index";

export const profiles = ["commonmark", "github", "gitlab"] as const;
export const acceptanceFixtures = [
  "md/common-test.md",
  "md/github-test.md",
  "md/github-test-class-B.md",
  "md/gitlab-test.md",
  "md/gitlab-test-class-B.md",
];
export const semanticFixtures = [
  "fixtures/semantic-common.md",
  "fixtures/semantic-github.md",
  "fixtures/semantic-gitlab.md",
];
const edgeCaseFixtures = [
  "crlf",
  "eof-code",
  "eof-image",
  "eof-table",
  "frontmatter-preservation",
  "unclosed-fence",
  "utf8-bom",
].map((name) => `github-markdown-test-suite/edge-cases/${name}.md`);
const suiteFixtures = [
  "github-markdown-test-suite/github-test.md",
  "github-markdown-test-suite/github-negative-test.md",
  "github-markdown-test-suite/stress/github-long-lines.md",
];
export const editableFixtures = [
  ...acceptanceFixtures,
  ...semanticFixtures,
  ...edgeCaseFixtures,
  ...suiteFixtures,
];
export const insertedText = "追記";
/** Blocks of one type edited per document, spread over the whole document. */
const samplesPerType = 3;

export function fixture(name: string): string {
  return readFileSync(
    fileURLToPath(new URL("../" + name, import.meta.url)),
    "utf8",
  );
}

export function toLf(source: string): string {
  return source.replace(/\r\n/g, "\n");
}

export function sourceVariants(name: string): Array<[string, string]> {
  const original = fixture(name);
  const lf = toLf(original);
  return [
    ["original", original],
    ["LF", lf],
    ["CRLF", lf.replace(/\n/g, "\r\n")],
    ["no final newline", lf.replace(/\n+$/u, "")],
    ["BOM", `\uFEFF${lf.replace(/^\uFEFF/u, "")}`],
  ];
}

export function cases(fixtures: string[]): Array<[string, Profile]> {
  return fixtures.flatMap((name) =>
    profiles.map((profile): [string, Profile] => [name, profile]),
  );
}

export interface BlockTarget {
  index: number;
  type: string;
  /** Document position of the block itself. */
  start: number;
  node: PMNode;
  /** End of the block's first text block, or -1 for an atom. */
  textEnd: number;
  isEmpty: boolean;
}

export function blockTargets(doc: PMNode): BlockTarget[] {
  const targets: BlockTarget[] = [];
  doc.forEach((node, start, index) => {
    let textEnd = -1;
    let isEmpty = false;
    const visit = (candidate: PMNode, position: number): boolean => {
      if (textEnd < 0 && candidate.isTextblock) {
        textEnd = position + 1 + candidate.content.size;
        isEmpty = candidate.content.size === 0;
      }
      return textEnd < 0;
    };
    if (visit(node, start))
      node.descendants((child, offset) => visit(child, start + 1 + offset));
    targets.push({
      index,
      type: node.type.name,
      start,
      node,
      textEnd,
      isEmpty,
    });
  });
  return targets;
}

/** Pick the first, middle, and last blocks of every node type. */
export function sampleTargets(targets: BlockTarget[]): BlockTarget[] {
  const byType = new Map<string, BlockTarget[]>();
  for (const target of targets) {
    const group = byType.get(target.type);
    if (group) group.push(target);
    else byType.set(target.type, [target]);
  }
  return [...byType.values()].flatMap((group) => {
    if (group.length <= samplesPerType) return group;
    return Array.from({ length: samplesPerType }, (_, index) => {
      const position = (index * (group.length - 1)) / (samplesPerType - 1);
      return group[Math.round(position)]!;
    });
  });
}

/** The part of `before` that an edit replaced to produce `after`. */
export function replacedSource(before: string, after: string): string {
  const shared = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < shared && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < shared - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  )
    suffix += 1;
  return before.slice(prefix, before.length - suffix);
}

/** Block types and visible text, independent of source-only attributes. */
export function documentShape(doc: PMNode): string[] {
  const shape: string[] = [];
  doc.forEach((node) =>
    shape.push(
      `${node.type.name}:${node.textBetween(0, node.content.size, "|", "*")}`,
    ),
  );
  return shape;
}

export function insertAtBlock(
  snapshot: MarkdownSnapshot,
  target: BlockTarget,
): PMNode {
  const state = EditorState.create({ doc: snapshot.doc });
  const text = target.isEmpty ? insertedText : ` ${insertedText}`;
  return state.apply(state.tr.insertText(text, target.textEnd)).doc;
}
