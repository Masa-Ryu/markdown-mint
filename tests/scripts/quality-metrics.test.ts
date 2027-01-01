import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  compareSuite,
  renderComparison,
  type BenchmarkReport,
} from "../../scripts/quality/compare-metrics.mjs";
import {
  priorityFiles,
  readCoverage,
  renderCoverage,
  type CoverageMetrics,
} from "../../scripts/quality/coverage-report.mjs";

function report(
  samples: number[],
  overrides: Partial<BenchmarkReport> = {},
): BenchmarkReport {
  return {
    schema: 1,
    suite: "editor",
    conditions: { rows: 100 },
    metrics: [{ id: "typing", unit: "ms", samples }],
    ...overrides,
  };
}

function compare(pairs: Array<[number, number]>) {
  return compareSuite(
    "editor",
    pairs.map(([baseline, candidate]) => ({
      baseline: report([baseline]),
      candidate: report([candidate]),
    })),
  )[0]!;
}

describe("benchmark comparison", () => {
  it("summarizes every sample of every round", () => {
    const [row] = compareSuite("editor", [
      { baseline: report([1, 3]), candidate: report([2, 2]) },
      { baseline: report([2, 10]), candidate: report([2, 2]) },
    ]);

    expect(row!.baseline).toEqual({
      samples: 4,
      p50: 2.5,
      p95: expect.closeTo(8.95),
      max: 10,
      roundP50: [2, 6],
    });
  });

  it.each([
    ["a consistent slowdown", [[10, 20], [11, 21], [10, 19]], "worse"], // prettier-ignore
    ["a consistent speedup", [[20, 10], [21, 11], [19, 10]], "better"], // prettier-ignore
    ["rounds that disagree", [[10, 20], [11, 21], [22, 19]], "unchanged"], // prettier-ignore
    ["a small share", [[100, 105], [100, 106], [100, 104]], "unchanged"], // prettier-ignore
    ["a tiny duration", [[0.1, 0.3], [0.1, 0.3], [0.1, 0.3]], "unchanged"], // prettier-ignore
    ["equal runs", [[10, 10], [10, 10], [10, 10]], "unchanged"], // prettier-ignore
  ] as Array<[string, Array<[number, number]>, string]>)(
    "judges %s",
    (_name, pairs, verdict) => {
      expect(compare(pairs).verdict).toBe(verdict);
    },
  );

  it("reports growth from zero without inventing a percentage", () => {
    expect(
      compare([
        [0, 5],
        [0, 5],
        [0, 5],
      ]),
    ).toMatchObject({
      // prettier-ignore
      delta: 5,
      relative: null,
      verdict: "worse",
    });
  });

  it("refuses runs that were measured under different conditions", () => {
    for (const other of [
      report([1], { conditions: { rows: 200 } }),
      report([1, 2]),
      report([1], { metrics: [{ id: "other", unit: "ms", samples: [1] }] }),
    ])
      expect(() =>
        compareSuite("editor", [{ baseline: report([1]), candidate: other }]),
      ).toThrow(/different conditions/u);
  });

  it.each([
    ["no metrics", { metrics: [] }],
    ["no samples", { metrics: [{ id: "typing", unit: "ms", samples: [] }] }],
    [
      "a lost measurement",
      {
        metrics: [
          { id: "typing", unit: "ms", samples: [null as unknown as number] },
        ],
      },
    ],
    ["another suite", { suite: "startup" }],
  ] as Array<[string, Partial<BenchmarkReport>]>)(
    "rejects a report with %s",
    (_name, overrides) => {
      expect(() =>
        compareSuite("editor", [
          { baseline: report([1]), candidate: report([1], overrides) },
        ]),
      ).toThrow(/Invalid editor benchmark report/u);
    },
  );

  it("names both revisions and the machine in the summary", () => {
    const summary = renderComparison({
      environment: {
        startedAt: "2027-01-01T00:00:00.000Z",
        rounds: 3,
        cpu: "Test CPU",
        cpuCount: 4,
        os: "Linux 6 x64",
        node: "v22.0.0",
        browser: "Chromium 1",
        vscode: "VS Code 1.90.0",
        baseline: { ref: "v1.0.0", sha: "a".repeat(40), version: "1.0.0" },
        candidate: { ref: "HEAD", sha: "b".repeat(40), version: "1.0.1" },
      },
      comparisons: [compare([[10, 20], [10, 20], [10, 20]])], // prettier-ignore
    });

    expect(summary).toContain("Candidate 1.0.1 (`bbbbbbb`)");
    expect(summary).toContain("baseline 1.0.0 (`aaaaaaa`, v1.0.0)");
    expect(summary).toContain("1 worse, 0 better, 0 unchanged");
    expect(summary).toContain("Test CPU (4 CPUs)");
    expect(summary).toContain("| +10.00 (+100.0%) | worse |");
  });
});

describe("coverage summary", () => {
  const value = (pct: number) => ({ total: 100, covered: pct, pct });
  const metrics = (pct: number): CoverageMetrics => ({
    statements: value(pct),
    branches: value(pct),
    functions: value(pct),
    lines: value(pct),
  });
  const summary = (
    pct: number,
    root = "/repo",
  ): Record<string, CoverageMetrics> => ({
    total: metrics(pct),
    ...Object.fromEntries(
      priorityFiles.map((file) => [`${root}/${file}`, metrics(pct)]),
    ),
  });

  it("shows the change from a base in another directory", () => {
    const output = renderCoverage(
      readCoverage(summary(81), "/repo"),
      readCoverage(summary(80, "/tmp/base"), "/tmp/base"),
    );

    expect(output).toContain("| All files | 81.00 (+1.00) |");
    expect(output).toContain("| src/core/index.ts | 81.00 (+1.00) |");
  });

  it("says why there is no comparison", () => {
    const output = renderCoverage(
      readCoverage(summary(81), "/repo"),
      "no base",
    );

    expect(output).toContain("without a comparison: no base.");
    expect(output).toContain("| All files | 81.00 |");
  });

  it("fails on missing or empty data instead of reporting a percentage", () => {
    const missing = summary(80);
    delete missing["/repo/src/core/index.ts"];
    expect(() => readCoverage(missing, "/repo")).toThrow(
      /src\/core\/index\.ts is missing/u,
    );
    expect(() =>
      readCoverage({ ...summary(80), total: metrics(0) }, "/repo"),
    ).toThrow(/All files has no covered statements/u);
  });

  it("sets a floor for every priority file", () => {
    const floors = readFileSync("vitest.config.ts", "utf8")
      .split("thresholds: {")[1]!
      .match(/src\/[^"]+\.ts/gu);

    expect([...floors!].sort()).toEqual([...priorityFiles].sort());
  });
});
