import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseMarkdown, type Profile } from "../../src/core";
import { locateSourceChanges } from "../../src/core/sourceChanges";
import { diffLineChanges } from "../../src/shared/threeWayMerge";

/** Describe each change by its kind and the text of the node it points at. */
function changes(
  baseline: string,
  current: string,
  profile: Profile = "github",
): string[] {
  const snapshot = parseMarkdown(current, profile);
  return locateSourceChanges(baseline, snapshot, profile).map(
    ({ path, kind }) => {
      let node = snapshot.doc;
      for (const { index, count } of path) {
        expect(node.childCount).toBe(count);
        node = node.child(index);
      }
      const text = node.isAtom
        ? String(node.attrs.source).trim()
        : node.textBetween(0, node.content.size, "|");
      return `${kind} ${node.type.name}: ${text}`;
    },
  );
}

describe("locateSourceChanges", () => {
  it("reports nothing for equal text, line endings, or a byte order mark", () => {
    expect(changes("# A\n\nB\n", "# A\n\nB\n")).toEqual([]);
    expect(changes("# A\r\n\r\nB\r\n", "# A\n\nB")).toEqual([]);
    expect(changes("\uFEFF# A\n", "# A\n")).toEqual([]);
  });

  it("separates added, modified, and deleted blocks", () => {
    expect(changes("A\n\nC\n", "A\n\nB\n\nC\n")).toEqual([
      "added paragraph: B",
    ]);
    expect(changes("A\n\nB\n\nC\n", "A\n\nB2\n\nC\n")).toEqual([
      "modified paragraph: B2",
    ]);
    expect(changes("A\n\nB\n\nC\n", "A\n\nC\n")).toEqual([
      "deleted-before paragraph: C",
    ]);
    expect(changes("A\n\nB\n", "A\n")).toEqual(["deleted-after paragraph: A"]);
    expect(changes("A\n", "A\n\nB\n")).toEqual(["added paragraph: B"]);
    expect(changes("", "A\n")).toEqual(["added paragraph: A"]);
  });

  it("treats a changed line inside a block as a modification of the block", () => {
    expect(changes("a\nb\nc\n", "a\nc\n")).toEqual([
      "modified paragraph: a\nc",
    ]);
    expect(changes("```js\na\nb\n```\n", "```js\na\nx\nb\n```\n")).toEqual([
      "modified code_block: a\nx\nb",
    ]);
  });

  it("points at list items, nested items, and quoted blocks", () => {
    expect(changes("- a\n- b\n- c\n", "- a\n- B\n- c\n- d\n")).toEqual([
      "modified paragraph: B",
      "added paragraph: d",
    ]);
    expect(
      changes("1. a\n   - x\n   - y\n2. b\n", "1. a\n   - x\n   - y2\n2. b\n"),
    ).toEqual(["modified paragraph: y2"]);
    expect(changes("- [ ] a\n- [ ] b\n", "- [ ] a\n- [x] b\n")).toEqual([
      "modified paragraph: b",
    ]);
    expect(changes("> a\n>\n> b\n", "> a\n>\n> c\n")).toEqual([
      "modified paragraph: c",
    ]);
    expect(changes("- a\n- b\n\nEnd\n", "- a\n\nEnd\n")).toEqual([
      "deleted-after bullet_list: a",
    ]);
  });

  it("points at table rows and reports the delimiter row on the header", () => {
    const table = "| A | B |\n| - | - |\n| 1 | 2 |\n| 3 | 4 |\n";
    expect(changes(table, table.replace("3", "5"))).toEqual([
      "modified table_row: 5|4",
    ]);
    expect(changes(table, `${table}| 6 | 7 |\n`)).toEqual([
      "added table_row: 6|7",
    ]);
    expect(changes(table, table.replace("| - | - |", "| - | :-: |"))).toEqual([
      "modified table_row: A|B",
    ]);
    expect(changes(table, table.replace("| 1 | 2 |\n", ""))).toEqual([
      "deleted-before table_row: 3|4",
    ]);
  });

  it("does not lose changes to source that is not displayed", () => {
    expect(
      changes("A [x]\n\n[x]: /a\n\nB\n", "A [x]\n\n[x]: /b\n\nB\n"),
    ).toEqual(["modified paragraph: A x"]);
    expect(
      changes("A[^1]\n\n[^1]: one\n\nB\n", "A[^1]\n\n[^1]: two\n\nB\n"),
    ).toHaveLength(1);
    expect(changes("A\n***\nB\n", "A\n\n***\nB\n")).toEqual([
      "modified paragraph: A",
    ]);
    expect(changes("[x]: /a\n\nB\n", "[x]: /b\n\nB\n")).toEqual([
      "modified paragraph: B",
    ]);
  });

  it("locates blocks after front matter and materialized blank lines", () => {
    const source = "---\nt: 1\n---\n\n\n\nA\n\n\n\n\nB\n";
    expect(changes(source, source.replace("B", "C"))).toEqual([
      "modified paragraph: C",
    ]);
    expect(changes(source, source.replace("t: 1", "t: 2"))).toEqual([
      "modified raw_block: ---\nt: 2\n---",
    ]);
  });

  it("handles documents that became empty", () => {
    expect(changes("A\n", "")).toEqual(["deleted-before paragraph: "]);
  });

  it("stays complete when the diff exceeds its budget", () => {
    const base = Array.from({ length: 40 }, (_, index) => `a${index}`);
    const next = base.map((line, index) => (index % 3 === 0 ? "x" : line));
    expect(
      diffLineChanges(base, next, { maxWorkUnits: 10, maxTraceCells: 10 }),
    ).toEqual([{ baseStart: 0, baseEnd: 40, start: 0, end: 40 }]);
  });

  it("rebuilds the document from its line changes", () => {
    let seed = 7;
    const random = (limit: number): number => {
      seed = (seed * 48271) % 2147483647;
      return seed % limit;
    };
    for (let round = 0; round < 200; round += 1) {
      const base = Array.from({ length: random(14) }, () => `${random(4)}`);
      const next = Array.from({ length: random(14) }, () => `${random(4)}`);
      const rebuilt: string[] = [];
      let position = 0;
      for (const change of diffLineChanges(base, next)) {
        rebuilt.push(...base.slice(position, change.baseStart));
        expect(rebuilt.length).toBe(change.start);
        rebuilt.push(...next.slice(change.start, change.end));
        position = change.baseEnd;
      }
      expect([...rebuilt, ...base.slice(position)]).toEqual(next);
    }
  });

  it.each(
    readdirSync("tests/md")
      .filter((name) => /^(common|github|gitlab)-.*\.md$/.test(name))
      .map((name) => [name]),
  )("finds a change on any line of %s", (name) => {
    const profile = name.startsWith("common")
      ? "commonmark"
      : name.startsWith("gitlab")
        ? "gitlab"
        : "github";
    const source = readFileSync(`tests/md/${name}`, "utf8");
    const lines = source.split("\n");
    const step = Math.ceil(lines.length / 60);
    for (let line = 0; line < lines.length - 1; line += step) {
      const edited = [...lines];
      edited[line] = `${lines[line]} zqx`;
      const snapshot = parseMarkdown(edited.join("\n"), profile);
      const found = locateSourceChanges(source, snapshot, profile);
      // Text appended after a closing tag can become a block on the same line.
      expect(found.length, `line ${line + 1}`).toBeGreaterThan(0);
      expect(found.length, `line ${line + 1}`).toBeLessThan(3);
      const located = found.map(({ path }) => {
        let node = snapshot.doc;
        for (const { index, count } of path) {
          expect(node.childCount, `line ${line + 1}`).toBe(count);
          node = node.child(index);
        }
        return JSON.stringify(node.toJSON());
      });
      if (JSON.stringify(snapshot.doc.toJSON()).includes("zqx"))
        expect(located.join("\n"), `line ${line + 1}`).toContain("zqx");
    }
  });
});
