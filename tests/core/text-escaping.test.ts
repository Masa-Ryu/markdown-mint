import { describe, expect, it } from "vitest";
import {
  parseMarkdown,
  schema,
  serializeMarkdown,
  type Profile,
} from "../../src/core/index";
import { profiles } from "./source-preservation-helpers";

/** Replace the only text of the block between two untouched paragraphs. */
function editMiddle(
  middle: string,
  text: string,
  profile: Profile = "github",
  after = "After.",
): { output: string; stable: boolean } {
  const snapshot = parseMarkdown(
    `Before 1.\n\n${middle}\n\n${after}\n`,
    profile,
  );
  const json = snapshot.doc.toJSON();
  let target = json.content[1];
  while (target.content) target = target.content[0];
  target.text = text;
  const doc = schema.nodeFromJSON(json);
  const output = serializeMarkdown(doc, snapshot);
  const prefix = "Before 1.\n\n";
  const suffix = `\n\n${after}\n`;
  expect(output.startsWith(prefix) && output.endsWith(suffix)).toBe(true);
  return {
    output: output.slice(prefix.length, -suffix.length),
    stable: parseMarkdown(output, profile).doc.eq(doc),
  };
}

describe("text escaping in edited blocks", () => {
  it.each(
    [
      "Version 1.2 (beta) is out!",
      "snake_case_name, a < b, x -> y, R&D = #123",
      "C:\\Users\\me + D:\\work",
      "費用は$5、[要確認] 10:30:45 から 1~2 時間。",
      "2 * 3 * 4 = 24",
      "https://example.com/a_b?x=1&y=2",
      "Well-known: e.g. foo.bar() - done.",
      "first line\n2.5 is a number, -1 too, #tag",
    ].flatMap((text) =>
      profiles.map((profile): [string, Profile] => [text, profile]),
    ),
  )("writes %j without backslashes in %s", (text, profile) => {
    expect(editMiddle("z", text, profile)).toEqual({
      output: text,
      stable: true,
    });
  });

  it.each([
    ["- item", "\\- item"],
    ["+ item", "\\+ item"],
    ["* item", "\\* item"],
    ["1. item", "1\\. item"],
    ["12) item", "12\\) item"],
    ["# title", "\\# title"],
    ["> quote", "\\> quote"],
    ["a\n===", "a\n\\==="],
    ["a\n---", "a\n\\-\\-\\-"],
    ["a | b\n- | -", "a | b\n\\- | \\-"],
    ["~~~js", "\\~\\~\\~js"],
    [":::note", "\\:::note"],
    ["term\n: definition", "term\n\\: definition"],
    ["*a* _b_ ~~c~~", "\\*a\\* \\_b\\_ \\~\\~c\\~\\~"],
    ["`code`", "\\`code\\`"],
    ["$x$ and $$y$$", "\\$x\\$ and \\$\\$y\\$\\$"],
    ["[link](url)", "\\[link](url)"],
    ["[a][b]", "\\[a][b]"],
    ["[a]: url", "\\[a]: url"],
    ["[^1]", "\\[^1]"],
    ["[x] task", "\\[x] task"],
    ["[TOC]", "\\[TOC]"],
    ["<b>x</b> <!-- y -->", "\\<b>x\\</b> \\<!-- y -->"],
    ["&amp; &#35;", "\\&amp; \\&#35;"],
    ["\\* a\\", "\\\\* a\\\\"],
    ["  indented", "&#32;&#32;indented"],
  ])("keeps %j literal", (text, expected) => {
    expect(editMiddle("z", text)).toEqual({ output: expected, stable: true });
  });

  it("escapes block markers only where a block can start", () => {
    expect(editMiddle("## z", "1. Intro - part #2")).toEqual({
      output: "## 1. Intro - part #2",
      stable: true,
    });
    expect(editMiddle("## z", "C #")).toEqual({
      output: "## C \\#",
      stable: true,
    });
    expect(editMiddle("- z", "- x")).toEqual({
      output: "- \\- x",
      stable: true,
    });
    const table = editMiddle("| z |\n| --- |\n| c |", "1. a|b");
    expect(table.output.split("\n")[0]).toBe("| 1. a\\|b |");
    expect(table.stable).toBe(true);
  });

  it("keeps brackets literal when the document defines references", () => {
    expect(editMiddle("z", "see [ref]", "github", "[ref]: /url")).toEqual({
      output: "see \\[ref]",
      stable: true,
    });
    // Without the previous source, definitions cannot be ruled out.
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [schema.text("see [ref]")]),
    ]);
    expect(serializeMarkdown(doc)).toBe("see \\[ref]");
  });

  it("does not let text pair with or extend neighbouring syntax", () => {
    const snapshot = parseMarkdown("z\n\nAfter\n");
    const doc = schema.node("doc", null, [
      schema.node("paragraph", null, [
        schema.text("5*3 wow!"),
        schema.text("a]b", [schema.mark("link", { href: "u" })]),
        schema.text(" and "),
        schema.text("em", [schema.mark("em")]),
      ]),
      schema.node("paragraph", null, [schema.text("After")]),
    ]);
    const output = serializeMarkdown(doc, snapshot);
    expect(output).toBe("5\\*3 wow\\![a\\]b](u) and *em*\n\nAfter\n");
    expect(parseMarkdown(output).doc.eq(doc)).toBe(true);
  });
});

describe("blocks beyond the parser nesting limit", () => {
  const levels = (count: number, indent = "  ", marker = "- "): string =>
    Array.from(
      { length: count },
      (_, level) => `${indent.repeat(level)}${marker}Level ${level + 1}`,
    ).join("\n");
  const sources: Array<[string, string]> = [
    ["a bullet list", levels(60)],
    ["an ordered list", levels(60, "   ", "1. ")],
    ["a loose list", levels(60).replace(/\n/g, "\n\n")],
    ["a returning list", `${levels(60)}\n  - Shallow again`],
    ["a quoted list", `> ${levels(60).replace(/\n/g, "\n> ")}`],
    ["a very deep list", levels(300)],
  ];

  it.each(
    sources.flatMap(([label, source]) =>
      profiles.map((profile): [string, Profile, string] => [
        label,
        profile,
        source,
      ]),
    ),
  )("keeps all content around %s in %s", (_label, profile, body) => {
    const snapshot = parseMarkdown(`${body}\n\n## After\n\nEnd\n`, profile);
    const last = snapshot.doc.childCount - 1;
    expect(snapshot.doc.child(last - 1).textContent).toBe("After");
    expect(snapshot.doc.child(last).textContent).toBe("End");

    const json = snapshot.doc.toJSON();
    let target = json.content[0];
    while (target.content) target = target.content[0];
    target.text = "Edited";
    const doc = schema.nodeFromJSON(json);
    const output = serializeMarkdown(doc, snapshot);
    expect(output.match(/Level \d+/g)).toEqual(
      body.match(/Level \d+/g)!.slice(1),
    );
    expect(output).toContain("Edited");
    expect(output.includes("Shallow again")).toBe(
      body.includes("Shallow again"),
    );
    expect(output.endsWith("\n\n## After\n\nEnd\n")).toBe(true);
    expect(parseMarkdown(output, profile).doc.eq(doc)).toBe(true);
  });
});
