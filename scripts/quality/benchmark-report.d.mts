export interface BenchmarkMetric {
  id: string;
  unit: "ms" | "bytes" | "count";
  samples: number[];
}
export declare function reportBenchmark(
  suite: string,
  conditions: Record<string, unknown>,
  metrics: BenchmarkMetric[],
): Promise<void>;
