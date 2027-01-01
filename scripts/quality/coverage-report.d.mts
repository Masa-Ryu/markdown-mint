export interface CoverageValue {
  total: number;
  covered: number;
  skipped?: number;
  pct: number;
}
export type CoverageMetrics = Record<
  "statements" | "branches" | "functions" | "lines",
  CoverageValue
>;
export declare const coverageMetrics: Array<keyof CoverageMetrics>;
export declare const priorityFiles: string[];
export declare function readCoverage(
  summary: Record<string, CoverageMetrics>,
  root: string,
): Record<string, CoverageMetrics>;
export declare function renderCoverage(
  current: Record<string, CoverageMetrics>,
  baseline: Record<string, CoverageMetrics> | string,
): string;
