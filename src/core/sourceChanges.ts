import { createMarkdownIt, type MarkdownSnapshot, type Profile } from "./index";
import { diffLineChanges, type LineChange } from "../shared/threeWayMerge";

export type SourceChangeKind =
  "added" | "modified" | "deleted-before" | "deleted-after";

/** Child positions from the document down to one node, with sibling counts. */
export type SourceChangePath = ReadonlyArray<{
  readonly index: number;
  readonly count: number;
}>;

/** A change shown at the smallest node that has its own source lines. */
export interface SourceChange {
  readonly path: SourceChangePath;
  readonly kind: SourceChangeKind;
}

interface LineRange {
  readonly path: SourceChangePath;
  /** Zero-based first line, and the exclusive end without trailing blanks. */
  readonly start: number;
  readonly end: number;
}

interface ParsedRange {
  readonly start: number;
  readonly end: number;
  readonly children: readonly ParsedRange[];
}

const LIST_OR_TABLE = new Set([
  "bullet_list_open",
  "ordered_list_open",
  "blockquote_open",
  "table_open",
]);
const DIVISIBLE_KINDS = new Set([
  "bullet_list",
  "ordered_list",
  "blockquote",
  "table",
]);

export function sourceLines(source: string): string[] {
  const lines = source.replace(/^\uFEFF/u, "").split(/\r\n|\r|\n/u);
  // A final line ending terminates the last line instead of starting one.
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/**
 * Locate the differences between a baseline and a parsed document. Lists,
 * quotes, and tables are divided into items, blocks, and rows; every other
 * block is reported as a whole. A change to source that is not displayed, such
 * as a footnote definition, is reported on the block before it.
 */
export function locateSourceChanges(
  baseline: string,
  snapshot: MarkdownSnapshot,
  profile: Profile,
): SourceChange[] {
  const lines = sourceLines(snapshot.source);
  const changes = diffLineChanges(sourceLines(baseline), lines);
  if (changes.length === 0) return [];
  const ranges = lineRanges(snapshot, profile, lines, changes);
  const found = new Map<LineRange, Set<SourceChangeKind>>();
  const report = (range: LineRange, kind: SourceChangeKind): void => {
    const kinds = found.get(range) ?? new Set<SourceChangeKind>();
    kinds.add(kind);
    found.set(range, kinds);
  };
  if (ranges.length === 0) {
    const whole: SourceChangePath = [{ index: 0, count: 1 }];
    return [{ path: whole, kind: "deleted-before" }];
  }

  const added = new Uint8Array(lines.length);
  for (const change of changes)
    if (change.baseStart === change.baseEnd)
      added.fill(1, change.start, change.end);

  for (const change of changes) {
    const following = firstIndex(ranges, (range) => range.end > change.start);
    if (change.start === change.end) {
      const next = ranges[following];
      const previous = ranges[following - 1];
      if (next && next.start < change.start) report(next, "modified");
      else if (next && (next.start === change.start || !previous))
        report(next, "deleted-before");
      else if (previous && (previous.end === change.start || !next))
        report(previous, "deleted-after");
      else if (next) report(next, "deleted-before");
      continue;
    }
    let touched = false;
    let line = change.start;
    for (let index = following; ; index += 1) {
      const range = ranges[index];
      // Lines between two ranges are blank or belong to hidden source.
      const gapEnd = Math.min(change.end, range?.start ?? change.end);
      if (lines.slice(line, gapEnd).some((text) => text.trim() !== "")) {
        report(ranges[index - 1] ?? ranges[0]!, "modified");
        touched = true;
      }
      if (!range || range.start >= change.end) break;
      const wholeRangeAdded = lines
        .slice(range.start, range.end)
        .every(
          (text, offset) =>
            added[range.start + offset] === 1 ||
            (text.trim() === "" && range.end - range.start > 1),
        );
      report(range, wholeRangeAdded ? "added" : "modified");
      touched = true;
      line = Math.max(line, range.end);
    }
    if (!touched) report(ranges[following - 1] ?? ranges[0]!, "modified");
  }

  return [...found].flatMap(([{ path }, kinds]) => {
    // A new block whose hidden companion also changed is still a new block.
    if (kinds.has("added")) kinds.delete("modified");
    return [...kinds].map((kind) => ({ path, kind }));
  });
}

function firstIndex<T>(
  values: readonly T[],
  matches: (value: T) => boolean,
): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (matches(values[middle]!)) high = middle;
    else low = middle + 1;
  }
  return low;
}

