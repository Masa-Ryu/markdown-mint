/**
 * A difference is only reported when it passes both the relative and the
 * absolute limit and points the same way in every round. The limits come from
 * comparing a commit with itself; see docs/testing/quality-metrics.md.
 */
export const limits = {
  ms: { relative: 0.15, absolute: 1 },
  bytes: { relative: 0.01, absolute: 1024 },
  count: { relative: 0, absolute: 1 },
};

/** Percentile with linear interpolation, as used by every benchmark. */
export function percentile(values, fraction) {
  if (values.length === 0) throw new Error("A percentile needs samples");
  const sorted = [...values].sort((left, right) => left - right);
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

/** Reject a report with missing data instead of treating it as a fast run. */
export function validateReport(report, suite) {
  const fail = (reason) => {
    throw new Error(`Invalid ${suite} benchmark report: ${reason}`);
  };
  if (report?.schema !== 1) fail("unknown schema");
  if (report.suite !== suite) fail(`it describes ${report.suite}`);
  if (!report.conditions || typeof report.conditions !== "object")
    fail("conditions are missing");
  if (!Array.isArray(report.metrics) || report.metrics.length === 0)
    fail("metrics are missing");
  const ids = new Set();
  for (const { id, unit, samples } of report.metrics) {
    if (!id || ids.has(id)) fail(`metric id ${id} is missing or repeated`);
    ids.add(id);
    if (!Object.hasOwn(limits, unit)) fail(`${id} has unknown unit ${unit}`);
    if (!Array.isArray(samples) || samples.length === 0)
      fail(`${id} has no samples`);
    if (!samples.every((value) => Number.isFinite(value) && value >= 0))
      fail(`${id} has a sample that is not a measurement`);
  }
  return report;
}

/** Everything except the samples must match before two runs are compared. */
function comparisonKey(report) {
  return JSON.stringify({
    conditions: report.conditions,
    metrics: report.metrics.map(({ id, unit, samples }) => [
      id,
      unit,
      samples.length,
    ]),
  });
}

function summarize(rounds) {
  const samples = rounds.flat();
  return {
    samples: samples.length,
    p50: percentile(samples, 0.5),
    p95: percentile(samples, 0.95),
    max: samples.reduce((left, right) => Math.max(left, right)),
    roundP50: rounds.map((round) => percentile(round, 0.5)),
  };
}

function judge(unit, baseline, candidate) {
  const from = percentile(baseline.roundP50, 0.5);
  const delta = percentile(candidate.roundP50, 0.5) - from;
  const relative = from === 0 ? (delta === 0 ? 0 : null) : delta / from;
  const sameDirection = candidate.roundP50.every(
    (value, round) =>
      Math.sign(value - baseline.roundP50[round]) === Math.sign(delta),
  );
  const exceeds =
    delta !== 0 &&
    Math.abs(delta) >= limits[unit].absolute &&
    (relative === null || Math.abs(relative) >= limits[unit].relative);
  const verdict =
    exceeds && sameDirection ? (delta > 0 ? "worse" : "better") : "unchanged";
  return { delta, relative, verdict };
}

/**
 * Compare paired rounds of one suite.
 * @param rounds `[{ baseline: report, candidate: report }]`
 */
export function compareSuite(suite, rounds) {
  if (rounds.length === 0) throw new Error(`${suite} has no rounds`);
  const reports = rounds.flatMap(({ baseline, candidate }) => [
    validateReport(baseline, suite),
    validateReport(candidate, suite),
  ]);
  const key = comparisonKey(reports[0]);
  if (reports.some((report) => comparisonKey(report) !== key))
    throw new Error(
      `${suite} runs used different conditions and cannot be compared`,
    );
  return reports[0].metrics.map(({ id, unit }, index) => {
    const collect = (side) =>
      summarize(rounds.map((round) => round[side].metrics[index].samples));
    const baseline = collect("baseline");
    const candidate = collect("candidate");
    return {
      suite,
      id,
      unit,
      baseline,
      candidate,
      ...judge(unit, baseline, candidate),
    };
  });
}

function format(value, unit) {
  return unit === "ms"
    ? value.toFixed(2)
    : Math.round(value).toLocaleString("en");
}

function formatChange({ delta, relative, unit }) {
  const sign = delta > 0 ? "+" : "";
  const share =
    relative === null ? "" : ` (${sign}${(relative * 100).toFixed(1)}%)`;
  return `${sign}${format(delta, unit)}${share}`;
}

function table(comparisons) {
  const triple = (side, unit) =>
    [side.p50, side.p95, side.max]
      .map((value) => format(value, unit))
      .join(" / ");
  return [
    "| Suite | Metric | Unit | Baseline p50 / p95 / max | Candidate p50 / p95 / max | p50 change | Result |",
    "| --- | --- | --- | ---: | ---: | ---: | --- |",
    ...comparisons.map(
      (row) =>
        `| ${row.suite} | ${row.id} | ${row.unit} | ${triple(row.baseline, row.unit)} | ${triple(row.candidate, row.unit)} | ${formatChange(row)} | ${row.verdict} |`,
    ),
  ].join("\n");
}

export function renderComparison({ environment, comparisons }) {
  const { baseline, candidate } = environment;
  const changed = comparisons.filter(({ verdict }) => verdict !== "unchanged");
  const count = (verdict) =>
    changed.filter((row) => row.verdict === verdict).length;
  return [
    "## Performance comparison",
    "",
    `Candidate ${candidate.version} (\`${candidate.sha.slice(0, 7)}\`${environment.candidateHasLocalChanges ? " with local changes" : ""}) against baseline ${baseline.version} (\`${baseline.sha.slice(0, 7)}\`, ${baseline.ref}): **${count("worse")} worse, ${count("better")} better, ${comparisons.length - changed.length} unchanged**.`,
    "",
    `Measured ${environment.startedAt} in ${environment.rounds} alternating rounds on ${environment.cpu} (${environment.cpuCount} CPUs), ${environment.os}, Node ${environment.node}, ${environment.browser}, ${environment.vscode}.`,
    "",
    "This is an observation, not a gate. Reproduce a difference before acting on it; see `docs/testing/quality-metrics.md`.",
    "",
    ...(changed.length > 0 ? [table(changed), ""] : []),
    "<details><summary>All measurements</summary>",
    "",
    table(comparisons),
    "",
    "</details>",
    "",
  ].join("\n");
}
