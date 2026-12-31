import { describe, expect, it } from "vitest";
import {
  formatMarkdown,
  parseMarkdown,
  serializeMarkdown,
  type Profile,
} from "../../src/core/index";
import {
  acceptanceFixtures,
  blockTargets,
  cases,
  documentShape,
  editableFixtures,
  fixture,
  insertAtBlock,
  insertedText,
  profiles,
  semanticFixtures,
  sourceVariants,
  toLf,
} from "./source-preservation-helpers";

describe("Markdown source preservation without edits", () => {
  it.each(
    cases([
      ...editableFixtures,
      "github-markdown-test-suite/github-context-test.md",
    ]),
  )("round-trips %s byte for byte in %s", (name, profile) => {
    for (const [variant, source] of sourceVariants(name)) {
      const snapshot = parseMarkdown(source, profile);
      expect(
        serializeMarkdown(snapshot.doc, snapshot) === source,
        `${variant} source changed without an edit`,
      ).toBe(true);
    }
  });

  it("round-trips the 2,000 x 20 stress table byte for byte", () => {
    const source = fixture(
      "github-markdown-test-suite/stress/github-table-2000x20.md",
    );
    const snapshot = parseMarkdown(source, "github");

    expect(serializeMarkdown(snapshot.doc, snapshot) === source).toBe(true);
  });
});

describe("Source-only content beside an edit", () => {
  function editHeading(source: string, profile: Profile): string {
    const snapshot = parseMarkdown(source, profile);
    const target = blockTargets(snapshot.doc).find(
      ({ type }) => type === "heading",
    )!;
    return serializeMarkdown(insertAtBlock(snapshot, target), snapshot);
  }

  const preserved: Array<[string, string]> = [
    [
      "a footnote continuation after a one-word definition",
      "[^a]: 一つ目の脚注です。\n[^b]: **太字** を含む脚注です。  \n    同じ脚注の次の行です。\n[^c]: 三つ目\n\nEnd\n",
    ],
    [
      "blank lines between footnotes",
      "[^a]: first note\n\n[^b]: second note\n\n\n[^c]: third note\n\nEnd\n",
    ],
    ["a final footnote without a newline", "[^a]: last note"],
    ["a final footnote with a newline", "[^a]: last note\n"],
    [
      "footnotes between edited and later blocks",
      "[^a]: first note\n\nMiddle\n\n[^b]: second note\n\nEnd\n",
    ],
    [
      "reference definitions and comments",
      "[ref]: https://example.com/a?b=c 'Title'\n\n<!-- keep me -->\n\nEnd\n",
    ],
    [
      "fence markers and info strings",
      '~~~~js title="a b" {1,3}\nconst a = "```";\n~~~~\n\nEnd\n',
    ],
    [
      "relative images and Japanese paths",
      '![一](./画像/一.png)\n![two](<../two words.png> "Title")\n\nEnd\n',
    ],
    ["ordered list starts", "7) seven\n8) eight\n\n0. zero\n1. one\n\nEnd\n"],
    ["an unclosed fence", "```js\nconst open = true;\n"],
  ];

  it.each(
    preserved.flatMap(([label, rest]) =>
      profiles.map((profile): [string, Profile, string] => [
        label,
        profile,
        rest,
      ]),
    ),
  )("keeps %s in %s", (_label, profile, rest) => {
    const source = `---\ntitle: "x"\n---\n\n# Heading\n\nBody[^a]\n\n${rest}`;
    const expected = source.replace("# Heading", `# Heading ${insertedText}`);

    expect(editHeading(source, profile)).toBe(expected);
    expect(editHeading(source.replace(/\n/g, "\r\n"), profile)).toBe(
      expected.replace(/\n/g, "\r\n"),
    );
  });

  it.each(profiles)(
    "keeps blocks after a deeply nested list visible in %s",
    (profile) => {
      const levels = Array.from(
        { length: 20 },
        (_, level) => `${"  ".repeat(level)}- Level ${level + 1}`,
      );
      const source = `# Heading\n\n${levels.join("\n")}\n\n## After\n\nEnd\n`;
      const snapshot = parseMarkdown(source, profile);

      expect(documentShape(snapshot.doc)).toEqual([
        "heading:Heading",
        `bullet_list:${levels.map((level) => level.trim().slice(2)).join("|")}`,
        "heading:After",
        "paragraph:End",
      ]);
      const list = blockTargets(snapshot.doc)[1]!;
      const output = serializeMarkdown(insertAtBlock(snapshot, list), snapshot);
      expect(output).toContain("Level 20");
      expect(output.endsWith("\n\n## After\n\nEnd\n")).toBe(true);
    },
  );
});

describe("Markdown formatting", () => {
  /**
   * These documents contain syntax Prettier would rewrite inside a protected
   * atom, or a structure it cannot express in that profile. Formatting must
   * refuse them instead of returning changed content.
   */
  const refused = new Set([
    ...[
      "md/common-test.md",
      "md/github-test.md",
      "fixtures/semantic-common.md",
      "fixtures/semantic-github.md",
      "fixtures/semantic-gitlab.md",
    ].map((name) => `${name} commonmark`),
    ...["md/github-test-class-B.md", "md/gitlab-test-class-B.md"].flatMap(
      (name) => profiles.map((profile) => `${name} ${profile}`),
    ),
  ]);

  it.each(cases([...acceptanceFixtures, ...semanticFixtures]))(
    "is idempotent or refuses %s in %s",
    async (name, profile) => {
      const source = toLf(fixture(name));
      const options = { markdownProfile: profile } as Parameters<
        typeof formatMarkdown
      >[1];
      if (refused.has(`${name} ${profile}`)) {
        await expect(formatMarkdown(source, options)).rejects.toThrow(
          /formatting was skipped/iu,
        );
        return;
      }
      const formatted = await formatMarkdown(source, options);
      expect(await formatMarkdown(formatted, options)).toBe(formatted);
    },
  );
});
