import { describe, expect, it } from "vitest";
import { jobCommands, readWorkflow } from "./workflow-helpers";

describe.each(["coverage.yml", "performance.yml"])("%s", (filename) => {
  const { source, workflow } = readWorkflow(filename);

  it("is read-only, keeps nothing, and never hides a failure", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    for (const forbidden of [
      "continue-on-error",
      "upload-artifact",
      "actions/cache",
      "cache:",
      "secrets.",
      "pull_request_target",
      "self-hosted",
    ])
      expect(source).not.toContain(forbidden);
    for (const job of Object.values(workflow.jobs)) {
      expect(job.if).toBeUndefined();
      expect(job["runs-on"]).toBe("ubuntu-24.04");
    }
  });

  it("can be measured again on demand", () => {
    expect(workflow.on).toHaveProperty("workflow_dispatch");
  });
});

describe("quality measurements", () => {
  it("compares pull request coverage with its base", () => {
    const { workflow } = readWorkflow("coverage.yml");
    const commands = jobCommands(workflow.jobs.coverage!);

    expect(workflow.on.pull_request).toMatchObject({
      paths: expect.arrayContaining(["src/**", "tests/**", "vitest.config.ts"]),
    });
    expect(workflow.jobs.coverage!.steps[0]!.with).toMatchObject({
      "fetch-depth": 2,
    });
    expect(commands).toContain("worktree add --detach \"$base\" 'HEAD^1'");
    expect(commands).toContain('coverage.mjs --baseline "$base"');
  });

  it("measures performance daily and not on product pull requests", () => {
    const { workflow } = readWorkflow("performance.yml");

    expect(workflow.on).toHaveProperty("schedule");
    expect(workflow.on.pull_request).toMatchObject({
      paths: [
        ".github/workflows/performance.yml",
        "scripts/benchmark-*.mjs",
        "scripts/quality/**",
      ],
    });
    // Release tags are needed to find the default baseline.
    expect(workflow.jobs.compare!.steps[0]!.with).toMatchObject({
      "fetch-depth": 0,
    });
  });
});
