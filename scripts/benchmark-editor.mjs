import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { getPerformanceScenarios } from "../tests/browser/performance-fixtures.mjs";
import { waitForServer } from "../tests/browser/wait-for-server.mjs";
import { reportBenchmark } from "./quality/benchmark-report.mjs";
import { percentile } from "./quality/compare-metrics.mjs";

// Real keystrokes in the production Webview bundle. The scenarios come from the
// #119 investigation; its timing hooks inside src/ are not needed here.

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const port = Number(process.env.MM_EDITOR_BENCHMARK_PORT ?? "4178");
const baseUrl = `http://127.0.0.1:${port}`;
const samples = Math.max(
  5,
  Number.parseInt(process.env.MM_EDITOR_BENCHMARK_SAMPLES ?? "20", 10) || 20,
);
/** Keystrokes typed before measuring, so the first layout is not counted. */
const warmupKeystrokes = 3;
const scenarios = getPerformanceScenarios();

async function settle(page) {
  await page.waitForFunction(() => !window.markdownMint.sync.hasPending);
  await page.evaluate(
    () =>
      new Promise((done) =>
        requestAnimationFrame(() => requestAnimationFrame(done)),
      ),
  );
}

/** Replace the document and wait for the frame that shows its editable DOM. */
async function open(page, { markdown, profile, table }) {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.markdownMint?.view);
  const openMilliseconds = await page.evaluate(
    async ({ source, sourceProfile, selector }) => {
      const started = performance.now();
      window.__markdownMintHarness.deliverExternal(source, sourceProfile);
      for (;;) {
        await new Promise((done) => requestAnimationFrame(done));
        const target = [...document.querySelectorAll(selector)].at(-1);
        if (
          window.markdownMint.sourceEl.value === source &&
          target &&
          target.getBoundingClientRect().height > 0
        )
          return performance.now() - started;
      }
    },
    {
      source: markdown,
      sourceProfile: profile,
      selector: `.mm-rich-panel .ProseMirror ${table ? "tbody td" : "p"}`,
    },
  );
  await settle(page);
  return openMilliseconds;
}

async function measureScenario(browser, scenario) {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
  });
  page.setDefaultTimeout(30_000);
  try {
    const openMilliseconds = await open(page, scenario);
    const target = scenario.table
      ? page.locator(".mm-rich-panel .ProseMirror tbody td").first()
      : page
          .locator(".mm-rich-panel .ProseMirror p")
          .filter({ hasText: "Performance edit anchor." })
          .last();
    await target.click();
    await page.keyboard.press("End");
    await page.evaluate(() => {
      // Start at the key event and stop in the same page, so the time that
      // Playwright needs to deliver the key is not part of the measurement.
      const state = { domMs: [], frameMs: [] };
      let started;
      window.addEventListener(
        "keydown",
        () => {
          started = performance.now();
        },
        { capture: true },
      );
      new MutationObserver(() => {
        if (started === undefined) return;
        const keyAt = started;
        started = undefined;
        state.domMs.push(performance.now() - keyAt);
        requestAnimationFrame(() => {
          state.frameMs.push(performance.now() - keyAt);
        });
      }).observe(document.querySelector(".mm-rich-panel .ProseMirror"), {
        subtree: true,
        childList: true,
        characterData: true,
      });
      window.__markdownMintEditorBenchmark = state;
    });
    for (let index = 1; index <= warmupKeystrokes + samples; index += 1) {
      await page.keyboard.press("z");
      await page.waitForFunction(
        (count) =>
          window.__markdownMintEditorBenchmark.frameMs.length === count,
        index,
      );
      await settle(page);
    }
    const result = await page.evaluate(() => ({
      ...window.__markdownMintEditorBenchmark,
      saved: window.__markdownMintHarness.document.markdown,
    }));
    // Preservation has its own tests. An older baseline may still have defects
    // in it, so only check that the measured keys reached the host.
    assert.ok(
      result.saved.includes("z".repeat(warmupKeystrokes + samples)),
      `${scenario.id}: the typed text was not saved`,
    );
    return {
      id: scenario.id,
      openMilliseconds,
      domMs: result.domMs.slice(warmupKeystrokes),
      frameMs: result.frameMs.slice(warmupKeystrokes),
    };
  } finally {
    await page.close();
  }
}

const server = spawn(process.execPath, ["tests/browser/server.mjs"], {
  cwd: repository,
  env: { ...process.env, MM_BROWSER_PORT: String(port) },
  stdio: ["ignore", "pipe", "pipe"],
});
let browser;
try {
  await waitForServer(`${baseUrl}/`, server);
  browser = await chromium.launch({
    headless: true,
    ...(process.env.MM_BROWSER_EXECUTABLE_PATH
      ? { executablePath: process.env.MM_BROWSER_EXECUTABLE_PATH }
      : {}),
  });
  const results = [];
  for (const scenario of scenarios)
    results.push(await measureScenario(browser, scenario));
  const values = (timings) =>
    [0.5, 0.95, 1]
      .map((fraction) => percentile(timings, fraction).toFixed(2))
      .join(" / ");
  console.log(`Editor benchmark, ${samples} keystrokes per document`);
  console.log(
    "| document | open ms | key to DOM p50 / p95 / max ms | key to frame p50 / p95 / max ms |",
  );
  console.log("| --- | ---: | ---: | ---: |");
  for (const { id, openMilliseconds, domMs, frameMs } of results)
    console.log(
      `| ${id} | ${openMilliseconds.toFixed(2)} | ${values(domMs)} | ${values(frameMs)} |`,
    );
  await reportBenchmark(
    "editor",
    {
      samples,
      warmupKeystrokes,
      browser: browser.version(),
      documents: scenarios.map(({ id, metadata }) => ({ id, ...metadata })),
    },
    results.flatMap(({ id, openMilliseconds, domMs, frameMs }) => [
      { id: `open, ${id}`, unit: "ms", samples: [openMilliseconds] },
      { id: `key to DOM, ${id}`, unit: "ms", samples: domMs },
      { id: `key to frame, ${id}`, unit: "ms", samples: frameMs },
    ]),
  );
} finally {
  await browser?.close();
  server.kill("SIGINT");
}
