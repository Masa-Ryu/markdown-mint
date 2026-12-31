import { history, redo, undo } from "prosemirror-history";
import { EditorState, type Transaction } from "prosemirror-state";
import { describe, expect, it } from "vitest";
import { parseMarkdown, serializeMarkdown } from "../../src/core";
import {
  deleteTableColumnAt,
  deleteTableRowAt,
  insertTableColumnAt,
  insertTableRowAt,
  moveTableColumnToBoundary,
  moveTableRowToBoundary,
} from "../../src/webview/tableCommands";
import { matrixToTsv, parseTsv } from "../../src/webview/tableClipboard";

type Dispatch = (transaction: Transaction) => void;
type TableOperation = (
  state: EditorState,
  tablePos: number,
  dispatch: Dispatch,
) => boolean;

const before = '---\ntitle: "x"\n---\n\nBefore [ref][r]\n\n';
const after = "\n\n<!-- keep -->\n\n[r]: https://example.com\n\nAfter\n";
const table = (rows: string[][]): string => {
  const line = (cells: string[]): string => `| ${cells.join(" | ")} |`;
  const [header, ...body] = rows;
  return [
    line(header!),
    line([":---", ":---:", "---:"].slice(0, header!.length)),
    ...body.map(line),
  ].join("\n");
};
const rows = [
  ["A", "B", "C"],
  ["a1", "**b1**", "`c1`"],
  ["a2", "日本語", "x \\| y"],
];

/** Compare cells rather than padding, which regenerated tables may change. */
function cellsOf(source: string): string[][] {
  return source
    .split("\n")
    .filter((line) => line.startsWith("|"))
    .map((line) =>
      line
        .slice(1, -1)
        .split(/(?<!\\)\|/u)
        .map((cell) => cell.trim().replace(/^:?-+:?$/u, "-")),
    )
    .filter((cells) => cells.some((cell) => cell !== "-"));
}

const operations: Array<[string, TableOperation, string[][]]> = [
  [
    "inserting a row",
    (state, pos, dispatch) => insertTableRowAt(state, pos, 2, dispatch),
    [rows[0]!, rows[1]!, ["", "", ""], rows[2]!],
  ],
  [
    "deleting a row",
    (state, pos, dispatch) => deleteTableRowAt(state, pos, 1, dispatch),
    [rows[0]!, rows[2]!],
  ],
  [
    "moving a row",
    (state, pos, dispatch) =>
      moveTableRowToBoundary(state, pos, 1, 3, dispatch),
    [rows[0]!, rows[2]!, rows[1]!],
  ],
  [
    "inserting a column",
    (state, pos, dispatch) => insertTableColumnAt(state, pos, 1, dispatch),
    rows.map(([a, b, c]) => [a!, "", b!, c!]),
  ],
  [
    "deleting a column",
    (state, pos, dispatch) => deleteTableColumnAt(state, pos, 1, dispatch),
    rows.map(([a, , c]) => [a!, c!]),
  ],
  [
    "moving a column",
    (state, pos, dispatch) =>
      moveTableColumnToBoundary(state, pos, 0, 3, dispatch),
    rows.map(([a, b, c]) => [b!, c!, a!]),
  ],
];

describe("table operation history", () => {
  it.each(operations)(
    "makes %s one undo step and leaves the surrounding source alone",
    (_label, operation, expectedRows) => {
      const source = before + table(rows) + after;
      const snapshot = parseMarkdown(source, "github");
      let state = EditorState.create({
        doc: snapshot.doc,
        plugins: [history()],
      });
      let tablePos = -1;
      state.doc.forEach((node, offset) => {
        if (node.type.spec.tableRole === "table") tablePos = offset;
      });
      const dispatch: Dispatch = (transaction) => {
        state = state.apply(transaction);
      };

      expect(operation(state, tablePos, dispatch)).toBe(true);
      const changed = serializeMarkdown(state.doc, snapshot);
      expect(changed.startsWith(before)).toBe(true);
      expect(changed.endsWith(after)).toBe(true);
      expect(cellsOf(changed)).toEqual(expectedRows);

      expect(undo(state, dispatch)).toBe(true);
      expect(serializeMarkdown(state.doc, snapshot)).toBe(source);
      expect(undo(state, dispatch)).toBe(false);

      expect(redo(state, dispatch)).toBe(true);
      expect(serializeMarkdown(state.doc, snapshot)).toBe(changed);
    },
  );
});

describe("table clipboard edges", () => {
  it.each([
    ["trailing empty columns", "a\t\t\nb\tc\t\n"],
    ["leading empty cells", "\t\tx\ny\t\t\n"],
    ["a fully empty column", "a\t\tb\nc\t\td\n"],
  ])("keeps %s through a TSV round trip", (_label, tsv) => {
    const matrix = parseTsv(tsv);

    expect(matrix?.values.map((row) => row.length)).toEqual([3, 3]);
    expect(parseTsv(matrixToTsv(matrix!))).toEqual(matrix);
  });
});
