# Coverage and performance measurements

Two workflows follow how the tests and the editor change over time. Neither is a
required check, and neither stores Actions artifacts or caches: results are in
the job summary and the job log, for as long as GitHub keeps the run.

| Workflow                            | Runs                                                                        | Fails when                                                       |
| ----------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `.github/workflows/coverage.yml`    | Pull requests that change code or tests, every push to `main`, on demand    | A test fails, a floor is missed, or coverage data is missing     |
| `.github/workflows/performance.yml` | Daily at 04:17 JST, on demand, pull requests that change the measuring code | A measurement fails, is incomplete, or used different conditions |

## Coverage

```sh
npm run test:coverage
```

This runs every Vitest test with V8 coverage, prints the totals and the priority
files, and writes the browsable report to `coverage/index.html`. To compare with
another checkout that has been measured the same way, run
`node scripts/quality/coverage.mjs --baseline <directory>`. The workflow does
this with the base revision of a pull request, or the previous commit on `main`.

### Reading the numbers

- The denominator is all of `src/`. A file that no test imports counts as
  uncovered. Tests, fixtures, scripts, and `dist/` are excluded.
- Only Vitest is measured. Code that runs in a real browser or VS Code, such as
  `src/webview/main.ts`, `src/webview/mermaidRuntime.ts`, and much of
  `src/extension/extension.ts`, is exercised by the browser and Extension Host
  suites instead. Its low number is not a missing test by itself.
- A covered line was executed, not verified. Preservation tests with few new
  lines are worth more than many lines without an assertion.

### Floors

`vitest.config.ts` sets floors for the files where a defect can lose a user's
Markdown. They are two to three points below the values measured on 2027-01-01
(v0.9.8), so refactoring does not fail on rounding:

| File                            | Statements | Branches | Functions |
| ------------------------------- | ---------: | -------: | --------: |
| All files (no floor)            |      87.80 |    78.30 |     93.10 |
| `src/core/index.ts`             |      91.48 |    83.63 |     94.73 |
| `src/shared/protocol.ts`        |      89.56 |    88.98 |     97.22 |
| `src/shared/threeWayMerge.ts`   |      95.11 |    82.87 |    100.00 |
| `src/webview/editor.ts`         |      88.92 |    77.56 |     91.66 |
| `src/webview/tableCommands.ts`  |      98.25 |    73.33 |    100.00 |
| `src/webview/tableClipboard.ts` |      84.06 |    83.46 |     87.09 |
| `src/webview/tableNumbering.ts` |      92.27 |    77.22 |     96.96 |
| `src/extension/extension.ts`    |      65.72 |    65.28 |     83.05 |

Raise a floor after new tests have lifted a file by several points. Lower one
only when the pull request explains which code moved or cannot be tested with
Vitest. There is deliberately no floor for the whole repository.

## Performance

```sh
npm run benchmark:compare
npm run benchmark:compare -- --baseline v0.9.5 --suite editor --rounds 3
```

The command compares the current checkout with an older revision, by default the
release before it. It checks the older revision out into a temporary worktree,
builds both, and runs every suite in alternating order on the same machine.
Linux needs a display; use `xvfb-run -a` on a server. All suites with the default
seven rounds take about ten minutes. Keep the computer idle while it runs.
Uncommitted changes in the current checkout are measured too and recorded.

There is no stored baseline. Hosted runners differ in CPU and load, so a number
from another day cannot tell a slower editor from a slower machine. Measuring
both revisions in the same job can. This also means a baseline is never
"updated to make the check pass": it moves only when a version is released.

Both sides use the current measuring code, fixtures, Chromium, and VS Code.
Only the product code, its dependencies, and its build script differ.

### What is measured

| Suite                   | Path                                                                     | Kind                     |
| ----------------------- | ------------------------------------------------------------------------ | ------------------------ |
| `editor`                | Open four documents and press keys in the production Webview             | User interaction         |
| `table-controls`        | Type in a 100x10 table with its controls visible                         | User interaction         |
| `mermaid-startup`       | Load the page until it is editable, and until the first diagram is shown | User interaction         |
| `file-search-browser`   | Type in the link and image file suggestions with mock host data          | User interaction         |
| `file-search-extension` | Search files through the real VS Code Extension Host                     | Host operation           |
| `file-search-host`      | Rank 1,000 to 50,000 files                                               | Single function          |
| `source-serialization`  | Serialize 5,000 blocks after one edit                                    | Single function          |
| `ai-suggestions`        | Map positions and plan an insertion, without a model request             | Single function          |
| `bundle-size`           | Size of each shipped bundle                                              | Size, no timing involved |

A slower single function is not the same as slower typing. Use the `editor` and
`table-controls` rows to judge what a user feels: "key to DOM" ends when the
text has changed, and "key to frame" ends at the next animation frame, so values
below 16 ms mostly show the display rate. An animation frame is an opportunity
to paint, not proof of it.

The `editor` documents come from the #119 investigation. Its 2000x20 stress
table is not part of this comparison: one run takes more than two minutes, and
its result says nothing about ordinary documents. The full #119 instrumentation
remains at commit `3b4d739173ddc8fce68f70550f8b3e2fb5d2f867`. Its Mac numbers
must not be compared with these.

### Reading the result

Each row shows p50, p95, and maximum over all samples. The change column uses
the median of the per-round p50 values instead, which one slow round cannot
move, so it can differ from the two p50 values beside it. A row is called `worse`
or `better` only if all of these hold:

1. the median of the rounds changed by at least 15% (1% for bundle sizes);
2. it changed by at least 1 ms (1 KiB for bundle sizes, 1 for counts);
3. every round points in the same direction.

Checked on 2027-01-01 with a 4-core Linux machine: comparing v0.9.8 with itself
in five rounds reported none of 88 measurements as changed, although cold file
searches varied by up to 60%. Adding 5 ms to every save reported all affected
typing and serialization rows, and nothing else. Three rounds are only enough
for a first look: a comparison with v0.9.7 named four rows that seven rounds did
not confirm. Seven rounds can still name one by chance; that repeat named one
other row, 16% faster. Values measured once per run, such as "first position
map" and "open", are the most likely to do so.

`output/benchmark/comparison/metrics.json` has the machine, versions, commits,
date, fixture sizes, warmup, sample counts, and the p50 of every round. CI prints
the same file in the job log.

### When a row is worse

1. Look at `roundP50` in `metrics.json`. Values that overlap between the two
   sides point to noise.
2. Repeat the suite locally, or run the workflow again with the same baseline.
   Noise does not stay on the same row.
3. If it stays, find the commit with `--baseline <commit>` and open an issue with
   both summaries. Say whether a user can notice it.

A run that fails with `baseline:` in the error could not measure the older
revision, for example because a new benchmark needs code it does not have. Start
the workflow with a newer `baseline`. An error with `candidate:` is a broken
build, product, or benchmark on `main`.

### Observed and enforced

| Measurement                       | Status                                                         |
| --------------------------------- | -------------------------------------------------------------- |
| Coverage floors of priority files | Enforced by `coverage.yml`                                     |
| Coverage of everything else       | Observed                                                       |
| All timings, counts, and sizes    | Observed; a worse row adds a warning and does not fail the run |

Make a timing enforced only after it has produced no false `worse` row for
several weeks of scheduled runs, and never as a required pull request check.
