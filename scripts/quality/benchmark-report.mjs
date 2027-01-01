import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * Write the raw samples of one benchmark run for compare-benchmarks.mjs.
 * Nothing is written when a benchmark is started directly, so its usual
 * console output stays the only result.
 *
 * @param suite Benchmark name.
 * @param conditions Everything that must be equal for two runs to be comparable.
 * @param metrics `{ id, unit, samples }` with unrounded samples in run order.
 */
export async function reportBenchmark(suite, conditions, metrics) {
  const path = process.env.MM_BENCHMARK_REPORT;
  if (!path) return;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(
    path,
    JSON.stringify({ schema: 1, suite, conditions, metrics }, null, 2) + "\n",
  );
}