function lineRanges(
  snapshot: MarkdownSnapshot,
  profile: Profile,
  lines: readonly string[],
  changes: readonly LineChange[],
): LineRange[] {
  const blocks = snapshot.blocks ?? [];
  const ranges: LineRange[] = [];
  let parser: ReturnType<typeof createMarkdownIt> | undefined;
  let line = lineEndings(snapshot.leading ?? "");
  blocks.forEach((block, index) => {
    const start = line;
    line += lineEndings(block.source);
    const path = [{ index, count: blocks.length }];
    if (block.body === "") {
      ranges.push({ path, start, end: Math.max(line, start + 1) });
      return;
    }
    const end = trimmedEnd(
      lines,
      start,
      start + sourceLines(block.body).length,
    );
    // Only a block that contains a change needs to be divided.
    const inside =
      changes[firstIndex(changes, (change) => change.end >= start)];
    if (
      !inside ||
      inside.start >= end ||
      !DIVISIBLE_KINDS.has(block.node.type.name)
    ) {
      ranges.push({ path, start, end });
      return;
    }
    parser ??= createMarkdownIt(profile);
    const parsed = parseRanges(parser, block.body);
    const before = ranges.length;
    if (parsed.length === 1)
      appendLeaves(ranges, parsed[0]!, path, start, lines);
    if (ranges.length === before) ranges.push({ path, start, end });
  });
  return ranges;
}

function appendLeaves(
  target: LineRange[],
  parsed: ParsedRange,
  path: SourceChangePath,
  offset: number,
  lines: readonly string[],
): void {
  if (parsed.children.length === 0) {
    const start = offset + parsed.start;
    target.push({
      path,
      start,
      end: trimmedEnd(lines, start, offset + parsed.end),
    });
    return;
  }
  parsed.children.forEach((child, index) =>
    appendLeaves(
      target,
      child,
      [...path, { index, count: parsed.children.length }],
      offset,
      lines,
    ),
  );
}

/** Read the nested line ranges of one list, quote, or table. */
function parseRanges(
  parser: ReturnType<typeof createMarkdownIt>,
  source: string,
): ParsedRange[] {
  const root: ParsedRange[] = [];
  const open: Array<{ level: number; children: ParsedRange[] }> = [
    { level: -1, children: root },
  ];
  for (const token of parser.parse(source, {})) {
    while (open.length > 1 && token.level <= open.at(-1)!.level) open.pop();
    const parent = open.at(-1)!;
    const isRow = token.type === "tr_open";
    const isItem = token.type === "list_item_open";
    const divisible = LIST_OR_TABLE.has(token.type) || isItem;
    if (
      !token.map ||
      token.nesting === -1 ||
      token.type === "inline" ||
      token.type === "thead_open" ||
      token.type === "tbody_open" ||
      (!isRow && token.level !== parent.level + 1)
    )
      continue;
    const children: ParsedRange[] = [];
    parent.children.push({ start: token.map[0], end: token.map[1], children });
    if (divisible) open.push({ level: token.level, children });
  }
  return root;
}

function lineEndings(source: string): number {
  return source.match(/\r\n|\r|\n/gu)?.length ?? 0;
}

function trimmedEnd(
  lines: readonly string[],
  start: number,
  end: number,
): number {
  let trimmed = Math.min(end, lines.length);
  while (trimmed > start + 1 && lines[trimmed - 1]!.trim() === "") trimmed -= 1;
  return Math.max(trimmed, start + 1);
}
