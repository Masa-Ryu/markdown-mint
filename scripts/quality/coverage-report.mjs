import { relative, sep } from "node:path";

export const coverageMetrics = ["statements", "branches", "functions", "lines"];
/** The areas issue #156 asks to follow individually. */
export const priorityFiles = [
  "src/core/index.ts",
  "src/shared/protocol.ts",
  "src/shared/threeWayMerge.ts",
  "src/webview/editor.ts",
  "src/webview/tableCommands.ts",
  "src/webview/tableClipboard.ts",
  "src/webview/tableNumbering.ts",
  "src/extension/extension.ts",
];

/**
 * Read an istanbul json-summary. Coverage that was not collected must fail
 * instead of being reported as 0% or 100%.
 */
export function readCoverage(summary, root) {
  const files = Object.fromEntries(
    Object.entries(summary)
      .filter(([path]) => path !== "total")
      .map(([path, metrics]) => [
        relative(root, path).split(sep).join("/"),
        metrics,
      ]),
  );
  const rows = { "All files": summary.total };
  for (const file of priorityFiles) rows[file] = files[file];
  for (const [name, metrics] of Object.entries(rows)) {
    if (!metrics) throw new Error(`Coverage data for ${name} is missing`);
    for (const metric of coverageMetrics) {
      const { total, covered, pct } = metrics[metric] ?? {};
      if (!(total > 0) || !(covered > 0) || !Number.isFinite(pct))
        throw new Error(`Coverage data for ${name} has no covered ${metric}`);
    }
  }
  return rows;
}

function change(current, previous) {
  const delta = Math.round((current.pct - previous.pct) * 100) / 100;
  return delta === 0 ? "" : ` (${delta > 0 ? "+" : ""}${delta.toFixed(2)})`;
}

/**
 * @param current Rows from readCoverage.
 * @param baseline Rows of the revision to compare with, or why there are none.
 */
export function renderCoverage(current, baseline) {
  const comparable = typeof baseline === "object";
  return [
    "## Unit test coverage",
    "",
    comparable
      ? "Percentages, with the change from the base revision in points."
      : `Percentages without a comparison: ${baseline}.`,
    "",
    "| Area | Statements | Branches | Functions | Lines |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...Object.entries(current).map(([name, metrics]) => {
      const cells = coverageMetrics.map(
        (metric) =>
          metrics[metric].pct.toFixed(2) +
          (comparable ? change(metrics[metric], baseline[name][metric]) : ""),
      );
      return `| ${name} | ${cells.join(" | ")} |`;
    }),
    "",
    "Browser and Extension Host suites are not included.",
    "",
  ].join("\n");
}
