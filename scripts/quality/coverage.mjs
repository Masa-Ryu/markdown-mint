import { appendFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { readCoverage, renderCoverage } from "./coverage-report.mjs";

const repository = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const { values } = parseArgs({
  options: {
    // The checkout whose coverage/ directory holds the baseline.
    baseline: { type: "string" },
    // Why no baseline exists. An unreadable --baseline is always an error.
    "no-baseline": {
      type: "string",
      default: "no base revision was measured",
    },
  },
});

async function load(root) {
  const path = resolve(root, "coverage/coverage-summary.json");
  return readCoverage(JSON.parse(await readFile(path, "utf8")), root);
}

const summary = renderCoverage(
  await load(repository),
  values.baseline
    ? await load(resolve(values.baseline))
    : values["no-baseline"],
);
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY)
  await appendFile(process.env.GITHUB_STEP_SUMMARY, summary);
