import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";
import {
  executableVersion,
  resolveVSCodeExecutable,
  resolveVSCodeMarkdownCss,
} from "../test-vscode.mjs";
import {
  compareSuite,
  renderComparison,
  validateReport,
} from "./compare-metrics.mjs";

// Measure this checkout and an older revision side by side. Both run on the
// same machine, in alternating order, with the same browser, VS Code, fixtures,
// and measuring code, so a stored baseline from another machine is never used.

const candidateRoot = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const outputDirectory = join(candidateRoot, "output/benchmark/comparison");
const suites = {
  editor: "scripts/benchmark-editor.mjs",
  "table-controls": "scripts/benchmark-table-controls.mjs",
  "source-serialization": "scripts/benchmark-source-serialization.mjs",
  "mermaid-startup": "scripts/benchmark-mermaid-startup.mjs",
  "ai-suggestions": "scripts/benchmark-ai-suggestions.mjs",
  "file-search-host": "scripts/benchmark-workspace-file-search.mjs",
  "file-search-browser": "scripts/benchmark-file-search-browser.mjs",
  "file-search-extension": "scripts/benchmark-file-search-extension.mjs",
};
/** Measuring code and fixtures copied over the baseline's own version. */
const harnessPaths = [
  "scripts/quality",
  "scripts/test-extension.mjs",
  "scripts/test-vscode.mjs",
  ...Object.values(suites),
  "tests/browser",
  "tests/extension/integration",
  "tests/fixtures",
  "tests/github-markdown-test-suite",
  "tests/md",
];
const bundles = [
  "extension.js",
  "webview.js",
  "mermaid-loader.js",
  "mermaid.js",
];

const { values: options } = parseArgs({
  options: {
    baseline: { type: "string" },
    rounds: { type: "string", default: "7" },
    suite: { type: "string", multiple: true },
  },
});
const roundCount = Number(options.rounds);
if (!Number.isInteger(roundCount) || roundCount < 3)
  throw new Error("--rounds must be an integer of at least 3");
const selectedSuites = options.suite ?? Object.keys(suites);
for (const suite of selectedSuites)
  if (!Object.hasOwn(suites, suite))
    throw new Error(
      `Unknown suite ${suite}. Choose from: ${Object.keys(suites).join(", ")}`,
    );

function git(...args) {
  return execFileSync("git", args, {
    cwd: candidateRoot,
    encoding: "utf8",
  }).trim();
}

/** The release before this commit, even when this commit is a release. */
function previousRelease() {
  return git("describe", "--tags", "--abbrev=0", "--match", "v*", "HEAD^");
}

function run(side, root, command, args, env = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...env },
    maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === "win32" && command === "npm",
    timeout: 15 * 60_000,
  });
  if (result.error || result.status !== 0) {
    console.error(result.stdout ?? "");
    console.error(result.stderr ?? "");
    // A broken candidate is a product or benchmark failure. A broken baseline
    // only means that this comparison could not be measured.
    throw new Error(
      `${side}: ${command} ${args.join(" ")} failed (${result.error?.message ?? result.signal ?? `exit ${result.status}`})`,
    );
  }
}

async function prepare(side, root) {
  console.log(`Preparing ${side} in ${root}`);
  if (side === "baseline") {
    for (const path of harnessPaths) {
      await rm(join(root, path), { recursive: true, force: true });
      await cp(join(candidateRoot, path), join(root, path), {
        recursive: true,
      });
    }
    run(side, root, "npm", ["ci", "--no-audit", "--no-fund"]);
  }
  run(side, root, process.execPath, ["scripts/build.mjs"]);
}

async function describeRevision(root, ref) {
  const { version } = JSON.parse(
    await readFile(join(root, "package.json"), "utf8"),
  );
  return { ref, sha: git("rev-parse", `${ref}^{commit}`), version };
}

async function bundleReport(root) {
  return {
    schema: 1,
    suite: "bundle-size",
    conditions: {},
    metrics: await Promise.all(
      bundles.map(async (name) => ({
        id: name,
        unit: "bytes",
        samples: [(await stat(join(root, "dist", name))).size],
      })),
    ),
  };
}

