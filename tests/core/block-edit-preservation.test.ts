import { EditorState } from "prosemirror-state";
import { describe, expect, it } from "vitest";
import { parseMarkdown, serializeMarkdown } from "../../src/core/index";
import {
  acceptanceFixtures,
  blockTargets,
  cases,
  documentShape,
  editableFixtures,
  fixture,
  insertAtBlock,
  insertedText,
  replacedSource,
  sampleTargets,
  semanticFixtures,
  toLf,
} from "./source-preservation-helpers";

/** The largest fixture reparses about 300 KB dozens of times. */
const timeout = 60_000;
/** Let Vitest report progress. It gives up on a worker blocked for a minute. */
const yieldToRunner = () => new Promise((done) => setImmediate(done));

describe("Markdown source preservation around one edit", () => {
  it.each(cases(editableFixtures))(
    "changes only the edited block of %s in %s",
    async (name, profile) => {
      const lf = toLf(fixture(name));
      for (const source of [lf, lf.replace(/\n/g, "\r\n")]) {
        const snapshot = parseMarkdown(source, profile);
        const targets = sampleTargets(
          blockTargets(snapshot.doc).filter((target) => target.textEnd >= 0),
        );
        expect(targets.length).toBeGreaterThan(0);
        for (const target of targets) {
          await yieldToRunner();
          const edited = insertAtBlock(snapshot, target);
          const output = serializeMarkdown(edited, snapshot);
          const label = `${target.type} at block ${target.index}`;

          expect(output, label).toContain(insertedText);
          expect(
            snapshot.blocks![target.index]!.source,
            `${label} replaced source outside its own block`,
          ).toContain(replacedSource(source, output));
          expect(
            documentShape(parseMarkdown(output, profile).doc),
            `${label} changed after saving and reopening`,
          ).toEqual(documentShape(edited));
        }
      }
    },
    timeout,
  );

  it.each(cases([...acceptanceFixtures, ...semanticFixtures]))(
    "keeps every other block and footnote of %s in %s when one is deleted",
    async (name, profile) => {
      const source = toLf(fixture(name));
      const snapshot = parseMarkdown(source, profile);
      for (const target of sampleTargets(blockTargets(snapshot.doc))) {
        await yieldToRunner();
        const state = EditorState.create({ doc: snapshot.doc });
        const edited = state.apply(
          state.tr.delete(target.start, target.start + target.node.nodeSize),
        ).doc;
        const output = serializeMarkdown(edited, snapshot);
        const label = `deleting ${target.type} at block ${target.index}`;
        let offset = 0;
        snapshot.blocks!.forEach((block, index) => {
          if (index === target.index) return;
          const body = block.body.trimEnd();
          const position = output.indexOf(body, offset);
          expect(
            position,
            `${label} lost block ${index}: ${body.slice(0, 80)}`,
          ).toBeGreaterThanOrEqual(0);
          offset = position + body.length;
        });
        for (const footnote of snapshot.footnotes ?? [])
          expect(output, `${label} lost a footnote`).toContain(footnote.source);
      }
    },
    timeout,
  );
});
