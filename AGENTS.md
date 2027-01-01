# Repository Guidelines

## Repository Overview

This repository contains the TypeScript Markdown Mint VS Code extension.
`src/core` owns the Markdown/ProseMirror model, `src/extension` owns the VS
Code host, `src/webview` owns the dedicated editor UI, and `src/shared` owns
the validated host/webview protocol. `media/document.css` is also contributed
to VS Code's native Markdown preview.

## Structure and Conventions

Keep production code in `src/`, tests in the parallel `tests/` tree, and
project documentation in `docs/`. `scripts/build.mjs` bundles the extension,
webview, and native acceptance runner into `dist/`; generated `dist/`,
`output/`, and `.playwright-cli/` content is ignored. Use strict TypeScript,
ES modules in source, and Prettier formatting.

## Testing and Validation

Run `npm run compile`, `npm test`, `npm run lint`, and `npm run format:check`
before review. `npm run test:extension` launches the installed VS Code
Extension Development Host with an isolated temporary workspace and runs the
native acceptance suite. `npm run package` builds and verifies the local VSIX.
Every pull request to `main` must pass the `quality`, `browser-smoke`,
`extension-smoke`, and `package-check` jobs in
`.github/workflows/ci.yml`. See [docs/development.md](docs/development.md)
for the CI scope, local environment overrides, and required status check setup.
CI and Release use only standard GitHub-hosted runners; self-hosted runner
setup and Larger runners are unnecessary. Quality, browser, and package jobs
use `ubuntu-24.04`. `extension-host-matrix` tests stable VS Code with Node 22
and `npm ci` on `ubuntu-24.04`, `windows-2025`, and `macos-15`, with
`fail-fast: false`. Linux checks the preinstalled Xvfb and runs
`xvfb-run -a npm run test:extension`; Windows and macOS run
`npm run test:extension` directly. The required `extension-smoke` aggregate
uses `needs` and `always()` and succeeds only when the entire matrix succeeds.
The compatibility job `test` strictly aggregates the four current checks for
older rulesets that still require that name; do not weaken either aggregate.
Preserve all four required names and print OS-specific diagnostics in job logs
on failure. Do not upload Actions artifacts or enable dependency caches.
`.github/workflows/regression.yml` runs every browser suite, the Extension Host
suite on VS Code 1.90.0 and stable, and native PDF export daily. Keep its
minimum version equal to `engines.vscode`, and add new browser suites to it.
`.github/workflows/coverage.yml` and `.github/workflows/performance.yml` report
coverage and timing changes and are not required checks. Follow
[docs/testing/quality-metrics.md](docs/testing/quality-metrics.md) before
changing a coverage floor, a benchmark, or a comparison limit. Never turn a
timing into a required check.
If a behavior requires visual or IME inspection, record the manual check in
the requirements documentation. Use
[docs/testing/release-checklist.md](docs/testing/release-checklist.md) before
publishing a version.

テスト時には以下のファイルで正しく表示されていることを確認すること。

- ./tests/md/common-test.md
- ./tests/md/github-test.md
- ./tests/md/github-test-class-B.md
- ./tests/md/gitlab-test.md
- ./tests/md/gitlab-test-class-B.md

## Commits and Pull Requests

Use short, imperative commit subjects focused on one change. Keep pull
requests focused, describe the motivation and behavioral impact, list
validation performed, and update documentation when user-facing behavior or
setup changes. Reviewers should be able to understand the change from the PR
description without reconstructing intent from the diff alone.

## Releases

- Pull requests continue to update versions according to the SemVer rules
  below. Create a GitHub Release only when a version is intentionally published
  to users.
- Pull request CI runs the compile, unit, lint, format, and package checks as
  separate jobs, and adds browser and Extension Host smoke suites. The release
  workflow repeats the shared validation against `main` before packaging and
  publishing its VSIX; it does not rerun the browser or Extension Host
  suites.
- Run `.github/workflows/release.yml` manually from `main`. Read-only validation
  gates the publication job, which packages and verifies one VSIX before any
  release mutation. Keep packaging and publication in the same job; do not
  transfer the VSIX through Actions artifact or cache storage.
- All three Release jobs use GitHub-hosted `ubuntu-24.04`. Verify the
  preinstalled `gh`, `jq`, `curl`, and `sha256sum` before use. Validation has
  `contents: read`; only the publication job has `contents: write`. PR CI uses
  read-only tokens and no secrets. Do not publish a release to test CI changes.
- The GitHub Release job fixes `SOURCE_DATE_EPOCH` to the selected commit's
  timestamp, creates or recovers a draft, downloads and verifies the attached
  VSIX against the local SHA-256, and publishes. Release tags use `v<version>`.
- If GitHub Release publication fails, rerun **failed jobs** for that workflow
  run. The release job repackages that same commit with the fixed timestamp.
  Stop on a checksum mismatch; never overwrite an existing uploaded VSIX.

作業が完了したらPushしてPullrequestの内容を書き上げること。
issueが見つからない時はissue番号はないです。

### Version update rule

Update the version for every completed task. Determine the required PATCH,
MINOR, or MAJOR bump from the final pull request diff.

Determine the version once per pull request relative to its base branch. Do not
bump the version again for additional commits or review fixes within the same
pull request. If the scope changes, reassess the final diff and use the highest
required SemVer level.

### SemVer rules

Use the same PATCH, MINOR, and MAJOR rules for all versions, including `0.x`.
Breaking changes require a MAJOR bump.

* **PATCH** (`x.y.Z`): backward-compatible fixes and maintenance that do not add
  substantial new user-facing functionality. This includes bug fixes,
  regressions, rendering, keyboard, cursor, focus, IME, performance, stability,
  security, dependency updates, packaging, documentation, tests, and internal
  refactoring.
* **MINOR** (`x.Y.0`): backward-compatible new user-facing functionality or a
  substantial extension of an existing feature. This includes new Markdown
  capabilities, commands, settings, toolbar actions, dialogs, and editing
  workflows.
* **MAJOR** (`X.0.0`): changes that break existing user-facing behavior or
  compatibility. This includes removing or incompatibly changing commands,
  settings, supported Markdown behavior, serialization, source round-trip
  behavior, defaults, minimum VS Code requirements, or persistent data formats.

### Compatibility boundaries

Treat changes to the following as compatibility-sensitive when deciding whether
a change is breaking:

* documented editor behavior
* supported Markdown syntax
* CommonMark, GitHub, and GitLab profile behavior
* Markdown serialization and source round-trip behavior
* VS Code command IDs
* `markdownMint.*` configuration keys, types, defaults, and documented behavior
* `engines.vscode`
* persistent configuration and data formats

Internal TypeScript APIs and implementation details are not compatibility
boundaries unless they affect one of the items above. Internal-only changes are
PATCH changes.