const baselineRef = options.baseline ?? previousRelease();
const temporary = await mkdtemp(join(os.tmpdir(), "mm-benchmark-"));
const baselineRoot = join(temporary, "baseline");
try {
  const startedAt = new Date().toISOString();
  git("worktree", "add", "--detach", baselineRoot, baselineRef);
  const roots = { baseline: baselineRoot, candidate: candidateRoot };
  await prepare("baseline", baselineRoot);
  await prepare("candidate", candidateRoot);

  const executablePath =
    process.env.MM_BROWSER_EXECUTABLE_PATH ?? chromium.executablePath();
  const code = await resolveVSCodeExecutable();
  const environmentVariables = {
    MM_BROWSER_EXECUTABLE_PATH: executablePath,
    MARKDOWN_MINT_CODE: code,
    VSCODE_MARKDOWN_CSS: await resolveVSCodeMarkdownCss(),
  };
  const browser = await chromium.launch({ executablePath });
  const browserVersion = browser.version();
  await browser.close();

  const results = new Map(
    selectedSuites.map((suite) => [
      suite,
      Array.from({ length: roundCount }, () => ({})),
    ]),
  );
  for (let round = 0; round < roundCount; round += 1) {
    const order = ["baseline", "candidate"];
    if (round % 2 === 1) order.reverse();
    for (const suite of selectedSuites)
      for (const side of order) {
        const reportPath = join(temporary, `${suite}-${side}-${round}.json`);
        const started = performance.now();
        run(side, roots[side], process.execPath, [suites[suite]], {
          ...environmentVariables,
          MM_BENCHMARK_REPORT: reportPath,
        });
        const report = JSON.parse(await readFile(reportPath, "utf8"));
        results.get(suite)[round][side] = validateReport(report, suite);
        console.log(
          `Round ${round + 1}/${roundCount} ${suite} ${side}: ${((performance.now() - started) / 1000).toFixed(1)}s`,
        );
      }
  }
  results.set("bundle-size", [
    {
      baseline: await bundleReport(baselineRoot),
      candidate: await bundleReport(candidateRoot),
    },
  ]);

  const environment = {
    startedAt,
    rounds: roundCount,
    cpu: os.cpus()[0]?.model.trim() ?? "unknown CPU",
    cpuCount: os.cpus().length,
    memoryBytes: os.totalmem(),
    os: `${os.type()} ${os.release()} ${os.arch()}`,
    runnerImage: process.env.ImageVersion ?? null,
    node: process.version,
    browser: `Chromium ${browserVersion}`,
    vscode: `VS Code ${await executableVersion(code)}`,
    candidateHasLocalChanges: git("status", "--porcelain") !== "",
    baseline: await describeRevision(baselineRoot, baselineRef),
    candidate: await describeRevision(candidateRoot, "HEAD"),
  };
  const comparisons = [...results].flatMap(([suite, rounds]) =>
    compareSuite(suite, rounds),
  );
  const conditions = Object.fromEntries(
    [...results].map(([suite, rounds]) => [
      suite,
      rounds[0].candidate.conditions,
    ]),
  );
  const summary = renderComparison({ environment, comparisons });
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(
    join(outputDirectory, "metrics.json"),
    JSON.stringify(
      { schema: 1, environment, conditions, comparisons },
      null,
      2,
    ) + "\n",
  );
  await writeFile(join(outputDirectory, "summary.md"), summary);
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY)
    await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
  if (process.env.GITHUB_ACTIONS === "true")
    for (const row of comparisons.filter(({ verdict }) => verdict === "worse"))
      console.log(
        `::warning title=Performance::${row.suite} ${row.id} p50 went from ${row.baseline.p50.toFixed(2)} to ${row.candidate.p50.toFixed(2)} ${row.unit}`,
      );
} finally {
  spawnSync("git", ["worktree", "remove", "--force", baselineRoot], {
    cwd: candidateRoot,
  });
  await rm(temporary, { recursive: true, force: true });
}
