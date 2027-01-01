import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { jobCommands, readWorkflow } from "./workflow-helpers";

const { source, workflow } = readWorkflow("regression.yml");
const packageMetadata = JSON.parse(readFileSync("package.json", "utf8")) as {
  engines: { vscode: string };
  scripts: Record<string, string>;
};

describe("Regression workflow", () => {
  it("runs daily, on demand, and for changes to its own suites", () => {
    expect(workflow.on).toHaveProperty("schedule");
    expect(workflow.on).toHaveProperty("workflow_dispatch");
    expect(workflow.on.pull_request).toMatchObject({
      paths: expect.arrayContaining([".github/workflows/regression.yml"]),
    });
  });

  it("covers every browser suite defined in package.json", () => {
    const suites = Object.keys(packageMetadata.scripts)
      .filter((name) => name.startsWith("test:browser:"))
      .map((name) => name.slice("test:browser:".length));

    expect([...workflow.jobs.browser!.strategy!.matrix.suite!].sort()).toEqual(
      suites.sort(),
    );
    expect(jobCommands(workflow.jobs.browser!)).toContain(
      'npm run "test:browser:$SUITE"',
    );
  });

  it("tests the minimum supported and latest VS Code on every OS", () => {
    const minimum = packageMetadata.engines.vscode.replace(/^\^/u, "");

    expect(workflow.jobs["extension-host"]?.strategy).toEqual({
      "fail-fast": false,
      matrix: {
        os: ["ubuntu-24.04", "windows-2025", "macos-15"],
        vscode: [minimum, "stable"],
      },
    });
  });

  it("exports PDFs from both the development host and the VSIX", () => {
    const commands = jobCommands(workflow.jobs["extension-pdf"]!);

    expect(commands).toContain("xvfb-run -a npm run test:extension:pdf\n");
    expect(commands.indexOf("npm run package")).toBeLessThan(
      commands.indexOf("xvfb-run -a npm run test:extension:pdf:vsix"),
    );
  });

  it("never hides failures, writes to the repository, or stores artifacts", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(source).not.toContain("continue-on-error");
    expect(source).not.toContain("upload-artifact");
    expect(source).not.toMatch(/actions\/cache|cache:/u);
    expect(source).not.toContain("secrets.");
    expect(source).not.toContain("pull_request_target");
    for (const job of Object.values(workflow.jobs)) {
      expect(job.if).toBeUndefined();
      expect(["ubuntu-24.04", "${{ matrix.os }}"]).toContain(job["runs-on"]);
    }
  });
});
