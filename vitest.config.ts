import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: {
    alias: {
      vscode: fileURLToPath(
        new URL("./tests/extension/vscode-placeholder.ts", import.meta.url),
      ),
    },
  },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts"],
    clearMocks: true,
    restoreMocks: true,
    coverage: {
      provider: "v8",
      // Files that no test imports count as uncovered.
      include: ["src/**/*.ts"],
      reporter: ["text-summary", "html", "json-summary"],
      reportsDirectory: "coverage",
      // Floors for the code that can lose a user's Markdown, a few points below
      // the measured values. See docs/testing/quality-metrics.md before
      // changing one.
      thresholds: {
        "src/core/index.ts": { statements: 89, branches: 81, functions: 92 },
        "src/shared/protocol.ts": {
          statements: 87,
          branches: 86,
          functions: 95,
        },
        "src/shared/threeWayMerge.ts": {
          statements: 93,
          branches: 80,
          functions: 98,
        },
        "src/webview/editor.ts": {
          statements: 86,
          branches: 75,
          functions: 89,
        },
        "src/webview/tableCommands.ts": {
          statements: 96,
          branches: 71,
          functions: 98,
        },
        "src/webview/tableClipboard.ts": {
          statements: 81,
          branches: 81,
          functions: 84,
        },
        "src/webview/tableNumbering.ts": {
          statements: 90,
          branches: 75,
          functions: 94,
        },
        "src/extension/extension.ts": {
          statements: 63,
          branches: 62,
          functions: 80,
        },
      },
    },
  },
});
