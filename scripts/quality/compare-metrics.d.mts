import type { BenchmarkMetric } from "./benchmark-report.mjs";

export interface BenchmarkReport {
  schema: number;
  suite: string;
  conditions: Record<string, unknown>;
  metrics: BenchmarkMetric[];
}
export interface MetricSummary {
  samples: number;
  p50: number;
  p95: number;
  max: number;
  roundP50: number[];
}
export interface MetricComparison {
  suite: string;
  id: string;
  unit: BenchmarkMetric["unit"];
  baseline: MetricSummary;
  candidate: MetricSummary;
  delta: number;
  /** null when the baseline is zero and the candidate is not. */
  relative: number | null;
  verdict: "worse" | "better" | "unchanged";
}
export interface Revision {
  ref: string;
  sha: string;
  version: string;
}
export declare const limits: Record<
  BenchmarkMetric["unit"],
  { relative: number; absolute: number }
>;
export declare function percentile(
  values: readonly number[],
  fraction: number,
): number;
export declare function validateReport(
  report: BenchmarkReport,
  suite: string,
): BenchmarkReport;
export declare function compareSuite(
  suite: string,
  rounds: Array<{ baseline: BenchmarkReport; candidate: BenchmarkReport }>,
): MetricComparison[];
export declare function renderComparison(result: {
  environment: {
    startedAt: string;
    rounds: number;
    cpu: string;
    cpuCount: number;
    os: string;
    node: string;
    browser: string;
    vscode: string;
    candidateHasLocalChanges?: boolean;
    baseline: Revision;
    candidate: Revision;
  };
  comparisons: MetricComparison[];
}): string;
