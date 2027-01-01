import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { waitForServer } from "./wait-for-server.mjs";

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const port = Number(process.env.MM_GIT_BROWSER_TEST_PORT ?? "4178");
const baseUrl = `http://127.0.0.1:${port}`;
const output = resolve(repository, "output/playwright/git-changes");

const staged = `# Release notes

This paragraph stays the same.

This paragraph will change.

This paragraph will be deleted.

- First item
- Second item
- Third item

| Name | Value |
| ---- | ----- |
| A    | 1     |
| B    | 2     |

\`\`\`js
const value = 1;
\`\`\`

The end.
`;
const current = staged
  .replace("will change", "has changed")
  .replace("This paragraph will be deleted.\n\n", "")
  .replace("- Second item", "- Second item, edited")
  .replace("- Third item\n", "- Third item\n- Fourth item\n")
  .replace("| B    | 2     |", "| B    | 3     |\n| C    | 4     |")
  .replace("value = 1", "value = 2")
  .replace("The end.", "A new paragraph.\n\nThe end.");

async function settle(page) {
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
}

async function load(page, markdown, profile = "github") {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.markdownMint?.view);
  await page.evaluate(
    ([source, selected]) =>
      window.__markdownMintHarness.deliverExternal(source, selected),
    [markdown, profile],
  );
  await settle(page);
}

async function setBaseline(page, markdown) {
  await page.evaluate((source) => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: {
          protocolVersion: 1,
          type: "git-baseline",
          ...(source === undefined ? {} : { markdown: source }),
        },
      }),
    );
  }, markdown);
  await settle(page);
}

/** List each marker with the text of the line of the document beside it. */
async function markers(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll(".mm-git-change")].map((bar) => {
      const box = bar.getBoundingClientRect();
      const editor = document.querySelector(".mm-rich-panel .ProseMirror");
      const beside = [
        ...editor.querySelectorAll("h1, p, tr, .mm-code-block"),
      ].filter((element) => {
        const target = element.getBoundingClientRect();
        return (
          !(element.tagName === "P" && element.closest("td, th")) &&
          Math.abs(target.top - box.top) < 1 &&
          Math.abs(target.height - box.height) < 1
        );
      });
      return {
        kind: bar.dataset.change,
        beside: beside.map((element) => element.textContent.trim()).join("/"),
        center: box.top + box.height / 2,
        right: box.right,
        background: getComputedStyle(bar).backgroundColor,
      };
    }),
  );
}

async function testMarkersSitBesideTheirBlocks(page) {
  await load(page, current);
  const before = await page.evaluate(() => ({
    html: document.querySelector(".ProseMirror").innerHTML,
    height: document.querySelector(".mm-stage").scrollHeight,
  }));
  await setBaseline(page, staged);
  const found = await markers(page);
  assert.deepEqual(
    found.map(({ kind, beside }) => [kind, beside.replace(/\s+/g, " ")]),
    [
      ["modified", "This paragraph has changed."],
      ["deleted-before", ""],
      ["modified", "Second item, edited"],
      ["added", "Fourth item"],
      ["modified", "B3"],
      ["modified", "C4"],
      ["modified", found[6].beside.replace(/\s+/g, " ")],
      ["added", "A new paragraph."],
    ],
  );
  assert.match(found[6].beside, /const value = 2;/);
  const geometry = await page.evaluate(() => {
    const editor = document.querySelector(".mm-rich-panel .ProseMirror");
    const rect = (selector) =>
      editor.querySelector(selector).getBoundingClientRect();
    return {
      text: rect("h1").left,
      changed: editor.querySelectorAll(":scope > p")[1].getBoundingClientRect()
        .bottom,
      list: rect("ul").top,
    };
  });
  for (const { right } of found) assert.ok(right < geometry.text - 20);
  assert.ok(
    found[1].center > geometry.changed && found[1].center <= geometry.list + 1,
    "the deletion marker sits where the paragraph was",
  );
  assert.deepEqual(
    await page.evaluate(() => ({
      html: document.querySelector(".ProseMirror").innerHTML,
      height: document.querySelector(".mm-stage").scrollHeight,
    })),
    before,
    "markers change neither the document nor its layout",
  );
  await page.screenshot({ path: resolve(output, "markers.png") });
}

async function testMarkersFollowEditsAndLayout(page) {
  await load(page, staged);
  await setBaseline(page, staged);
  assert.deepEqual(await markers(page), []);
  await page.getByText("The end.").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Really.");
  await page.waitForSelector('.mm-git-change[data-change="modified"]');
  await page.keyboard.press("Enter");
  await page.keyboard.type("One more.");
  // VS Code also joins an edited line and the lines added right after it.
  await page.waitForFunction(
    () => document.querySelectorAll(".mm-git-change").length === 2,
  );
  await settle(page);
  assert.deepEqual(
    (await markers(page)).map(({ beside }) => beside),
    ["The end. Really.", "One more."],
  );

  // A narrower window wraps the text; the markers must move with it.
  await page.setViewportSize({ width: 300, height: 720 });
  await settle(page);
  assert.deepEqual(
    (await markers(page)).map(({ beside }) => beside),
    ["The end. Really.", "One more."],
  );
  await page.setViewportSize({ width: 960, height: 900 });

  const saved = await page.evaluate(
    () => window.__markdownMintHarness.document.markdown,
  );
  await setBaseline(page, saved);
  assert.deepEqual(await markers(page), [], "staging clears the markers");
  await setBaseline(page, staged);
  assert.equal((await markers(page)).length, 2);
  await setBaseline(page, undefined);
  assert.deepEqual(await markers(page), []);
}

async function testPreviewHasNoMarkers(page) {
  await load(page, current);
  await setBaseline(page, staged);
  await page.evaluate(() => window.markdownMint.setMode("preview"));
  await settle(page);
  assert.equal(await page.locator(".mm-git-change:visible").count(), 0);
  await page.evaluate(() => window.markdownMint.setMode("rich"));
  await settle(page);
  assert.equal(await page.locator(".mm-git-change:visible").count(), 8);
}

async function testFixtures(page) {
  for (const [name, profile] of [
    ["common-test", "commonmark"],
    ["github-test", "github"],
    ["github-test-class-B", "github"],
    ["gitlab-test", "gitlab"],
    ["gitlab-test-class-B", "gitlab"],
  ]) {
    const source = await readFile(
      resolve(repository, `tests/md/${name}.md`),
      "utf8",
    );
    await load(page, source, profile);
    await setBaseline(page, source);
    assert.deepEqual(await markers(page), [], `${name} is unchanged`);
    await setBaseline(page, `${source}\nA deleted last paragraph.\n`);
    assert.deepEqual(
      (await markers(page)).map(({ kind }) => kind),
      ["deleted-after"],
      name,
    );
    await setBaseline(page, "");
    const findUnmarked = () => {
      const bars = [...document.querySelectorAll(".mm-git-change")].map((bar) =>
        bar.getBoundingClientRect(),
      );
      return [
        ...document.querySelectorAll(
          ".mm-rich-panel .ProseMirror > :not(.ProseMirror-widget)",
        ),
      ]
        .map((element) => ({
          name: `${element.tagName}.${element.className}`,
          text: element.textContent.slice(0, 40),
          box: element.getBoundingClientRect(),
        }))
        .filter(
          ({ box }) =>
            box.height > 0 &&
            !bars.some((bar) => bar.top < box.bottom && bar.bottom > box.top),
        )
        .map(({ name: element, text }) => `${element} ${text}`);
    };
    // Images and diagrams are still loading; wait until the layout is stable.
    let unmarked = await page.evaluate(findUnmarked);
    for (let attempt = 0; unmarked.length > 0 && attempt < 50; attempt += 1) {
      await page.waitForTimeout(100);
      unmarked = await page.evaluate(findUnmarked);
    }
    assert.deepEqual(unmarked, [], `${name} is marked as new throughout`);
  }
}

const server = spawn(process.execPath, ["tests/browser/server.mjs"], {
  cwd: repository,
  env: { ...process.env, MM_BROWSER_PORT: String(port) },
  stdio: ["ignore", "pipe", "pipe"],
});
let browser;
try {
  await mkdir(output, { recursive: true });
  await waitForServer(`${baseUrl}/`, server);
  browser = await chromium.launch({
    headless: true,
    ...(process.env.MM_BROWSER_EXECUTABLE_PATH
      ? { executablePath: process.env.MM_BROWSER_EXECUTABLE_PATH }
      : {}),
  });
  const page = await browser.newPage({
    viewport: { width: 960, height: 900 },
  });
  page.setDefaultTimeout(10_000);
  await testMarkersSitBesideTheirBlocks(page);
  await testMarkersFollowEditsAndLayout(page);
  await testPreviewHasNoMarkers(page);
  await testFixtures(page);
  console.log(
    "Git change marker browser checks passed: placement, edits, wrapping, staging, preview, and the five profile fixtures.",
  );
} finally {
  await browser?.close();
  server.kill();
}
