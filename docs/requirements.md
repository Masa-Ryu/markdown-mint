# Requirements and implementation status

This page keeps the original R01–R08 identifiers unchanged. Status is based on
the unit suite, the installed VS Code Extension Development Host acceptance
run (`npm run test:extension`), and the completed browser parity pass. Browser
evidence and native API evidence are recorded separately; browser-level
composition events are covered by regression tests, while the real operating
system IME candidate UI remains unverified.

| Requirement | Intended behavior                                | Implementation and current evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ----------- | ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R01         | Rich Markdown editing in VS Code                 | The dedicated editor uses the shared ProseMirror schema, Markdown parser, serializer, and commands. The host treats the VS Code `TextDocument` as the only source of truth. The 0.0.3 browser pass exercised toolbar word selection, list editing, code-language mouse editing, image loading, and source preservation after DOM observation and an edit. Rich IME behavior remains a manual check.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| R02         | Buttons, toolbar, and menu actions               | The Mint toolbar keeps heading, B/I/S, inline code, link, image, list, table, format, undo, and redo actions as direct buttons. The **Source** button returns to VS Code's standard raw Markdown editor, and dedicated preview remains a command-palette command; the 0.0.3 native acceptance suite verified command registration and format execution.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| R03         | Direct mouse manipulation                        | ProseMirror selection, drag, image, and table interactions are wired in the webview editor. The 0.0.3 browser pass verified toolbar word selection, code-language mouse editing, image loading, and preservation of the raw relative image path after DOM observation and an edit.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| R04         | Rectangular table selection and matrix clipboard | ProseMirror tables use a rectangular selection and matrix clipboard path, with Markdown round trips in the core tests. Outside an existing table, valid multi-cell internal, TSV, or HTML-table clipboard data becomes a header-first table; TSV display values take priority over spreadsheet HTML, while one-cell and ordinary multiline text remain native paste. Clipboard flavors are evaluated lazily in internal → TSV → HTML → CellSelection 1×1 order. A shared validator rejects malformed or over-10,000-cell matrices without truncation; malformed or oversized table HTML cannot fall through to the native HTML parser, and the final serialized Markdown source is checked before a spreadsheet transaction commits. In the 0.0.3 evidence, a real 2×3 rectangle copy/paste preserved its dimensions and one Undo request restored the prior table in the browser harness; native VS Code resource Undo/Redo was verified independently. |
| R05         | Keyboard operations                              | Webview keymaps cover formatting, lists, tables, undo, redo, and navigation. Within a table, Enter moves to the next row in the same column and adds one row at the bottom when needed; Shift+Enter remains an in-cell hard break, and Tab/Shift+Tab retain cell navigation. Plain ArrowLeft/Right/Up/Down use one actual-target graph: flow-to-flow and flow-to-structural transitions are direct, while only adjacent structural-to-structural targets expose one `BlockBoundarySelection` insertion stop. `EditorView.endOfTextblock` preserves native visual-row movement for interior text. Wrapped continuation rows, controls, modifiers, IME, and expanded-code focus remain guarded. Regression tests cover composition guards, Markdown round trips, and host-backed undo/redo; real operating system IME candidate behavior remains a manual check.                                                                                           |
| R06         | Identical editor and preview output              | The dedicated preview and native Markdown preview use the same profile-aware core rendering path and shared `media/document.css`; the package contributes that stylesheet and a MarkdownIt adapter to the built-in preview. In the 0.0.3 evidence, across two fixtures and three viewport/typography combinations covering widths 1100 and 500 with Arial 14 and Georgia 20 cases, actual bundled rich output, core HTML, and the installed VS Code `markdown.css`/shared CSS produced matching block and table-cell metrics. The dedicated preview switch was included. Native API checks separately verified headings, GitHub/CommonMark table behavior, and relative image resources. Typography values are copied from `markdown.preview.*`.                                                                                                                                                                                                         |
| R07         | GitHub and GitLab profiles                       | `github`, `gitlab`, and `commonmark` are validated protocol/profile values. Profile settings reach the editor, dedicated preview, and native adapter. The 0.0.3 native acceptance suite verified GitHub versus CommonMark table output; GitLab-specific fixtures remain a follow-up compatibility check.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| R08         | Safe formatting and format-on-save               | Prettier runs with the bundled Markdown parser/plugin, after/before core validation, project `.prettierrc` JSON/YAML options, `.editorconfig` EOL settings, `.prettierignore`, and explicit extension option overrides. Save-time failures leave the source unchanged, write diagnostics to the Markdown Mint output channel, and use a standard VS Code error notification when user action is required. The VS Code auto-save setting is not changed by the extension.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

## Issue #166 Git change markers (0.11.0)

The Rich Editor shows what differs from Git in the left margin: a solid bar for
added content, a striped bar for modified content, and a triangle where content
was deleted. The markers are in an `aria-hidden` layer outside the editable DOM.
They never change the document, its layout, undo history, or dirty state, and
they are not shown in Preview, HTML/PDF export, or the native preview.

The comparison is the one VS Code's text editor uses: the current document,
including unsaved edits, against the Git index. Staging a file therefore clears
its markers. `src/extension/gitBaseline.ts` reads the staged content through the
built-in Git extension API and never starts Git itself. There are no markers when
Git is disabled, and none for files that are untracked, outside a repository, in a
merge conflict, or not on a `file` URI. Markers also follow VS Code's
`scm.diffDecorations` setting and appear only for `all` and `gutter`.

`src/core/sourceChanges.ts` compares lines, ignoring line-ending differences, and
places each change on the smallest block with its own source lines: paragraphs
inside list items and quotes, table rows, and otherwise the whole top-level
block, including code, Mermaid, Alerts, and Details. A change that is only in
source that is not displayed (reference or footnote definitions, a table
delimiter row, or blank lines) is shown on the block before it. Adjacent changed
and added lines count as one modification, as in VS Code. A comparison that
exceeds the diff budget marks the whole differing region.

The comparison runs 250 ms after the last edit and waits for an IME composition
to finish; until then the markers stay with their blocks. Clicking a marker,
moving between changes, and reverting or staging from the editor are outside
this issue.

Unit tests cover the line mapping, including edits throughout the five AGENTS
fixtures, the Git extension lifecycle, and editor state.
`npm run test:browser:git-changes` checks placement, typing, wrapping, and the
five fixtures, and the Extension Host suite uses a real repository. Check marker
visibility in high-contrast themes and with a real OS IME manually before a
release (M9 and M13 in the release checklist).

## Issue #141 Mermaid templates and live preview (0.8.0)

In GitHub/GitLab profiles, an unselected Mermaid insertion opens a grouped
single-selection template list in the existing modal. The 13 examples cover
10 diagram types; the three flowcharts offer TD/LR candidate generation.
Only the selected candidate renders. A new insertion without selected Mermaid
code opens the picker, where **Next: Edit code** moves the candidate into the
draft and opens code editing. Selected Mermaid code and existing diagrams open
code editing directly. The editor has a left-aligned **← Templates** button
above **Edit Mermaid**; it returns to the picker for both new and existing
diagrams. It is available only in the active editor and is disabled during
composition or hidden during replacement confirmation. **Back to code** appears
only on a picker revisit. The initial picker footer contains only Cancel and
**Next: Edit code**. Picker changes do not alter the draft or document.
Returning from the picker with **Back to code** preserves the draft and input
geometry. Code and preview use two columns at wide widths and stack below 640px.

The picker footer has one primary **Next: Edit code** action, and the code
editor footer has one primary **Insert diagram** or **Update diagram** action
beside Cancel. The preview has no separate action buttons. Replacement
confirmation shows only its message inside the modal, with **Keep current
code**, Cancel, and the relevant confirmation action in the shared footer.
Only the code editor's Insert/Update actions can change the Markdown document;
moving between the picker, confirmation, and code editor creates no document
transaction.

**← Templates** preserves the draft, input selection, and scroll position while
browsing. Replacing existing/selected/edited source requires an inline
confirmation, while identical source is a no-op. The opening dirty baseline is
never recaptured during template changes, and navigation snapshots disappear
on close. Template selection has no separate undo action; ordinary document
undo/redo continues to handle committed Markdown edits.
Escape is the Mermaid modal's whole-dialog Cancel action. It closes a clean
draft and uses the existing discard confirmation for a changed draft, including
when replacement confirmation is open. Only **Keep current code** rejects a
replacement request. Escape during IME composition cancels the composition
without closing the modal. Escape in the discard dialog keeps that dialog's
existing local behavior and does not also cancel its parent. Listbox arrows
select; Home and End jump to the first and last templates. Navigation at an
already selected boundary is a no-op, and only the template list scrolls to
reveal a keyboard selection. Enter/Space do not apply a candidate. Submit
shortcuts and composition events cannot commit from the picker or replacement
confirmation.

User-authored drafts keep the existing 300ms debounced validation and
200,000-character limit. Built-in candidates use an immediate direct-render
queue with one running request and one latest pending candidate; a newer
request replaces the pending one, and outdated render results are discarded.
Candidate selection never calls `validateMermaidSource()`. Cache misses go
directly to the shared `renderSafeMermaidSvg()` path; cache hits reuse a
sanitized, normalized SVG clone without parsing or rendering. A preview render
result never substitutes for a successful user-input validation. Applying an
internal template records its id, direction, and exact source only in the open
modal session. Insert/Update may skip the extra user-input validation only
while that exact applied source remains unchanged; actual user input returns
the draft to normal validation. Merely browsing a candidate, existing
Mermaid, and selected text do not get this exception.

Successfully rendered candidates use a session-only LRU cache capped at the 16
built-in template variants. Its key includes template id, direction, exact
source, theme signature, bundled runtime version, and viewport width. It stores
only sanitized, normalized SVG clones; stale, failed, and old-theme results are
not retained, and closing the modal clears the cache. Checking and rendering
clear stale SVG and expose progress through `aria-busy` without status text.
Empty, invalid, and unavailable states show actionable messages and remove stale
SVG immediately. A render failure is reported separately from syntax
validation. Preview work compares generation, source, session, theme, and
visible target. The document and modal share `renderSafeMermaidSvg()` for source
normalization, strict initialization, palette, sanitation, and SVG
normalization. Saved output remains ordinary Mermaid fenced source, and only
Insert/Update uses the existing document transaction path.

The unit suite includes catalog, picker navigation boundaries and list-only
scrolling, replacement session, preview queue and status accessibility, and
modal integration tests. `npm run test:browser:mermaid` uses the shipped
Mermaid 11.17.2 bundle and CSS to render all 16 variants, checks visible
English/Japanese labels (including Mindmap/Timeline), inserts and reopens each
diagram, and checks no-op updates. It also exercises caret/scroll restoration,
inline confirmation, composition events, footer visibility, picker/editor
transitions, direct-submit guards, tab order, keyboard focus, browser-host
Undo/Redo, external/read-only guards, GitHub/GitLab/CommonMark, four live
themes and a 380×640 viewport. It also checks that boundary navigation does not
restart preview work, progress is conveyed through `aria-busy`, and list
navigation does not move the dialog or page. No external template requests
occur.

The ER, Pie, Timeline, Mindmap, and Gantt assertions inspect rendered SVG
geometry and paint, including text-to-background contrast, labels, connectors,
and status surfaces. They run across the candidate picker, code editor,
inserted document, existing-diagram editor, dedicated Preview, and native
preview. The four VS Code theme classes are switched while the dialog remains
open; all 13 templates and 16 variants are asserted under each theme. Japanese
deep Mindmap labels and Gantt short tasks, statuses, milestones, multiple
sections, and today markers inside and outside the date range are covered.
Duplicate Pie values, reordered sectors, commented ER attributes, and a
sectionless Timeline exercise source-driven rendering. PNG captures for the
five asserted diagram families in all four themes are kept under
`docs/screenshots/issue-141/`.

On 2026-10-03, the final footer revision passed `npm run compile`, all 1,268
unit tests, `npm run lint` (zero errors; existing warnings only),
`npm run format:check`, both Mermaid and block browser suites, and
`npm run package`. The five AGENTS fixtures (`common-test.md`,
`github-test.md`, `github-test-class-B.md`, `gitlab-test.md`,
`gitlab-test-class-B.md`) passed Rich/Preview/native display checks. The Mermaid
browser suite checked the picker across light/dark/both high-contrast themes
and narrow layouts, and captured the initial picker, revisited picker, new and
existing code editors, and replacement confirmation. The five final screenshots
are retained under `docs/screenshots/issue-141/`. Native Extension
Development Host acceptance, real OS IME candidate UI, and screen-reader
announcements were not rerun or inspected for this final footer revision.
The existing HTML/PDF export browser suites passed earlier with the shared
rendering helper (HTML CSP violations: zero; PDF: 13 A4 pages).

The final 0.8.0 Mermaid editor navigation revision on 2026-10-03 passed
`npm run compile`, `npm test` (1,317 tests across 63 files),
`npm run lint` (zero errors; 94 warnings), `npm run format:check`,
`npm run test:browser:mermaid`, `npm run test:browser:blocks`,
`npm run test:extension`, and `npm run package` (76 files; 4,613,481 bytes).
Browser checks cover the
editor-first navigation button, replacement confirmation for existing,
selected, and edited code, IME guards, and document Undo/Redo. All five AGENTS
fixtures pass Rich/Preview/native display checks. The initial picker, revisited
picker, new editor, existing editor, and replacement confirmation screenshots
are retained under `docs/screenshots/issue-141/`. The real OS IME candidate UI
and screen-reader announcements remain unverified; no release, tag, or workflow
was run.

PR #145 CSP follow-up on 2026-10-03 reproduced Git graph paint loss with the
bundled Mermaid 11.17.2 runtime under the browser suite's current CSP. The
inline SVG stylesheet was blocked; path.arrow computed to black fill and no
stroke, and commit/branch/label surfaces also fell back to black. The fix
scopes SVG normalization and static theme-aware CSS to
aria-roledescription="gitGraph"; the CSP and shared sanitizer remain unchanged.
The browser suite checks connector paint, commit colors, merge rings, label
contrast, and theme switching while the modal stays open. The four captures
gitgraph-light.png, gitgraph-dark.png, gitgraph-high-contrast.png, and
gitgraph-high-contrast-light.png are retained in docs/screenshots/issue-141/.

This follow-up passed npm run compile, npm test (1,312 tests / 63 files),
npm run lint (0 errors; 94 existing warnings), npm run format:check,
npm run test:browser:mermaid (all 13 templates and 16 direction variants),
npm run test:browser:blocks (all five fixtures in Rich/Preview/native),
npm run test:browser:html-export (zero CSP violations),
npm run test:browser:pdf-export (13 A4 pages), and npm run package
(76 files; 4,613,456 bytes). npm run test:extension, real OS IME candidate
UI, and screen-reader announcements were not run for this follow-up.

The final PR #145 review pass on 2026-10-03 keeps version 0.8.0. Escape now
uses the whole-dialog Cancel and existing dirty-draft confirmation from both
the editor and replacement confirmation; IME Escape remains composition-first.
ER, Pie, and Timeline use paired theme-aware backgrounds and text in the shared
sanitized renderer and scoped document CSS. The browser suite measures actual
SVG fills behind labels, not only text presence, in candidate, editor, inserted,
re-edited, dedicated Preview, and native-preview paths. Twelve chart captures
(three diagrams by four VS Code themes) are kept under
`docs/screenshots/issue-141/`.

Template measurements used Headless Chrome 153 on macOS, a 1280x900 viewport,
the Light theme, and 20 samples for each warm case. Cold open was one sample.
The ca945 review reference had the 300ms candidate validation debounce; the
current live PR head f31139 had already removed that debounce in a later
commit. The table keeps both baselines visible so the later correction is not
mistaken for this review pass:

| Revision                             | Cold open to first SVG | Warm miss, selection to display (p50/p95) |      Revisit, selection to display (p50/p95) | Three-candidate burst, last visible (p50/p95) |
| ------------------------------------ | ---------------------: | ----------------------------------------: | -------------------------------------------: | --------------------------------------------: |
| ca945 review reference               |              616.07 ms |      337.4 / 342.3 ms (1 parse, 1 render) | 334 / 337.5 ms (1 parse, 1 render; no cache) |          324.5 / 337.8 ms (1 parse, 1 render) |
| f31139 live PR head                  |               295.5 ms |            20 / 22 ms (0 parse, 1 render) |             8.8 / 9.9 ms (0 parse, 0 render) |           29.1 / 31.4 ms (0 parse, 2 renders) |
| review working tree (pre-correction) |              294.04 ms |          23.9 / 27 ms (1 parse, 1 render) |             8.8 / 9.5 ms (0 parse, 0 render) |            18.4 / 19.3 ms (1 parse, 1 render) |

The picker has no fixed 300ms wait. The `review working tree (pre-correction)`
row records an earlier implementation that explicitly parsed a built-in on a
cache miss; the current policy below removes that parser call entirely. The
historical rows remain for comparison, not as evidence for the current
candidate path. These are local measurements, not a hardware-independent
performance claim.

The 2026-10-03 Mindmap/Gantt follow-up reproduced both failures in the shipped
Mermaid 11.17.2 runtime with the browser harness's current CSP. Mermaid's
inline SVG stylesheet was blocked, leaving Mindmap branch surfaces and Gantt
task bars with black fallback paint. The shared safe renderer now applies
role-gated Mindmap/Gantt SVG normalization, and static CSS supplies theme-aware
node, branch, task, section, label, grid, and today-marker styles. The CSP,
shared renderer, and sanitizer remain unchanged. The Mindmap root keeps its
neutral circle and Mermaid-generated geometry, with its text anchor explicitly
centered after the blocked inline stylesheet would otherwise leave it
misaligned. Gantt source dates, task durations, dependencies, and milestone
geometry remain renderer-owned.

The CSP browser suite checks computed fill/stroke/width, node-to-branch and
task-status colors, >=4.5:1 label contrast, axis/today visibility, text anchors,
viewBox clipping, and unchanged geometry across theme switches. The candidate
picker checks all 13 templates and 16 variants under Light, Dark, High Contrast,
and High Contrast Light. It checks every template in code editing, insertion,
and existing-diagram re-editing; dedicated Preview covers ER, Pie, Timeline,
Mindmap, and Gantt, while native Preview checks seven diagram types under all
four themes. Separate fixtures cover Japanese/deep Mindmap and Gantt
short-duration, long-label, active/done/critical, milestone, multi-section, and
today-in/out-of-range cases. Four final captures per Mindmap/Gantt diagram and
the pre-fix Light/Dark captures plus computed-style evidence are kept in
`docs/screenshots/issue-141/`.

The final class-diagram visual review also found Mermaid's `edgeTerminals`
multiplicity text overlapping a `userSpaceOnUse` arrowhead, and a horizontal
relationship label could touch the start multiplicity. The shared normalizer
now measures the generated SVG in the current document, moves only a terminal
label that collides, and chooses the smallest free-space translation that
keeps it clear of arrowheads, class boxes, and other labels inside the SVG
viewport. It does not apply a fixed offset or alter Mermaid's relationship
layout. Both TD and LR cases are checked with screen-space boxes, including
class-box clipping, label-to-label overlap, and 4.5:1 text contrast. The eight
native captures `class-diagram-terminals-{light,dark,high-contrast,high-contrast-light}.png`
and `class-diagram-terminals-lr-{light,dark,high-contrast,high-contrast-light}.png`
show the final arrowheads and multiplicities. The
`class-basic-candidate-{light,dark,high-contrast,high-contrast-light}.png`
captures also verify the `places` relationship label under all four themes.

The 2026-10-03 ER zoom report's full-marker bounding-box clearance was later
found to be the wrong acceptance condition: it treated geometry hidden by the
entity as visible, and the code had changed Mermaid's endpoint references.
The 2026-10-04 correction below supersedes that measurement and removes the
duplicated screen-box assertion. It checks the renderer's original marker
attributes, actual path/circle paint, and finished diagrams instead.

Interactive built-in template selection, editor entry, and unchanged
Insert/Update use zero explicit Mint-side syntax parses. User edits still run
the existing debounced validation and invalid text stays uncommittable. In
Headless Chrome 153 at 1280x900, Light theme, and 20 warm samples, cold open
was 295.76 ms; a warm cache miss was 22.3 / 23.1 ms p50/p95 (zero prevalidation,
one render); a cache hit was 8.8 / 9.6 ms (zero parse/render); a three-candidate
latest-only burst was 30.8 / 34.1 ms (zero prevalidation, two renders: the
already-running request and the latest pending request). These local numbers
do not imply a hardware-independent performance budget.

The earlier pre-visual-correction review pass passed `npm run compile`, `npm test` (1,335 tests / 64
files), `npm run lint` (zero errors; 94 warnings), `npm run format:check`,
`npm run test:browser:mermaid` (all 13 templates / 16 variants, current CSP,
four themes, Escape, rendering paths, and performance cases),
`npm run test:browser:blocks` (all five AGENTS fixtures in Rich/Preview/native),
`npm run test:browser:html-export` (zero CSP violations),
`npm run test:browser:pdf-export` (334,167 bytes; 13 A4 pages),
`npm run test:extension`, and `npm run package` (0.8.0; 76 files;
4,632,692 bytes). At that review, fetched main was already an ancestor of the
PR branch and the release workflow and 0.8.0 metadata were retained. The final
revalidation also found cached `origin/main` (`f6ad692c4d1b10e56afaaeeba7a99c5e3bb137b7`)
to be an ancestor. Refreshing the remote during this run was blocked by the
shared worktree's `FETCH_HEAD` permission boundary; a read-only `git ls-remote`
also failed because GitHub DNS was unavailable, so the live main tip could not
be reconfirmed. Real OS IME candidate UI and screen-reader
announcements were not manually inspected. No release, tag, or workflow was
run.

A separate isolated VS Code smoke run on the initial Issue #141 UI inserted a
Japanese Mindmap template, saved it, exercised native Cmd+Z / Cmd+Shift+Z and
saved each result, canceled candidate browsing, and reopened/updated an
unchanged diagram. Disk bytes, source, and host versions matched the expected
boundaries. That check used a temporary CDP script under
`output/playwright/native-mermaid/`; it predates this footer revision and does
not verify its final screen flow.

The native save smoke also showed a misleading “VS Code did not save the
Markdown document” notification despite matching saved bytes and a clean
editor. The same notification was independently reproduced using the baseline
0.7.0 VSIX; the host save implementation is unchanged in this PR.

The final 2026-10-03 revalidation after the visual corrections passed
`npm run compile`, `npm test` (1,338 tests / 64 files), `npm run lint` (zero
errors; 94 existing warnings), `npm run format:check`, the full
`npm run test:browser:mermaid` suite (13 templates / 16 variants under the
current CSP, including live four-theme candidate screenshots and TD/LR class
label geometry), `npm run test:browser:blocks` (all five required Markdown
fixtures in Rich, dedicated Preview, and native Preview), HTML export (zero CSP
violations), and PDF export (13 A4 pages). A separate four-theme `themeChecks`
rerun refreshed and visually confirmed `catalog-class-basic-light.png`; its
`places`, `1`, `many`, and arrowhead are visible with measured bounds and
contrast. `npm run package` passed for version 0.8.0 (76 files; 4,638,400
bytes). `npm run test:extension` was attempted once after these changes but
the VS Code test process exited with `SIGABRT` before producing test results;
it was not retried. Native OS-level IME remains unverified. The version remains
0.8.0, and no release, tag, or workflow was run.

The class-basic preview's conditional geometry pass was measured separately
under Headless Chrome 153, Light theme, 1280x900, with 20 samples. A warm cache
miss (one render, zero Mint-side prevalidation calls) measured 27.4 / 29.6 ms
p50/p95 from selection to display and 22.3 / 24.2 ms for render time. Reopening
the normalized SVG cache (zero parse/render calls) measured 8.2 / 8.6 ms p50/p95
to display. These local measurements confirm the added geometry work is limited
to the first class-diagram render and do not define a hardware-independent
performance budget.

Five fresh local Chromium contexts per case used the same
`scripts/benchmark-mermaid-startup.mjs` command on `origin/main` 0.7.0 and the
final 0.8.0 revision on 2026-10-03. The VSIX sizes were verified from the
corresponding 76-file packages. These are local measurements, not a claim of
acceleration or a hardware-independent budget:

| Measurement                        | main 0.7.0 |     0.8.0 |
| ---------------------------------- | ---------: | --------: |
| Webview bundle bytes               |  1,753,249 | 1,779,727 |
| Mermaid loader bytes               |    464,943 |   465,257 |
| Mermaid bundle bytes               |  3,768,758 | 3,769,089 |
| VSIX bytes (76 files)              |  4,603,843 | 4,612,240 |
| Ordinary document editability      |   222.0 ms |  221.2 ms |
| First Mermaid use to rendered SVG  |   275.6 ms |  276.7 ms |
| Ordinary document runtime requests |          0 |         0 |
| First-use runtime requests         |          1 |         1 |

The 2026-10-04 Mindmap/ER rendering correction keeps version 0.8.0.

Mindmap branches were visible through the center node because the renderer
already returned `g.nodes` above `g.edgePaths`, but `normalizeMindmapSvg()`
painted the node with a translucent VS Code surface. The normalizer now
composites that surface over the resolved opaque editor background and applies
`fill-opacity: 1` and `opacity: 1` only to `.node-bkg` / `.label-container`
backgrounds. Root text contrast is selected against that final opaque color.
The existing layer ordering remains in place; branch path coordinates,
endpoints, transforms, and node geometry are unchanged. Light `rgba(0, 0, 0,
0.06)` resolves to `#f0f0f0`; Dark `rgba(127, 127, 127, 0.12)` resolves to
`#2a2a2a`. Transparent surfaces are resolved against the active Light or Dark
editor background. Under the browser CSP, the pre-fix pixel comparison found
299 differing pixels among 25,065 sampled node-interior pixels; after the fix,
the difference is zero for translucent Light/Dark and transparent Light/Dark.
The comparison hides `g.edgePaths` only in a rasterized test clone and excludes
node outlines and text. It separately verifies that the real branch strokes
remain visible outside nodes.

The earlier ER endpoint correction was wrong: `normalizeErSvg()` replaced
Mermaid's per-symbol `refX` with zero or `markerWidth`, exposing the hidden
parts of one-or-more / zero-or-more crowfoot paths and making them look like
eyes or leaves. The normalizer now leaves the generated marker attributes and
shape paths untouched. The browser test compares the normalized output with the
raw `render()` output from the same bundled Mermaid 11.17.2 runtime; it checks
`refX`, `refY`, marker dimensions/units/orientation/viewBox, and path geometry.
The pinned runtime's reference points are:

| Marker       | Start `refX` | End `refX` |
| ------------ | -----------: | ---------: |
| `onlyOne`    |            0 |         18 |
| `zeroOrOne`  |            0 |         30 |
| `oneOrMore`  |           18 |         27 |
| `zeroOrMore` |           18 |         39 |

ER line paths now use `fill: none` with Mermaid's 1px stroke; zero-cardinality
circles use a 1px outline and an opaque surface fill; `.outer-path` entity
backgrounds and relationship-label backgrounds also use that opaque surface.
The ER label-translation workaround and its marker bounding-box acceptance
check were removed, so label transforms remain the renderer's original values.
`markerScreenRect()` and the separate label handling for Class diagrams remain
unchanged. Role-scoped static CSS covers both `.markdown-body` and
`.mm-document-content` while preserving Flowchart and Class marker paint.

The release-gate browser test covers all four cardinalities on both endpoints
in ER diagrams with TB, BT, LR, and RL directions. It checks the complete
rendered relation, opaque entity backgrounds, path/circle paint, original
marker attributes and path geometry, and original label transforms without
copying the product's screen-box calculation. Captures in
`docs/screenshots/issue-141/` include `mindmap-alpha-{light,dark}-{before,after}.png`,
`mindmap-alpha-dark-zoom-{before,after}.png`, `er-markers-before-{light,dark}.png`,
`er-markers-after-{light,dark}.png`, `er-cardinality-{tb,bt,lr,rl}-after.png`,
and `er-cardinality-tb-zoom-after.png`.

Revalidation on 2026-10-04 passed `npm run compile`, `npm test` (1,344 tests /
64 files), `npm run lint` (zero errors; 94 existing warnings), and
`npm run format:check`. The complete `npm run test:browser:mermaid` passed all
13 templates / 16 variants under the unchanged CSP and four themes, including
candidate, code editor, insertion, re-edit, dedicated Preview, native Preview,
cache behavior, theme changes, and the Mindmap pixel comparison. The browser
suite measured a warm candidate cache miss at 22.7 / 23.4 ms p50/p95 (zero
explicit prevalidation parses, one render), a cache hit at 8.4 / 9.3 ms (zero
parse/render), and a three-candidate latest-only burst at 31.0 / 34.7 ms (zero
prevalidation, two renders). `npm run test:browser:blocks` passed the five
required Markdown fixtures in Rich, Preview, and native Preview. HTML export
reported zero CSP violations; PDF export produced 334,167 bytes and 13 A4
pages. The single requested isolated `npm run test:extension` run passed. The
0.8.0 package passed verification with 76 files and 4,640,639 bytes.

The live remote `main` and PR base both resolve to
`f6ad692c4d1b10e56afaaeeba7a99c5e3bb137b7`, which is already an ancestor of
the PR branch; no merge was needed. `package.json` and `package-lock.json`
remain at 0.8.0. OS-level IME candidate UI and screen-reader behavior were not
manually inspected. No version bump, release, tag, or workflow was run.

## Quality requirements

| Requirement                            | Implementation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q01 authoritative synchronization      | Every webview edit and save request carries the protocol version, document version, and operation id. The host serializes requests per document, checks the version before and after asynchronous validation, applies one minimal `WorkspaceEdit`, and acknowledges from the resulting `TextDocument` change. The webview retains the exact base Markdown for pending input, keeps only the newest queued edit, ignores delayed acknowledgements for completed operations, and uses a conservative three-way merge for independent external changes. Save results distinguish the requested version, the version known to be on disk, the current version, and current dirty state; external changes are broadcast to every panel. |
| Q02 native history and conflict safety | Undo and redo invoke VS Code commands and wait for the authoritative document change; the host keeps no second snapshot history. A stale edit is rebased against its exact base when the local and external changes do not overlap. Unmergeable edits keep both the local draft and external source available, pause only the unsafe operation, and use the standard source-editor/notification path. Recovery data is scoped by document id, base source, version, and profile, and never overwrites a different document.                                                                                                                                                                                                        |
| Q03 webview security                   | Webviews use a nonce-based strict CSP, bounded `localResourceRoots`, safe image/link rendering, bounded message fields, and no arbitrary command or filesystem bridge.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Q04 profile and resource limits        | Markdown sources are capped at two million UTF-16 code units, clipboard matrices are capped at 10,000 cells with whole-paste rejection, spreadsheet TSV/HTML payloads reuse the shared clipboard text bound, and final spreadsheet serialization is checked before commit. Operation ids and resource URLs are bounded, and relative local images resolve through scoped webview resources.                                                                                                                                                                                                                                                                                                                                        |

## Issue #142 Copilot suggestions: prose, code, and Mermaid (0.9.0)

The Rich Editor requests prose and code continuations, and the Mermaid source
dialog requests diagram continuations, through VS Code's public Language Model
API. Mint does not ship or launch the Copilot Language Server, use a
GitHub sign-in command, read authentication credentials, depend on Copilot's
internal APIs, or pass a model object or execution capability to the Webview.
The `markdownMint.aiSuggestions.autoTrigger` setting is application-scoped and
defaults to `true`. On a fresh install, the first time a ready, active Rich
Editor is open in a trusted environment that supports the VS Code Language
Model API, Mint shows one standard VS Code information notification with
**Enable** and **Not Now**. Showing the notification does not select a model,
send a Language Model request, or start consent. **Enable** follows the same
explicit setup path as the Copilot toolbar. **Not Now** and dismissing the
notification write global `autoTrigger=false`. The handled onboarding choice
is stored in `ExtensionContext.globalState` and is not shown again; setup that
was already complete and an existing explicit global OFF preference also skip
the notification. If Enable resolves after no ready, active Mint editor remains,
Mint does not start setup or consent and leaves onboarding incomplete so a
later active Rich Editor can show the notification again. A newer automatic
preference set through the toolbar or global settings while the notification is
open takes precedence over its eventual choice.

Manual **Suggest Continuation** is a separate user action from enabling
automatic suggestions. Its first-use completion request may start VS Code
consent and persist the non-secret setup-completed marker, but that marker alone
does not change `autoTrigger`; if the onboarding choice is still pending,
**Enable** turns automatic suggestions on without repeating model selection,
while **Not Now** or dismissing turns them off unless a newer automatic
preference was set while the notification was open. Toolbar setup and the
one-time notification **Enable** select a model and, only when
`canSendRequest(model) !== true`, send a fixed minimal setup request
(`Reply with OK.`) with a user-visible justification to start VS Code consent.
That request contains no document, filename, workspace, or cursor context; its
response is discarded and is never a candidate. It may consume Copilot usage.
After setup, the same button toggles automatic suggestions through the VS Code
Configuration API, and state is published to every panel. Turning automatic
suggestions off cancels automatic requests and candidates while preserving
manual suggestions. Turning them on does not request a completion until the
next debounced real text input. Model choice is automatic from the models returned by
`vscode.lm.selectChatModels({ vendor: "copilot" })`; the adapter
prefers an actually available `mini` family for editor latency and otherwise
uses a deterministic model-ID order. It displays the selected model identity
and selection reason. AI is enabled only in a trusted local desktop Extension
Host, with normal editing available if the public API or Copilot model is
unavailable.

Initial model selection is initiated by the one-time onboarding Enable choice,
the Copilot toolbar setup action, or the explicit Suggest Continuation
command. Manual Suggest Continuation uses its actual bounded-context
completion request and does not send a second probe. Automatic suggestions and
restored selections require
`canSendRequest(model) === true` before sending and never trigger consent UI.
After permission is confirmed, Mint persists only a non-secret setup-completed
marker and selected model ID/version; neither is treated as permission. VS
Code's public Language Model guide says `canSendRequest()` only checks persisted
permission and does not show consent, while the first `sendRequest()` can show
an authentication dialog and therefore must be called from a user action.
`selectChatModels` is the public way to acquire or reacquire a model.
After an Extension Host restart, Mint does not enumerate models on activation
or configuration sync. If auto trigger is enabled and setup previously
succeeded, the first real text edit waits for the regular 200 ms debounce and
reacquires only the saved Copilot model ID/version through an exact public
selector. Automatic restoration never enumerates all Copilot models. Mint
checks `canSendRequest(model) === true` after obtaining the exact model and
before sending; false or unknown access stops automatic requests. If no saved
identity exists, the exact model is missing, or access is denied, the user can
explicitly run Suggest Continuation. A known denied transition stays blocked from further
automatic requests until a public access-change event confirms the cached model
is permitted or the user explicitly runs Suggest Continuation. An unassociated
access event does not start model selection or clear a known denial. After
confirmed recovery, the next debounced real input creates a new request from
the current snapshot; the old request is never revived. The host rechecks the
active session, document identity/version, cursor, request generation, and
cancellation after the public API wait. Real VS Code/Copilot acceptance is
still required to confirm saved consent restoration and provider UI behavior.
(Reference:
https://code.visualstudio.com/api/extension-guides/ai/language-model)

The public model-list change event does not identify which model was added or
removed. Each event marks cached membership stale and cancels in-flight work,
but it preserves a completed candidate until the user presses Tab. Tab asks
the host to check the exact selected model ID/version; if it remains listed,
the candidate is adopted, while a removed model or changed document/cursor
rejects it. An unrelated model addition or removal therefore does not erase a
valid candidate. A later real input can recheck a still-authorized cached model
by exact identity; no model-list event itself selects a model or requests
consent. Unknown access events preserve both an explicit access-denial block
and the separate no-model recovery reason. A model-list event can clear the
latter so a subsequent user input can retry; only a confirmed access grant or
an explicit command clears an access-denial block. Adoption replies carry a
separate attempt ID so delayed confirmations cannot accept a later Tab attempt.
If Copilot model selection returns no model, Mint guides the user to sign in to
GitHub, confirm GitHub Copilot is enabled in VS Code, and try again. This advice
does not assume that missing sign-in is always the cause; retry remains an
explicit Copilot toolbar or Suggest Continuation action.

A prose or code request is based on the host-owned current unsaved Markdown
snapshot and a UTF-16 cursor offset checked against the active panel, document
URI/version, editor revision, settings generation, and model generation. The
host builds a bounded prose prompt from the paragraph prefix and suffix,
nearby heading, and adjacent prose. A code prompt separately extracts only
the current fenced code body, its language info string, and a nearby heading;
the Markdown fence is never the insertion target. Token input is counted using the selected model's public
`countTokens` method, with context reduced from distant text first. The
prompt asks for only an insertion between prefix and suffix and validates an
exact JSON object after response collection. No tools, file APIs, workspace
editing, or network fetch capabilities are provided. Only the selected
context excerpt goes to the chosen model; Mint does not gather other files,
terminal output, clipboard contents, or Git changes. Mint does not claim that
Copilot's content exclusion applies identically to arbitrary prompts, that
cancelled requests consume no usage, or that all service-side data processing
is known. Requests may use Copilot quota. Prompt and response content are not
logged or persisted by Mint. A Mermaid request additionally carries only the
active Mermaid editor's unsaved source draft and caret offset from the Webview
to the Extension Host because that draft is not part of host-owned Markdown
until Apply. The model receives only the bounded Mermaid source around that
caret. No other dialog fields, files, terminal output, clipboard contents, or
Git changes are included.

Targets include normal prose and headings at supported mid-line and line-end
positions, list text, and contextual empty paragraphs. A paragraph containing
a link or inline code remains eligible outside those spans. Ordinary fenced
code blocks are also targets for code-specific completions; the language comes
from the existing code-block info string, and Mermaid code blocks are excluded
from this generic code path. The Mermaid dialog's source textarea is a separate
target only on its editor screen, outside replacement confirmation and IME
composition. Link destinations, inline-code contents, tables, math, raw HTML
editing regions, selected ranges, Source, Preview, and other modal fields
remain excluded.
The 200 ms automatic debounce reevaluates after supported input and cursor
changes without starting during IME composition. Manual requests do not wait
for debounce. An exact active snapshot is used to combine duplicate work; a
newer input cancels the previous request. Cancellation, timeout, stream errors,
settings/model/access changes, panel deactivation, dialog-screen changes, and
actual document-version changes end stale work. Same-version saves do not
invalidate a candidate; format-on-save and other real document changes still
do. Late output from a cancelled generation cannot restore a candidate.

Prose and code use the existing ProseMirror ghost decoration. Code insertion
is accepted only when parsing proves the original code block, its attributes,
and all surrounding content remain intact; multiline insertions that escape or
close the fence are rejected. Candidate display or dismissal does not modify
the ProseMirror document, serialized Markdown, native TextDocument version,
dirty or recovery state, clipboard, preview, exports, or Undo history. Tab
acceptance is one regular ProseMirror transaction using the existing
synchronization path and native Undo/Redo boundary.

Mermaid uses a separate display-only textarea overlay. Candidate text never
enters `textarea.value` until Tab; the proposed full diagram is checked through
the existing `validateMermaidSource()` and local Mermaid runtime before any
ghost is shown. Missing validator runtime and invalid syntax suppress the
candidate. Tab inserts through the textarea's normal input event so preview,
validation, and Apply state follow their existing paths; the native Markdown
document is changed only by the existing Insert/Update action. Esc dismisses
only the candidate. Matching input consumes only the matching leading text; a
mismatch, caret move, composition conflict, screen change, or stale document,
version, setting, or dialog identity clears it. Both surfaces retain the
200 ms debounce. Tab/Escape and keyCode 229 remain unhandled during IME
composition. A manual failure is reported with visible feedback and not only
an aria-live message.

Automatic restoration after an Extension Host restart now reselects only the
saved model ID/version after the first real text edit's 200 ms debounce and
only when the non-secret setup-completed marker and saved model identity exist.
It checks current access before sending and does not restore on activation,
setting events, cursor-only changes, a missing setup marker, or a missing model
identity. A real VS Code/Copilot restart session has not yet established that
saved access restoration and exact model selection behave as expected. VS Code 1.90 finalized these APIs for
Insiders only; they became available in Stable in 1.91. The extension keeps
its 1.90 engine floor for ordinary editing and reports AI as unavailable on
builds without the public API. Copilot consent persistence, real-service
behavior, Japanese OS IME interaction, Command Palette/Quick Pick focus,
screen-reader output, restart restoration, and real-user utility/latency remain
manual checks. Leave the PR Draft until those checks are completed. Fake
models and browser simulations are automated regressions only, not Copilot
acceptance evidence. Real Copilot code and Mermaid completion quality,
validation, authorization, and usage behavior also remain unverified.

The toolbar button shows the shared application setting and model availability
without a separate StatusBarItem. Transient failed and timed-out outcomes pause
further model requests using internal exponential backoff of 1, 2, 4, 8, 16,
then at most 30 seconds.
The delay is not shown to users. The current public LanguageModelError
contract documents code and cause but no retry-after value, so Mint does not
infer or display a service retry timestamp. A Blocked result remains a
distinct service/account limit state and is not automatically retried.

The `copilot`, `copilot-blocked`, and `copilot-not-connected` toolbar SVGs are
from Microsoft's [vscode-codicons](https://github.com/microsoft/vscode-codicons)
repository at commit `4dc95c8e7cf691086ace683dcb5755d0190d5eb3`, under the
[Creative Commons Attribution 4.0 International license](https://creativecommons.org/licenses/by/4.0/).
The SVG assets are unmodified.

#### Copilot product acceptance matrix — pending

This matrix is fixed synthetic input only. No user document, workspace file,
or private prose is to be sent. The marker ⟦cursor⟧ marks the insertion point
and is not part of the Markdown sent to the model. The notation \n means one
actual LF. Each case is planned for three repetitions where service
availability and quota allow; every attempted opportunity stays in the
denominator, including no-request, empty response, timeout, unsafe, stale,
cancelled, and blocked outcomes.

Japanese cases:

- **J01 — 本文・文中:** 「今回の更新では⟦cursor⟧既存の設定を保ちます。」
- **J02 — 本文・文中:** 「利用者は変更内容を⟦cursor⟧確認してから保存できます。」
- **J03 — 本文・文末:** 「この処理は既存ファイルを変更しません。⟦cursor⟧」
- **J04 — 見出し・文中:** 「## 初回の⟦cursor⟧設定手順」
- **J05 — 見出し・文末:** 「## 変更後の確認⟦cursor⟧」
- **J06 — 箇条書き・文中:** 「- 設定ファイルを⟦cursor⟧読み込んで状態を確認します。」
- **J07 — 箇条書き・文末:** 「- 保存結果を⟦cursor⟧」
- **J08 — 番号付きリスト・文中:** 「1. 入力内容を⟦cursor⟧検証してから処理します。」
- **J09 — 番号付きリスト・文末:** 「2. 出力先を⟦cursor⟧」
- **J10 — 入れ子リスト・文中:** 「 - 問題の詳細を⟦cursor⟧記録して担当者へ共有します。」
- **J11 — 前後に文脈がある空段落:** 「前の段落では手順を説明します。\n\n⟦cursor⟧\n\n次の段落では結果をまとめます。」
- **J12 — 見出しと本文に挟まれた空段落:** 「## 更新の確認\n既存の設定を読み込みます。\n\n⟦cursor⟧\n\n最後に結果を確認します。」
- **J13 — リンクを含む本文:** 「参照先は [公開ガイド](https://example.test/guide) にまとめました。⟦cursor⟧」
- **J14 — 強調を含む本文:** 「**重要な設定**は⟦cursor⟧既定値を変えません。」
- **J15 — 既存の後続行を保つ文中:** 「変更内容を保存した後は、⟦cursor⟧\n次の手順へ進みます。」

English cases:

- **E01 — body, mid-sentence:** “This update keeps⟦cursor⟧the existing settings intact.”
- **E02 — body, mid-sentence:** “Users can review the change⟦cursor⟧before saving the file.”
- **E03 — body, paragraph end:** “This operation does not modify existing files.⟦cursor⟧”
- **E04 — heading, mid-line:** “## Initial⟦cursor⟧setup steps”
- **E05 — heading, line end:** “## Verifying the change⟦cursor⟧”
- **E06 — unordered list, mid-sentence:** “- Read the settings file⟦cursor⟧and verify its values.”
- **E07 — unordered list, item end:** “- Record the save result⟦cursor⟧”
- **E08 — ordered list, mid-sentence:** “1. Validate the input⟦cursor⟧before processing it.”
- **E09 — ordered list, item end:** “2. Choose the output location⟦cursor⟧”
- **E10 — nested list, mid-sentence:** “ - Record the problem details⟦cursor⟧and share them with the owner.”
- **E11 — empty paragraph with surrounding context:** “The previous paragraph explains the steps.\n\n⟦cursor⟧\n\nThe next paragraph summarizes the result.”
- **E12 — empty paragraph between heading and prose:** “## Update check\nLoad the existing settings.\n\n⟦cursor⟧\n\nFinally, verify the result.”
- **E13 — body containing a link:** “The [public guide](https://example.test/guide) contains more detail.⟦cursor⟧”
- **E14 — body containing emphasis:** “The **important setting**⟦cursor⟧keeps its default value.”
- **E15 — mid-sentence with an existing following line:** “After saving the changes,⟦cursor⟧\ncontinue with the next step.”

Code and Mermaid cases use only these synthetic inputs:

- **C01 — JavaScript mid-expression:** `values.⟦cursor⟧map((value) => value * 2)` inside a fenced `js` block. Confirm the model returns code only, the existing prefix/suffix remain exact, and Tab acceptance is one Undo step.
- **C02 — Python line continuation:** `def greet(name):\n    ⟦cursor⟧` inside a fenced `python` block. Confirm indentation and that no Markdown fence is inserted.
- **M01 — flowchart continuation:** `flowchart TD\n    A[Start] -->⟦cursor⟧` in the Mermaid source editor. Confirm the complete proposed diagram passes the packaged Mermaid parser before display and the draft remains unapplied until Insert/Update.
- **M02 — sequence continuation:** `sequenceDiagram\n    Alice->>Bob: ⟦cursor⟧` in the Mermaid source editor. Confirm the resulting diagram remains valid and preserves the existing sequence type.

The operator records a separate row for each case/repetition with: target
surface; outcome category; request sent or not; cold or warm state; model ID
and version; VS Code version and OS; input-stop-to-request, request-to-first-response,
request-to-complete-response, and validation-to-display durations; displayed
and displayed-within-three-seconds flags; and a human rating of usable as-is,
usable with a minor edit, or unusable with a short reason. Report Japanese and
English separately. Publish the all-opportunity display rate and timeout rate
alongside the latency distribution for successful displays. Do not omit slow,
empty, or failed opportunities to improve p50/p95.

Run one 3–5 minute continuous synthetic-writing session per language. Include
both cold startup/first authorized request and warm requests. Check first-time
consent from the command, refusal then explicit recovery, automatic setting
remaining off until changed, Tab/Escape, native Undo/Redo, and the restart
scenario. For restart, complete consent in an active Mint panel, enable auto
trigger explicitly, close and reopen VS Code, then type into the same
synthetic document without invoking the command. Confirm that selection starts
only after the 200 ms real-input debounce and that `canSendRequest(model)` is
true before any request. Record whether VS Code/provider UI asks for further
consent. If it does not resume, record that result as a blocker; invoke Suggest
Continuation once only after recording the restart outcome to verify manual
recovery, not to mark restart acceptance passed.

**Acceptance status: NOT RUN.** Automated fake-model/browser suites made
**0 real Copilot requests** and do not fill any case or repetition in this
matrix. Product acceptance remains blocked on a supported VS Code Stable
build, a Copilot model and user consent, a local trusted desktop workspace,
and an operator who can perform and rate the prose, code, and Mermaid synthetic
cases. Keep the PR
Draft until results are recorded here.

On 2026-10-05, `npm run compile`, `npm test` (1,504 tests across 72 files),
`npm run lint` (zero errors; 92 `no-explicit-any` warnings), and
`npm run format:check` passed. `npm run test:browser:ai` passed ghost
integrity, Tab, browser-host Undo/Redo, input debounce, clipboard exclusion,
prose/code/Mermaid targets, themes, and Preview checks. `npm run
test:browser:blocks` passed block interactions and all five required fixtures
in Rich Editor, dedicated Preview, and native Preview. `npm run test:extension`
passed in installed VS Code 1.140.0; its fake Language Model made one request
and confirmed ghost display left native text unchanged and the isolated
Undo/Redo boundary passed. This is not real Copilot acceptance. `npm run
package` passed and verified the 0.9.0 VSIX and bundled formatter.

The recorded AI benchmark on macOS arm64 / Node 24.5.0 measured short English
mapping/context/insertion-safety/input-reconciliation at p50/p95 0.502/0.765
ms and Japanese at 0.527/0.592 ms. A 5,000-prose-block case measured
30.36/35.65 ms and a 2,000-table-row case measured 26.66/27.07 ms. These are
local processing costs only; the benchmark excludes model and network latency.

Automated runs made zero real Copilot requests. Real Copilot consent and
Japanese/English usefulness and latency cases, saved-access restoration after
restart, VS Code 1.90 behavior, OS Japanese IME, Command Palette/Quick Pick
focus, screen reader, and service-side exclusion behavior remain unverified.
The Language Model API is stable starting in VS Code 1.91; 1.90 exposes it only
in Insiders, so this extension keeps its 1.90 engine floor for ordinary editing
and disables AI when the public API is absent. After a saved setup, the
implementation attempts public model reacquisition only after debounced real
text input; fake-model tests do not establish provider consent persistence or
this path's behavior in VS Code. Keep PR #147 Draft until these product
acceptance gaps, especially restart restoration, are resolved and recorded.

## Issue #131 standalone HTML export (0.6.0)

The toolbar's **Export** button and the `Markdown Mint: Export as HTML`
Command Palette command produce a self-contained HTML file from the current
Markdown `TextDocument`. When the command starts from the Rich Editor, it first
passes through that active webview so composition and pending edits are
acknowledged before the host reads the snapshot. The host validates the version,
asks for a destination with `showSaveDialog()`, and writes through
`workspace.fs.writeFile()`; cancelling the dialog performs no write. HTML export
does not require Chrome, Edge, Chromium, or any browser dependency.

`createExportHtml()` uses the existing profile-aware `renderMarkdown()` output.
The document embeds the shared renderer stylesheet plus light export overrides,
converts local image references to data URIs, preserves data and HTTPS images
without fetching them, and inlines KaTeX fonts. It includes the existing
packaged Mermaid runtime only when a rendered Mermaid placeholder is present;
the CSP hash authorizes that exact runtime and blocks other script sources.
An export-only image resolver and parse option allow absolute local `file://`
image references to reach the resource embedder; the ordinary core/Preview
renderer keeps its current `safeUrl()` policy. Export HTML pins both document
roots to `vscode-light`. GitLab mixed-task checkboxes use static CSS so their
appearance does not depend on the optional Mermaid runtime.

Export failures use VS Code error notifications. Export reads the current
unsaved source without editing the document, changing its profile, or touching
its undo history. Automated coverage is in
`tests/extension/export/htmlExport.test.ts`, the extension provider and protocol
tests, and `tests/webview/writing-ux.test.ts`. The generated-HTML Chromium
smoke suite is `npm run test:browser:html-export`; it checks the export in a
dark-preference browser, including CSP, Mermaid, images, palette, and all three
GitLab task states.

## Issue #132 PDF export (0.7.0)

The Export menu offers HTML and PDF. The `Markdown Mint: Export as PDF`
Command Palette command uses the same current, unsaved Markdown snapshot and
`createExportHtml()` result as HTML export, then passes that standalone document
to an installed Chrome-family browser through the Chrome DevTools Protocol. It
does not maintain a second Markdown renderer. The webview defers PDF requests
until the latest edit acknowledgement arrives; canceling the save dialog does
not resolve or launch a browser.

PDF output uses A4 portrait pages, CSS-managed 16 mm margins, white background,
and printed backgrounds. The renderer waits with bounded timeouts for KaTeX
fonts, local/data images, and the existing Mermaid `data-mm-mermaid-state` to
reach `rendered`; a Mermaid rendering failure stops the export with a specific
error. The browser uses a temporary profile and is closed on success and
failure; the profile, DevTools connection, and PDF stream are cleaned up on all
paths. PDF bytes are written with `workspace.fs.writeFile()`, and export does
not modify Markdown, editor state, profile, or undo history.

During PDF printing, unchecked and checked task inputs are replaced with
temporary link markers so Chrome supplies the final page and rectangle after
pagination. Those markers become editable PDF AcroForm checkboxes with their
original checked state; marker annotations are removed and ordinary URL links
are retained. GitLab mixed `[~]` tasks stay static. Changing a PDF checkbox
changes only the PDF and never writes back to Markdown. Documents without task
checkboxes skip PDF form post-processing.

Chromium resolution checks
`markdownMint.export.pdf.chromiumExecutablePath`, then known Chrome, Edge, and
Chromium locations on macOS, Windows, or Linux. A configured but invalid path is
reported directly rather than silently falling back. If no browser is
available, a VS Code modal explains that Chrome, Edge, or Chromium is required
and offers **Get Chrome**, which opens the official Chrome download page. The
extension never downloads or installs a browser, and
`ExtensionContext.globalStorageUri` is not used for PDF browser management.
Remote SSH, Dev Containers, and WSL need a browser in the extension host
environment.

The render fixture is `tests/md/pdf-export.md`; the actual Chromium PDF smoke
suite is `npm run test:browser:pdf-export`. Unit coverage in
`tests/extension/export/browserDiscovery.test.ts`, `cdpClient.test.ts`, and
`chromePdf.test.ts` fixes browser priority, OS candidates, CDP request handling,
PDF settings, timeout paths, and process cleanup. Native extension-host
acceptance is still a separate check.

## Issue #124 Mermaid startup performance (0.5.5)

The dedicated Webview no longer embeds a loading `<script>` for the packaged
Mermaid runtime. The Extension Host supplies the local runtime URI and CSP
nonce as root configuration; `src/webview/mermaidValidation.ts` owns one
shared load promise used by both diagram rendering and syntax validation.
Concurrent first requests therefore create one local script element. A failed
load keeps the existing escaped Mermaid source and offline fallback message;
it does not make the rest of the editor unavailable. Native Markdown Preview
uses the lightweight `dist/mermaid-loader.js`, which requests
`dist/mermaid.js` only when a Mermaid element exists.

Production builds are minified with `keepNames` retained for useful selection
diagnostics, while `npm run dev` keeps non-minified sourcemapped bundles.
`npm run verify:package` and `npm run package` require both Mermaid assets, and
the existing generated third-party notice path remains part of every build.

The reproducible benchmark is `npm run benchmark:mermaid-startup` (five local
Chromium samples by default). On 2026-09-22, the `origin/main` 0.5.4 build
loaded the 8,346,647-byte `mermaid.js` for an ordinary document and reached an
editable surface in a 421.5 ms median. The 0.5.5 build requested Mermaid zero
times for the ordinary document and reached editability in 190.8 ms median;
its first Mermaid use made exactly one request, with a 3,769,058-byte transfer
and 246.3 ms median from the first Mermaid request to the first rendered SVG.
The production file sizes are 1,743,401 bytes for `webview.js`, 464,943 bytes
for `mermaid-loader.js`, and 3,768,758 bytes for `mermaid.js` (the previous
non-minified sizes were 3,145,992 and 8,346,347 bytes for `webview.js` and
`mermaid.js`). These are local benchmark values, not hardware-independent
budgets.

## Repository layout and VSIX package boundary

Repository assets are separated by their consumer:

- `assets/icon/` — Marketplace extension icon (`icon.png`).
- `assets/menu/common/` — Markdown Mint common UI / toolbar icons.
- `assets/menu/github/` — GitHub-specific Alert icons.

SVG sources remain build-time `?raw` imports and are embedded into the
JavaScript bundles; the runtime `media/` CSS remains separate.

README-only media is stored under `docs/media/`, and the Markdown fixtures are
under `tests/md/`. The GitHub Markdown test suite, including its local images,
is under `tests/github-markdown-test-suite/`. The `.vscodeignore` package
boundary excludes `tests/**`, `docs/**`, and build-embedded `assets/**/*.svg`,
while retaining `assets/icon/icon.png` because it is registered as the
extension icon in `package.json`.

`npm run package` now verifies both the bundled formatter and the generated
VSIX. The VSIX check requires the runtime files and extension icon, rejects
repository-only test/docs/source files and standalone SVG/demo assets, and
enforces the package-size budget.

## Synchronization, save, and recovery boundary

The host `TextDocument` remains the sole authoritative source. Webview input is
sent as one operation at a time; later typing replaces the queued candidate but
never the in-flight snapshot. A duplicate or delayed acknowledgement for an
already-observed version is ignored, while a newer acknowledgement from
another panel is treated as an authoritative external update. If a host
notification reports a newer source, Markdown Mint compares the exact pending
base, local draft, and external source. Non-overlapping line changes are applied to the latest source;
overlapping changes, repeated stale responses (maximum three attempts or
30 seconds), and actual workspace-application failures preserve the local
draft and stop only the unsafe path.

Saving is a separate operation. The save request records the version it asked
VS Code to save. A successful `TextDocument.save()` remains successful even if
new input arrives afterward; that input stays dirty and is synchronized as its
own edit. `savedVersion` is reported only when the resulting document is known
to be clean, so a later version is never mislabeled as the version on disk.
Format-on-save uses the existing VS Code save lifecycle and does not alter the
user's auto-save setting. Real save failures are recorded in the Markdown Mint
Output channel and surfaced through VS Code's error notification.

VS Code also handles the Cmd/Ctrl+S forwarded from the webview. While that save
runs its participants, it refuses `TextDocument.save()` with `false`. This is
not a failure: Markdown Mint waits up to 10 seconds for the running save,
without blocking edit synchronization, and reports a failure only if the
document is still unsaved (Issue #169).

Recovery state is retained independently of the editor DOM. The root recovery
slot belongs to the current draft; a structured draft that cannot be restored
automatically is moved to a separate `pendingRecovery` slot before later input
is persisted. After webview recreation, a draft is restored automatically only
when its document id, profile, and exact base source still match; an empty
draft is valid. A draft from another document or a changed base remains stored
and is not silently applied. A pending draft can be reviewed, opened as a
separate untitled document, or explicitly discarded; closing the review keeps
it. Only one pending slot is retained, and an invalid or overflowing write is
left untouched rather than deleting an older draft. Parser failures keep the
raw Markdown and route editing to VS Code's standard source editor. Serializer
failures keep the ProseMirror state and a JSON recovery snapshot without
replacing it with `lastValidMarkdown`. Native filesystem read-only constraints
are never overridden.

There is no dedicated bottom status element, empty status bar, or persistent
replacement banner for these internal states. Only an actual save failure or
an external change that cannot be safely integrated requires a standard VS Code
notification; the preserved source and local draft remain available at that
boundary. The acceptance fixtures used for the current manual/browser check
are `tests/md/common-test.md`, `tests/md/github-test.md`,
`tests/md/github-test-class-B.md`, `tests/md/gitlab-test.md`, and
`tests/md/gitlab-test-class-B.md`.

## Current UI refinement

The following interaction and validation record belongs to the 0.0.3 UI pass.
The focused browser checks were complete in that build. Native integration was
exercised separately there; native VS Code visual geometry is kept distinct
from the browser evidence.

## Selection and Insert popup interaction refinement

In the Rich Editor, pressing Escape from the Selection Toolbar returns focus to
the editor and collapses a non-empty text selection at its ProseMirror head.
This is a selection-only transaction with history disabled, so it does not
change Markdown, dirty state, or host edit messages. The toolbar is hidden after
the collapse, while dialogs and other modal Escape behavior remain separate.

The shared empty-line Insert popup, opened from either `+` or `/`, keeps focus
inside its visible, enabled menu items when Tab or Shift+Tab is pressed and
wraps at either end. Arrow/Home/End navigation remains the existing grid
behavior. Slash navigation alone does not materialize or consume `/`; Escape
continues to materialize one literal slash. Block Profile Features are
generated from `PROFILE_FEATURES` and filtered through `getProfileFeatures` for
the active GitHub, GitLab, or CommonMark profile. GitHub therefore exposes
Alert, Details, Math, and Mermaid diagram through the shared existing dialogs,
while CommonMark exposes none of these profile-specific items.

The corresponding `tests/webview/writing-ux.test.ts` coverage checks forward and
backward selections, plus/slash Tab wrapping, no-edit slash navigation, Alert
dialog insertion, accessibility state, and profile switching. Native operating
system focus traversal and IME candidate UI remain separate manual checks.

## Mermaid editor modal (0.1.0)

Mermaid Insert and Edit dialogs use a large, viewport-bounded layout with the
source editor occupying the flexible space between the title/status header and
the action row. The visual “Diagram source” label is hidden, while the
textarea retains its accessible name. The header reports the bundled Mermaid
runtime version and the current validation state, including a humanized
diagram type after a successful parse.

An empty new Mermaid insertion opens at `Choose a Mermaid template`; the code
editor title is `Edit Mermaid` for both new and existing diagrams. Existing
Math, Alert, Details, and other feature dialog titles remain unchanged.

Validation removes the same NUL characters and Mermaid directives as the
renderer before calling the bundled Mermaid runtime's `parse()` method. It is
debounced during typing, rejects empty and over-limit input, and guards
delayed results against newer input or a closed dialog. Insert diagram and
Update diagram, including Ctrl/Cmd+Enter, require a current successful
validation result.
The renderer continues to use the existing strict security configuration and
sanitization path.

## Rich Editor link navigation

The Rich Editor follows links only for the platform primary modifier: Cmd+Click
on macOS and Ctrl+Click on Windows/Linux. Ordinary clicks still reach
ProseMirror for caret placement, selection, and link-text editing, while the
Rich Editor prevents the Webview's default navigation. Hovering a link uses the
existing tooltip mechanism to show the platform-specific follow-link hint.

External `http`, `https`, `mailto`, and `tel` destinations are sent as the raw
DOM `href` to the Extension Host and opened with `vscode.env.openExternal`.
Relative paths are resolved with `vscode.Uri` from the current document URI;
root-relative paths use the document's workspace folder and never fall back to
the filesystem root. Percent-encoded path components are decoded before they
are passed to `vscode.Uri.joinPath`; raw query and fragment delimiters retain
their existing split behavior, and malformed percent escapes are rejected.
Existing targets are opened with `vscode.open`, preserving VS Code's normal
editor association. Targets are classified with `workspace.fs.stat`; directory
links use `revealInExplorer`, even when the Markdown destination has no
trailing slash. Query and fragment components are removed before file-system
lookup and local file or Explorer navigation. A missing target or an access
failure produces a concise notification only when the user invokes the link.

Fragment-only links use the existing `id` attributes inside the current Rich
Editor DOM, including generated heading, TOC, and footnote targets. They do not
send a Host message or create Markdown, dirty-state, or undo changes. A
file-plus-fragment link opens the file and safely ignores the fragment. The
Dedicated Preview and VS Code native Markdown Preview are unchanged. Host-side
scheme validation rejects `javascript`, `command`, `vscode`,
`vscode-insiders`, `data`, and every other unapproved scheme; the protocol also
caps untrusted hrefs with `MAX_RESOURCE_URL_LENGTH`.

## Rich Editor workspace file and directory autocomplete

Link dialogs and the selected-text Link picker search files and directories;
Image dialogs remain limited to supported image files. Directory candidates
show a folder icon, their name, and their containing workspace path separately.
Selecting one inserts a document-relative destination with a trailing slash.
Link text defaults to the selected file or directory name only when the Link
text field is empty; existing or user-entered link text is preserved. The
candidate list keeps its flat normal layout, internally scrollable list, and
single `activeIndex` source of truth. Arrow navigation and real pointer
movement update only the previous and next rows, `aria-selected`,
`aria-activedescendant`, the path footer, and list scroll position; they do not
rebuild candidate DOM. Non-active CSS `:hover` does not add a selection
background, while high-contrast and forced-colors active-row outlines remain
available.

The Extension Host warms `findFiles` discovery and the prepared file index when
the Link or Image UI opens. Image searches use that file-only index and do not
wait for directory enumeration. The first Link query extends the shared file
index with directories collected from file parents and one cached,
breadth-first `workspace.fs.readDirectory` scan for empty directories. The
workspace root is depth zero; the scan offers and reads directories through
depth 12, with limits of 500 directory reads, 5,000 entries, and 150 ms per
workspace folder. A child beyond depth 12 is not offered or queued. If a limit
is reached, unvisited empty directories are not offered; file-parent candidates
remain available. The scan runs once per cache lifetime instead of on each
keystroke. In-flight file-index warm-ups and directory scans for the same
workspace, scheme, and authority share cached promises. Cache-warm queries
score prepared metadata first, materialize document-relative Markdown paths
only for the bounded top ten, and preserve the existing deterministic ranking.
`.git/**`, `node_modules/**`, and enabled VS Code `files.exclude` patterns,
including brace alternatives, character classes, platform case rules, and
conditional sibling clauses, are excluded. Create, delete, rename,
workspace-folder, and `files.exclude` changes invalidate discovery and its
indexes.

The first search or warm-up of a workspace folder also registers a create/delete
filesystem watcher for it. An event from another application, or a successful
Mint image import, marks only the workspace folders containing that path dirty;
it never starts a scan itself, and the next search rebuilds discovery once.
Content changes and events below hidden or excluded paths are ignored. A
discovery that started before an invalidation cannot replace or discard the
newer cache. Watchers are released when workspace folders change or the
extension is disposed.

Cached workspace discovery is reused for at most 5 seconds, which remains the
fallback for paths in `files.watcherExclude`, providers that cannot watch, and
missed events. This avoids a recursive filesystem scan on each keystroke and
works through the workspace file provider for local, remote, and virtual
workspaces. The unit suite covers invalidation, stale discoveries, and disposal;
the Extension Host acceptance creates and deletes a file through Node with the
timed refresh disabled. Remote and virtual workspace watching is not verified.

The focused unit and Chromium regressions cover state transitions, stale
responses, active-row DOM reuse, warm-up sharing, flat styling, three entry
points, and the required fixture display checks. The cache-warm benchmark
commands are:

- `npm run benchmark:file-search` — shared file/directory ranking at 1k, 10k,
  and 50k synthetic entries, plus cold and cached Host searches and a delayed
  directory scan that exercises the 150 ms limit.
- `npm run benchmark:file-search:browser` — Chromium browser harness at the
  same sizes for Link modal, Image modal, and selected-text picker.
- `npm run benchmark:file-search:extension` — real VS Code Extension Host
  `WorkspaceFileSearchHost.searchFiles` on the acceptance workspace, including
  cold/cached Image and Link queries and the directory scan time limit.
- `npm run test:extension:file-search` — run workspace-file-search acceptance
  independently of the broader CodeLens acceptance path.

Benchmark reports keep Host/harness message handling, Webview DOM mutation,
and `requestAnimationFrame` paint opportunity separate. `dom-update` means
that the candidate DOM mutation returned; a `requestAnimationFrame` timestamp
is only an opportunity for painting and does not prove that pixels were
painted. The public VS Code acceptance API does not expose the native Webview
DOM, so an end-to-end native Extension Host message/DOM/paint measurement and
the real operating-system IME candidate UI remain unverified manual
boundaries.

## Image file drag-and-drop import (0.2.0)

Image insertion is documented as Shift + drag-and-drop from Finder, Windows
Explorer, or the VS Code Explorer because that is the supported Webview route
for external resources. The Rich Editor consumes a drop when it contains a
supported image in either `DataTransfer.files` or a `text/uri-list` payload.
URI lists are parsed as ordered CRLF/LF-separated resources, ignoring blank and
`#` comment lines and decoding percent-encoded basenames; a supported image
resource is never allowed to fall through as raw path or URI text. A mixed drop
imports only supported images and consumes the whole event, while a drop with
no supported image continues through the normal ProseMirror handler.

PNG, JPEG/JPG, GIF, WebP, and SVG files are read in the Webview and sent as
bounded base64 payloads; the Webview never writes to the filesystem. For VS
Code Explorer resources, the Webview sends only the URI and the Extension Host
validates the parsed workspace resource, reads it through `workspace.fs`, and
then joins the same byte-oriented save pipeline. The wire protocol checks
message shape and bounded fields; the Extension Host owns semantic validation
of empty payloads, MIME/extension combinations, readable file resources, and
unsafe names. It applies the 10 MB limit, creates the Markdown document's
sibling `images` directory through `workspace.fs`, writes one same-directory
temporary file, and atomically claims the first available basename (then `-1`,
`-2`, and so on) by retrying `rename(..., { overwrite: false })` against that
same temporary file. Temporary files are cleaned up after both successful and
failed attempts. The returned `./images/<basename>` source encodes only the
basename segment for URL semantics while preserving the real filesystem name.
Unsupported images, unsafe names, oversized payloads, unreadable or
out-of-workspace resources, and failed writes leave the Markdown document
unchanged and use the existing VS Code error notification route. SVG is kept
as an external image resource; its XML is never injected into the Webview DOM,
and no new SVG data URI source is accepted.

Image reads and writes run in their own queue per document, one image at a time
in drop order, so a slow file provider does not delay edit synchronization,
acknowledgements, or saves. A save finished while an image is pending does not
include it; inserting the image later is a normal new edit. When the panel is
closed, imports that have not started are dropped. File I/O that already started
cannot be cancelled, so it still finishes its temporary-file cleanup, but its
result is not applied to another editor.

Each imported file receives an independent request id. Its pending drop
position is held as a point anchor in a ProseMirror plugin state and widget
decoration; every transaction maps that position with an association toward
the inserted content. When an edit deletes the original point, the mapped
boundary remains pending and is revalidated when the host returns rather than
being silently discarded. The existing `image` node is inserted only after the
host returns, and the initial drop position is schema-preflighted before any
file is read or saved. Pending decorations are not serialized, and the normal
image insertion transaction is undoable while the saved file is intentionally
retained on Undo.

Protocol, Extension Host, and Webview regressions cover validation, URI-list
parsing and resource-drop fall-through protection, atomic
concurrent duplicate names with both payloads retained, URL-special basenames,
255-character collision suffixes, temporary-file cleanup, unsafe paths, size
and write failures, one-write collision retries, zero-byte and generic-MIME
correlated failures, non-image fall-through, invalid code-block preflight,
mapped positions, destructive pending-anchor edits, multiple-file order,
failure cleanup, serializer round trips, and temporary-state
non-serialization. At 0.2.0, the unit suite passed 820 tests across 38 files; the
browser block suite also passed all five required
fixtures (`common-test.md`, `github-test.md`, `github-test-class-B.md`,
`gitlab-test.md`, and `gitlab-test-class-B.md`) on Rich, dedicated preview, and
native-preview surfaces. The spacing suite passed 37 Rich/preview and 37
native cases. Compile, lint (0 errors; 87 `any` warnings), format
check, and the installed Extension Development Host acceptance suite all
completed successfully. Manual checks:

- macOS Finder real Shift + PNG drag/drop: not tested (the native drag
  automation returned `noWindowsAvailable`).
- VS Code Explorer real Shift + image resource drop: not tested.
- image persistence after reopening the document: not tested.
- duplicate filename collision behavior: not tested.
- Undo removing the Markdown reference while retaining saved image files: not
  tested.
- JPEG: not tested.
- WebP: not tested.
- SVG real drop: not tested.
- GIF animation: not tested.
- Windows Explorer real file drop: not tested.
- Remote SSH actual filesystem import: not tested.
- operating-system IME interaction: not tested.

## Clipboard image paste (0.10.0)

Pasting in the Rich Editor imports PNG, JPEG, GIF, WebP, and SVG files from the
clipboard through the same request queue, 10 MB limit, validation, and
`./images` save path as a dropped file. Nothing is uploaded.

- Text wins over pictures. Excel, Word, and similar applications add a picture
  of the copied text, so an image is imported only when the clipboard has no
  table and no text other than the names or paths of the copied files. An image
  copied from a web page is saved locally instead of linking to its remote URL.
- Chromium names every clipboard bitmap `image.png`. Such an image is saved as
  `image-YYYYMMDD-HHMMSS.<ext>` in local time with the alt text `image`. An
  image file copied in a file manager keeps its name.
- The image is inserted at the caret, including in headings, lists, and table
  cells. A selection is replaced only after the host has saved the image, and
  only if it was not edited meanwhile, so a failure never loses text.
- Text typed while the image is being saved stays after the image, and the caret
  is mapped instead of moved.
- Code blocks, raw blocks, and selections outside text show an error and change
  nothing. Textareas and inputs keep their native paste behavior.
- Undo removes the Markdown reference and keeps the saved file.

Webview tests cover the clipboard priority, naming, selection, concurrent typing,
failure, and insertion contexts. The browser block suite pastes a bitmap and a
spreadsheet-like payload from Chromium's real clipboard with the keyboard.

Checked in VS Code 1.151.1 on Linux with a bitmap written by the Chromium
clipboard API: Ctrl+V saved and displayed the file, Ctrl+S stored the relative
path, Ctrl+Z restored the text, and a spreadsheet-like payload became a table.
Manual checks:

- macOS and Windows screenshot tools: not tested.
- image file copied in Finder or Windows Explorer: not tested.
- real Excel, Word, and Google Sheets clipboards: not tested.
- Remote SSH: not tested.
- paste during an operating-system IME conversion: not tested.

## Alert inline editing refinement

Alerts keep their existing visual design and raw Markdown representation while
their inline textarea becomes more responsive. Alert input updates the source
without rebuilding the textarea on every keystroke, resizes before dispatching
the source update, preserves lazy blockquote continuation lines and quoted
blank lines, and keeps the source line-ending style. Preview and compatibility
updates are coalesced for a burst of native textarea input while source,
recovery, and host synchronization remain immediate. An ArrowRight at the body
end or ArrowLeft at the body start moves directly to a consecutive Alert body
or adjacent text block; the reverse boundary moves from a paragraph into the
Alert body. At the final Alert, an arrow is handled without changing the
selection, document, or scroll position. Textarea composition events,
non-collapsed selections, and native host Undo/Redo commands keep their native
behavior.

The webview regression suite covers these flows, including CRLF and
save/reload round trips. Live VS Code and operating-system IME behavior remain
manual checks.

Alert bodies remain directly editable on a single click. The header and body
both open the existing Profile Feature dialog on a double click; Alert type
and detailed body changes are made there. A single click on the header does not
open a picker or dialog. The dialog flushes the native textarea before taking
its edit snapshot, retains stale-target and composition/conflict guards, and
restores the body caret after Cancel or Update.

## Alert body focus and modal editing (0.0.37)

The Alert NodeView still uses a ProseMirror `NodeSelection` for block-boundary
navigation. Focusing its native textarea adds the `mm-alert-body-focused`
visual state, which suppresses only the selected-node outline while the body
has focus; blur removes that state. Opening the edit dialog uses a separate
`mm-alert-dialog-open` state so the background Alert does not show a blue block
outline while the dialog is active.

The old single-click type picker, select, and **Edit source…** action are no
longer rendered. Physical header clicks are inert, while a zero-detail
synthetic click from programmatic or assistive-technology activation, keyboard
Enter/Space, or a header/body double click uses the existing Alert edit dialog.
The physical clicks that precede a double click remain inert. Cancel restores
the original body selection without a host edit. Update changes the existing
Alert in place, preserving marker/body source behavior and the existing
stale-document, conflict, recovery, and composition protections.

## Alert header activation semantics (0.0.38)

The Alert header remains a focusable `role="button"` with the accessible name
`Edit Alert`. Physical mouse clicks use their nonzero `MouseEvent.detail` and
remain inert, including the clicks that precede a double click. A zero-detail
synthetic click, Enter, or Space uses the same guarded edit-dialog path. An
already-open dialog absorbs the follow-up synthetic event so it cannot flush or
open a second dialog.

## Rendered block editing and selection (0.0.39)

Math and Mermaid rendered blocks no longer show a persistent source label. Their
NodeView is focusable with an accessible Edit Math or Edit Mermaid name; a
physical single click keeps normal selection behavior, while a double click or
Enter/Space reuses the existing guarded Profile Feature edit dialog. Double
clicks and keyboard events from links, buttons, inputs, selects, and textareas
inside a renderer are left to those controls.

Details and Code NodeViews select the whole ProseMirror node when their outer
padding, Details header whitespace, Code header whitespace, or line numbers are
clicked. Details toggles, summary controls, body content, Code text, language
controls, menus, and Copy/Expand/More actions retain their existing behavior.
The nearest nested Details owns its padding event and stops it before an outer
NodeView can observe it. Selection transactions set `addToHistory: false`, so
selection alone emits no host edit or dirty state; standard ProseMirror
Delete/Backspace then removes the selected block and the host-backed Undo/Redo
path restores its exact source.

## Details scanner inline token boundaries (0.0.36)

Details range discovery now asks markdown-it's inline tokenizer which source
fragments are actual `html_inline` tokens. It accepts a candidate only when the
complete token is a `<details>` or `</details>` tag. A `<span>` token therefore
consumes its quoted attributes as one unit; strings such as `title="</details>"`
or `data-open="<details>"` cannot close or nest the surrounding block. The same
token boundary keeps link destinations and titles, image alt labels, entities,
and escaped punctuation out of the Details stack. `code_inline` tokens are
opaque. HTML comments remain atomic, while a real Details token after a comment
terminator on the same line remains discoverable.

The position wrapper records `state.pos` when markdown-it emits each inline HTML
token; it does not rebuild or normalize the HTML. Image-label child tokenization
is intentionally outside the enclosing state, so an alt label containing
`</details>` is not promoted to a candidate. The existing block analysis still
provides the paragraph, fence, raw HTML, quote, list, heading, and math ranges,
and the configured GitHub, GitLab, and CommonMark parser is used for every
inline context. The caller's `html` option is restored after the temporary scan.

Summary splitting uses the same actual boundary tokens to locate `</summary>`.
Consequently an inline attribute containing `</summary>` cannot truncate a
summary source, while a real Details/summary token inside a summary still marks
that header unsupported. Profile-aware cached ranges and immutable-node WeakMap
entries continue to serve rendering, serialization, and direct heading edits.
All source bytes, tag spelling, attribute order, quote style, entities, unknown
HTML, separators, and LF/CRLF/CR endings remain source-preserving.

Core regressions cover double and single quoted attributes, `>` and `&quot;`,
opening/closing strings together, inline summary attributes, link titles,
image alt text, all three profiles, and a caller parser whose HTML option starts
disabled. The earlier block-context, raw HTML type 1–7, nested Details, escape
parity, Math/table, 80+ Details cache, heading-ID/TOC, Alert, Code, and cursor
regressions remain in the suite. The browser regression opens a structured
Details containing Details-like strings in summary and body HTML attributes,
toggles it without edits, single-click edits the summary, types in the body,
and compares every saved source byte. The inline HTML is rendered safely and no
dialog is opened.

Final 0.0.36 verification includes the latest main integration from 0.0.35.
The core suite has 566 tests across 33 files; 31 new cases cover this inline
boundary fix and all earlier Details regressions remain enabled. `npm run
compile`, `npm test`, `npm run lint` (zero errors, 49 warnings), `npm run
format:check`, `npm run test:browser:blocks` (16 groups plus the five required
fixtures on Rich, Dedicated Preview and native-preview surfaces), `npm run
test:browser:spacing` (37 cases on each surface), `npm run test:extension`
(isolated installed VS Code, exit 0), `npm run package` (96-file 0.0.36 VSIX,
4.76 MB, bundled formatter verification), and `git diff --check` passed. Real
OS Japanese IME candidate UI, cross-region selection/copy/cut, zoom, and
visible native Undo/Redo remain manual checks.

Final 0.0.37 verification adds the Alert body/header click matrix and visual
outline assertions to the existing suite. The targeted Alert webview tests and
the full browser Alert flow cover single-click body editing, single-click
header inertness, body/header double-click dialog reuse, latest textarea input
flushing, Cancel/Update focus restoration, and absence of the picker controls.

Final 0.0.38 verification adds physical versus synthetic header activation,
Enter/Space keyboard activation, and duplicate-dialog suppression assertions.

Final 0.0.39 verification adds rendered Math/Mermaid double-click and
Enter/Space dialog activation, source-label absence, interactive-child guards,
and Details/Code padding, header, line-number, nested-selection, deletion, and
host-Undo checks. The unit suite has 591 tests across 33 files. `npm run
compile`, `npm test`, `npm run lint` (zero errors, 48 existing warnings),
`npm run format:check`, `npm run test:browser:blocks` (17 interaction groups
plus the five required fixtures on Rich, Dedicated Preview and native-preview
surfaces), `npm run test:browser:spacing` (37 cases on each surface),
`npm run test:extension` (isolated installed VS Code, exit 0), `npm run
package` (96-file 0.0.39 VSIX, 4.76 MB, bundled formatter verification), and
`git diff --check` passed. Real OS Japanese IME candidate UI and cross-region
selection/copy/cut remain manual checks.

## Details scanner block contexts (0.0.35)

Details discovery uses the configured profile's markdown-it block parser before
examining inline syntax. Each inline token supplies a bounded source range:
unmatched backticks cannot reach a later heading, list, quote, fence or HTML
block. The scanner no longer approximates paragraph boundaries with blank lines.
The rule that exposes Details wrappers and their summaries runs only during this
analysis pass; normal Markdown parsing retains its existing rules. Real nested
Details remain transparent, including when wrappers have no intervening blank
lines. Original offsets are mapped across LF, CRLF and CR without rewriting source.

This follows [CommonMark block-before-inline precedence](https://spec.commonmark.org/0.31.2/#precedence)
and the [seven HTML block types](https://spec.commonmark.org/0.31.2/#html-blocks).
Types 1 (script/pre/style/textarea), 3 (processing instructions), 4 (declarations),
5 (CDATA), and ordinary type 6/7 HTML blocks are opaque to Details discovery.
Type 2 comments are consumed atomically; the existing supported case of real
Details markup after a comment terminator on the same line remains supported.
Only Details wrappers and summaries within an open Details are exposed instead
of treating the complete wrapper as a type 6 HTML block. Type 6/7 content stays
opaque until the blank-line boundary supplied by markdown-it; an outer closer
inside that region cannot close a structured Details and remains preserved raw.
Raw HTML is never rebuilt as an HTML tree for serialization.

Tests compare the installed markdown-it 14.3.1 token maps, including ordered
lists starting at one versus two, setext headings, and type 7 HTML that cannot
interrupt a paragraph. Existing escape parity, remaining delimiter runs, comments,
code spans, fenced code and all source-preservation regressions remain intact.
The core reuses its profile-configured parser and passes detected tag ranges
directly to the Details splitter. A bounded source/profile cache shares these
parts with rendering, serialization and header editing, including profile math
blocks. Immutable node attributes also retain parts through a WeakMap, so a
document exceeding the bounded cache does not rescan each Details during redraw.
Wrapper depth is local to markdown-it's recursive quote/list tokenization.
A source boundary before an edited Details or after unchanged raw HTML
is retained rather than supplemented with a blank line; existing CR and mixed
blank separators are recognized independently of generated line endings.

The real-browser regression opens an unmatched-backtick paragraph followed by a
Details containing a script string with `</details>`. It opens/closes the Details
without an edit message, single-clicks and types into the summary, and types
directly into the body. Each save is compared with exact expected Markdown,
including `data-test="keep"`, the complete inert script, and unchanged separators.
The script is not executed. The screenshot is
`output/playwright/block-editing/details-unmatched-backtick-raw-script.png`.

An instrumented local check found zero additional scanner calls on two renders
of documents containing 100/300 sibling Details or 60/100/140 nested Details.
The 100/140-level renders took about 28/35 ms, comparable with 27/34 ms before
this change. The five required fixtures took about 1.1–6.2 ms for an uncached
parse plus unchanged serialization; these are local observations, not timing
thresholds in the regression suite.

Final 0.0.35 verification includes latest main `a8afcdd` and its save/recovery
changes. Alert composition/rebase integration retains accepted input and is
covered by three additional synchronization tests. The Details change adds 48
core cases (all previous 44 remain unchanged), nine profile-aware NodeView
cases, and one real-browser workflow. An 80-Details fixture checks exact edits
after visiting another large document, without relying on implementation details
or timing assertions. `npm run compile`, `npm test` (535 tests in 33 files),
`npm run lint` (zero errors, 49 existing warnings), `npm run format:check`,
`npm run test:browser:blocks` (15 groups plus five required fixtures on three
surfaces), `npm run test:browser:spacing` (37 cases on each of three surfaces),
and `npm run test:extension` (installed VS Code, exit 0) passed.
`npm run package` produced `markdown-mint-0.0.35.vsix` (96 files, 4.76 MB) and
passed bundled formatter verification. `git diff --check` passed.

Real OS Japanese IME candidate UI, cross-region selection/copy/cut, zoom and
visible native Undo/Redo remain manual checks. Synthetic composition and browser
keyboard checks do not establish those results. PR #23 remains a draft.

## Details scanner escaped syntax (0.0.34)

The scanner checks consecutive backslashes immediately before a candidate
backtick or `<`: odd counts escape that character, while even counts leave it
available as syntax. Only the escaped character is consumed, so the remaining
backticks in a run can still start a shorter code span. Escaped comment openers
and Details tags remain ordinary Markdown text; an escaped closing tag in a
Details body cannot close its outer block.

This follows [CommonMark 0.31.2 backslash escapes](https://spec.commonmark.org/0.31.2/#backslash-escapes)
and was checked against the installed markdown-it 14.3.1 CommonMark parser.
Backslashes inside already-open code or HTML comments remain literal, so they
do not prevent a real closing delimiter. Code-span matching also stops at blank
lines, respecting [block-before-inline precedence](https://spec.commonmark.org/0.31.2/#precedence):
the supplied even-backslash example contains separate paragraphs, not one code
span spanning the intervening Details. CRLF remains a single line ending.

The implementation adds one small parity helper and bounds the existing code
delimiter search. It retains sequential consumption of fences, code spans, and
real comments, with no new Markdown parser or whole-document exclusion pass.
Original source bytes, tags, attributes, and line endings remain preserved.

There are 29 additional core cases covering odd/even backslashes, escaped
comment/tag openers, escaped outer closers, remaining delimiter runs, literal
backslashes inside code/comments, and single versus blank LF/CRLF/CR boundaries.
Existing nested Details, quoted attributes, malformed fallback, long code spans,
fences, comments, and round-trip tests remain intact. The browser regression
edits a Details summary by single click and types directly into its body between
escaped backtick paragraphs, checking exact saved Markdown and quoted attributes.

The 2026-09-12 verification on main `5372934` plus this change passed
`npm run compile`, `npm test` (463 tests in 33 files), `npm run lint` (zero errors,
33 existing warnings), `npm run format:check`, `npm run test:browser:blocks`
(14 groups, including all five required documents on three surfaces),
`npm run test:browser:spacing` (37 cases per surface), and
`npm run test:extension` (installed VS Code, exit 0). The browser run saved
93 screenshots, including `details-escaped-backticks.png`. The previous Alert
conflict, expanded-code caret, code/comment exclusion, and heading/TOC tests also
passed. The version is 0.0.34; OS IME, cross-region clipboard, zoom, and visible
native Undo/Redo checks remain the manual boundaries documented below.
`npm run package` produced `markdown-mint-0.0.34.vsix` (96 files, 4.75 MB) and
passed standalone bundled-formatter verification. `git diff --check` passed.

## Direct block editing and navigation (0.0.32–0.0.33)

Code keeps its editable ProseMirror contentDOM, language search/custom names,
metadata-removal confirmation, copy, line numbers, highlight, wrap, and expand
controls. Clicking the language label once opens the chooser; chooser arrows
stay in the candidate list. The chooser initially focuses its search input
without activating a candidate, keeps only the configured language selected,
and switches between keyboard active indication and pointer hover feedback
while preserving the existing DOM focus behavior. An empty Enter does not
remove a language; removal remains an explicit selection of **Language not
specified**. A language-only change preserves the original fence, line
endings, body whitespace, and metadata.

Alert keeps its native textarea and source-preserving marker/body writer. Its
outer ProseMirror NodeSelection identifies the owning Alert while the native
textarea owns the character selection. Body input continues through the same
host synchronization, recovery, clipboard, and Undo/Redo path. Moving focus
alone creates no edit. The textarea measures its height after attachment and
when its width changes so wrapped body text remains visible.

Details uses a structured `details` node with the same ProseMirror body surface
as ordinary paragraphs, lists, nested Details, and code. The arrow button alone
toggles visibility; a single click on the summary opens a one-line input,
including while collapsed. Enter commits, Escape cancels only this draft, and
blur/Tab commit without reclaiming the explicitly chosen focus. Empty summaries
are preserved. Existing summary HTML/Markdown is edited as source so decoration
and unknown attributes are retained. The original opening/summary/closing tags
and a nested source snapshot preserve untouched body bytes and nested blocks.
Malformed or unsupported summary structures remain raw, source-preserving
rendered blocks; they do not gain a misleading flattened body editor.

Details expansion is local display state, independent of the Markdown `open`
attribute. Header/body updates and unrelated rerenders keep that state. Closing
an active body moves its selection to the owning block and focus to the visible
arrow. Header sessions validate the live target, profile, source, and editability;
removed/conflicting targets retain the heading draft in a copyable dialog.

Math and Mermaid keep their renderers and existing diagram controls. Their
small header labels open the existing source dialog with **Update**, which
updates that block rather than inserting another. Cancelling and unchanged
submissions emit no edit. Fence metadata and unchanged source delimiters are
preserved; conflicting external updates leave the source draft visible.

`bodyNavigation.ts` transfers a plain collapsed caret in all four directions
among ordinary text, code, Alert, and open Details bodies. Closed Details and
rendered atoms are actual selection stops without opening or editing.
`EditorView.endOfTextblock` keeps interior vertical movement native; when an
arrow reaches a displayed textblock edge, the shared `Selection.findFrom`
exploration crosses directly to the next or previous actual target. Horizontal
and vertical code, Alert, and table edges use their first/last editable
position, and table edge traversal is position-based at any container depth.
`BlockBoundarySelection` remains unchanged for pointer and dedicated insertion
UX (`+`, slash, Enter, and composition), but it is never created or retained
as an ArrowLeft/Right/Up/Down stop. An atomic block itself remains one stop,
empty paragraphs remain individual stops, and flow document edges are handled
without moving or scrolling. When the first or last document child is
structural, its corresponding document edge exposes a `BlockBoundarySelection`
at position `0` or `doc.content.size`; arrows outward from that edge remain a
handled no-op. While a boundary selection is active in the focused editor, its
decoration reserves one visual line as a temporary insertion slot. Leaving it
without input collapses that line immediately with no document edit; the slot
is not a paragraph, transient paragraph, or Markdown blank line. Typing, Enter,
or slash then turns the insertion position into meaningful editing, with slash
reusing the existing Insert block popup. The vertical goal X is retained across
short intermediate targets. A temporary styled textarea layout mirror handles
Alert wrapping, font metrics, width, line height, and scrolling. Modified
arrows, selection ranges, IME candidate keys, and expanded-code controls keep
their own handlers. Navigation itself dispatches only selection transactions.

Validation is recorded separately for real Chromium keyboard/mouse/layout
checks and VS Code native APIs. `npm run test:browser:blocks` covers header
clicks, cancel/unchanged edits, selection retention, exact source updates,
bidirectional boundaries, wrapped Alert rows, focus, nested/closed Details,
and rendered-block passage. It also loads `tests/md/common-test.md`,
`tests/md/github-test.md`, `tests/md/github-test-class-B.md`,
`tests/md/gitlab-test.md`, and `tests/md/gitlab-test-class-B.md` in rich,
dedicated preview, and the native CSS
fixture, saving screenshots in `output/playwright/block-editing/`.

The final 0.0.32 verification on 2026-09-12 passed `npm run compile`,
`npm test` (383 tests in 29 files), `npm run lint` (zero errors; 33 existing
`no-explicit-any` warnings), `npm run format:check`, `npm run test:extension`
(installed VS Code, exit 0), and `npm run package` (bundled formatter verified).
The browser block suite passed 11 interaction groups including 15 fixture/surface
checks; the spacing suite passed 37 cases on each of three surfaces. The run
saved 89 block screenshots, including focused views of the affected blocks in
all five required documents. The artifact is `markdown-mint-0.0.32.vsix`.

The 0.0.33 conflict transition immediately makes Alert textareas read-only
without blurring their selection. Text already accepted by the native input,
including a delayed composition commit, is flushed into the local Markdown and
recovery draft while host synchronization stays paused. A rejected older edit
cannot overwrite that newer recovery draft. Expanded code retains vertical
movement within displayed rows and traps only an attempted exit at the edges.
Details scanning consumes code and real HTML comments in source order, so a
literal `<!--` inside code cannot hide its closing tag. Heading IDs use document
root and position, preserving the body parse cache while keeping repeated and
nested Details headings, rendered HTML, rich attributes, and TOC links unique.
TOCs also refresh when an edit changes the document's headings.

Regression coverage includes a focused Alert receiving `edit-rejected` and
subsequent real keyboard input, Chromium protocol composition around rejection,
native caret positions across the middle and edges of expanded code, literal
comment markers mixed with real comments in inline/fenced code, and identical
Details bodies with nested headings and live TOC updates. Chromium protocol
composition checks supplement synthetic unit events; they do not verify an
operating-system IME candidate window.

The final 0.0.33 verification on 2026-09-12 passed `npm run compile`, `npm test`
(429 tests in 33 files), `npm run lint` (zero errors; 33 existing warnings),
`npm run format:check`, `npm run test:extension` (installed VS Code, exit 0),
and `npm run package` (bundled formatter verified). The browser block suite
passed 13 groups, including the five required documents on three surfaces,
and saved 92 screenshots. The spacing suite passed 37 cases per surface.
The artifact is `markdown-mint-0.0.33.vsix`. This final verification includes
main commit `81f03c1`, retaining its color-literal decorations and initial-load
starter fix alongside the heading/TOC and Alert changes.

The initial native run exposed an unrelated test-fixture race: an unsaved
plaintext CodeLens fixture appeared as a new tab during a later profile check.
Using a saved `.txt` fixture in the isolated workspace removes that asynchronous
tab while retaining strict tab-count, index, active-source, and plaintext
CodeLens assertions. Fresh native runs passed after that harness correction.

Manual checks still required: actual Japanese OS IME candidate windows and
compositionend key ordering in VS Code; browser zoom/font scaling across
mixed scripts; native cross-region drag/copy/cut between an Alert textarea and
the outer ProseMirror document; and repeated Undo/Redo of header/body changes
through the visible Extension Host UI. Synthetic composition events and the
native API acceptance suite do not establish those manual observations.

- Toolbar buttons and selects use the editor or widget foreground paired with
  their surface background. Primary and secondary dialog actions use their
  corresponding VS Code button colors, and disabled, focus, hover, and
  high-contrast states remain visible across light, dark, and high-contrast
  themes, following the [VS Code theme color reference](https://code.visualstudio.com/api/references/theme-color).
- Selecting **Table** opens a size modal first. The modal provides a keyboard
  reachable grid, a live row-by-column size label, help text, and explicit
  cancel/insert actions. It does not insert a fixed table before the user
  chooses a size. The design was informed by [Confluence table controls](https://support.atlassian.com/confluence-cloud/docs/simplify-data-with-tables/),
  which document direct 3×3 insertion plus size and row/column controls; this
  extension requires the size choice before insertion.
- When the caret or cell selection is inside a table, a nearby contextual
  toolbar stays above the active table and exposes row, column, alignment, and
  table deletion actions. It remains usable at narrow widths.
- **Arrow Down** or **Arrow Right** at the end of the last table cell is handled
  without creating a boundary or trailing paragraph. **Escape** retains its
  separate writable-paragraph behavior, and that paragraph remains transient
  while empty, so cancelling or leaving it does not add blank lines to the
  Markdown source.
- Clicking below the final document block positions the caret at the clicked
  height with temporary blank paragraphs. They are removed when unused, while
  the first typed character commits them and authored blank lines remain intact.
- The **Emoji** toolbar button opens an accessible searchable picker, restores
  the saved selection for insertion, and safely cancels when the document
  changes. Image and table buttons use distinct SVG icons.
- An empty document starts with a visible `Title` placeholder on its initial
  H1. The placeholder is a decoration and does not add Markdown text or
  change document geometry until the user types.

Focused checks for this pass covered theme foreground/background pairs and
focus states, modal-first table insertion with several grid sizes and cancel,
contextual actions on a selected table, narrow-width positioning, and the
empty-document H1 placeholder.

The following five-palette measurements are retained from the previous
toolbar/table UI pass and are separate from the writing-flow CSS parity check
below.

The browser harness passed the five-palette theme check using the
actual Light Modern and Dark Modern variables, light and dark high-contrast
palettes/classes, and a synthetic theme with opposite editor/widget/dropdown
foreground and background pairs. The minimum contrast ratio for enabled
visible text controls was 6.31:1 in Light Modern, 4.53:1 in Dark Modern,
15.7:1 in high-contrast dark, 8.1:1 in high-contrast light, and 8.1:1 in the
synthetic theme. Screenshots at 500×850 and 320×640 were inspected; the
contextual table toolbar wrapped within the viewport, and the long-table
header remained above the stage. The same pass verified modal-first insertion,
20×50 numeric size selection, arrow/Enter grid selection without insertion, cancel
and reopen, table row/column actions with Undo, and the empty-document H1 to
body flow. Explicit Text selection in the rich editor and blank-preview behavior also
passed. The 0.0.3 VS Code 1.137.0 native integration run using the installed
`Contents/MacOS/Code` executable passed. Native VS Code visual geometry was
not claimed here; those visual parity measurements use the browser harness,
the installed VS Code `markdown.css`, and the shared stylesheet.

## Writing UX and shared typography update

This section records the writing-flow design and validation status for the
0.0.3 UI pass. The writing controls and browser interaction checks were
complete in that build. Native integration was exercised separately; native
VS Code visual geometry and the real operating-system IME candidate UI remain
outside the automated evidence.

- The 0.0.3 validation build kept the upper toolbar compact with **Insert**
  and **Formatting** groups. In the 0.0.5 surface, heading, B/I/S, inline code,
  link, image, list, and table controls stay directly visible; an empty-line `+`
  still opens the **Insert** menu.
- An empty document starts from a virtual H1 `Title`; the blank starter stays
  out of emitted Markdown until it is given content. Pressing Enter moves into
  a normal paragraph. An empty paragraph shows a `+` button that opens the
  **Insert** menu.
- At paragraph starts, typing `#` through `######`, `>`, `-`/`+`/`*`, or a
  positive `N.` followed by a space applies the matching heading, quote, or
  list block. A non-empty text selection shows the formatting popover
  automatically; `Tab` moves keyboard focus into it.
- Theme colors and VS Code Markdown preview font family, size, and line height
  remain the source for the writing surface.

The writing references are [Notion's writing and editing basics](https://www.notion.com/help/writing-and-editing-basics)
and [note's editor guide](https://www.help-note.com/hc/ja/articles/360012426133).
They inform the compact writing flow and paragraph shortcuts; this project
keeps Markdown as the document model.

The current CSS parity check passed for two fixtures × three conditions across
the rich editor, dedicated preview, and native preview: widths 1100 and 500,
Arial 14 and Georgia 20 typography cases, and representative H1–H6,
blockquote, list, task, table, and code content had matching block and cell
metrics in all six comparisons. The browser interaction pass also covered the
compact toolbar at 500px (one row) and 320px (two rows), selection Bold with a
single edit, entering the selection formatting popover with Tab and committing
it from the keyboard, paragraph-start heading/list markers
including NBSP-delivered terminators, empty-line Insert followed by modal
cancel with zero edits, keyboard table insertion with a 2×3 result, a row
addition followed by Undo back to three rows, and a one-edit link action on
selected words. The 0.0.3 validation passed the full unit suite of 103 tests;
compile, lint, and format checks passed, and the isolated VS Code 1.137.0
native integration run using the installed `Contents/MacOS/Code` executable
passed. That native integration result covers host behavior and APIs; visual
geometry remains represented by the browser parity measurements above.

The final writing UI contrast pass covered Light Modern, Dark Modern, light and
dark high-contrast palettes, and an opposite foreground/background theme. The
minimum enabled text-control contrast was 6.31:1, 4.53:1, 4.53:1, 6.31:1,
and 6.31:1 respectively. In a 3,946px document, the selection popover stayed
within a 320px viewport. The 0.0.3 UI artifact contained 10 intended files,
and its isolated bundled-formatter verification passed.

## 0.0.4 rename verification

The 0.0.4 rename verification passed the 103 unit tests, TypeScript compile,
lint, and format checks; the browser parity harness passed all six comparisons;
and the 0.0.4 VSIX contained 10 intended files with the bundled formatter
verified in isolation. The package metadata and activation use the new
Markdown Mint identity, and the old brand identifiers scan to zero. The native
runner activated the extension, verified command registration, and opened the
custom tab, but the full suite did not complete because the Mac was locked:
the Extension Development Host could not obtain OS/webview focus and VS Code's
built-in Undo timed out. The native result for 0.0.4 is therefore incomplete;
the native passes recorded above belong to 0.0.3.

## 0.0.5 current writing flow

The 0.0.5 writing surface uses **Mint** and **Source** buttons. **Mint**
opens the structured rich editor; **Source** returns to VS Code's standard raw
Markdown text editor, where the Mint toolbar is not shown. A profile dropdown
offers **GitHub** (the default) and **GitLab**. The Mint toolbar keeps heading,
**B**, **I**, **S**, inline code, link, image, list, and table controls directly
visible alongside the other editing actions. It does not include a **Preview**
button; the dedicated preview remains available through the command palette's
**Markdown Mint: Open Dedicated Preview** command. The blank document starter,
paragraph-start Markdown shortcuts, empty-line `+` **Insert** menu, selection
formatting popover, and profile-aware rendering remain part of this flow.

The confirmed 0.0.5 validation includes the following evidence:

- The native VS Code 1.137.0 integration suite exited 0. It covered the
  same-group **Source → TabInputText** transition, save and format, native
  Undo/Redo, and the native preview adapter.
- In the real browser checks, pressing Enter and receiving an exact snapshot,
  followed by a `trimFinalNewlines`-style version advance, preserved the exact
  ProseMirror document and caret (position 17). Japanese text could then be
  entered normally.
- At viewport widths 1100, 500, and 320, all 20 top-toolbar controls remained
  visible without horizontal overflow. The measured toolbar heights were
  42px, 75.6px, and 107.4px.
- Five theme palettes kept closed-control contrast at or above 8.1:1 and the
  table modal at or above 4.53:1.
- Browser profile acknowledgements succeeded in the sequence GitHub (default)
  → GitLab → GitHub. **Source** sent its host request while the inline raw
  editor stayed hidden; the native transition was verified separately.
  Bold on selected Japanese text produced one edit. A 2-column × 3-row table
  inserted in one edit, row addition reached four rows, Undo returned to three,
  and Redo returned to four.
- The full unit suite passed 118 tests across 12 files, including six
  autosave/snapshot regression cases and an IME composition scenario.
- TypeScript compilation passed. Packaging via the `npm run package` script
  produced the Markdown Mint 0.0.5 VSIX with 11 files and a 1.98 MB size;
  bundled-formatter verification also passed.

The remaining manual boundary is the real operating-system IME candidate UI,
which has not been exercised in a live IME session. The automated composition
regression is covered by the suite above.

## 0.0.7 current editing and local previews

The current editing surface keeps the contextual table toolbar above the active
table, including at narrow widths. Arrow Down at the end of the final cell and
Escape create a writable paragraph after the table. Clicking below the final
authored block positions the caret at that height with temporary paragraphs;
unused paragraphs are discarded, while the first typed character commits them
and preserves authored blank lines. The Emoji button opens a searchable common
emoji picker and restores the saved selection for insertion. Image and table
actions use distinct SVG icons.

Raw HTML, front matter, custom extensions, and other unsupported syntax remain
rendered preserved atoms in Mint. The **Source** action exposes their exact
Markdown for editing. GeoJSON, TopoJSON, and ASCII STL fences receive bounded
local SVG previews with escaped labels and no network or map-tile requests;
invalid or oversized input stays available as escaped source.

## 0.0.6 table picker and local table toolbar

The 0.0.6 table flow refines insertion and in-table editing. Clicking a cell in
the picker selects and previews the row-by-column size without inserting;
double-clicking inserts that size immediately. Numeric row and column fields
below the grid provide direct sizing. When the caret is inside a table, row,
column, and alignment actions are grouped in the local table toolbar.

The **Mint** and **Source** buttons retain their existing behavior, and the
dedicated preview remains available through the command palette's **Markdown
Mint: Open Dedicated Preview** command.

Initial 0.0.6 UI and unit validation is complete for the following checks:

- Hovering 3×3, 8×6, 1×1, and 4×5 picker sizes kept the grid's vertical origin
  unchanged at all tested widths; the previous 320px drift of −10.398px is
  eliminated. Numeric row and column fields stayed below the grid with no
  overflow. The dialog measured 435.35px high at 1100px and 500px widths, and
  472.79px at 320px.
- Keyboard picker navigation with ArrowRight, ArrowDown, and Space selected
  4×4; Tab moved focus to the Columns field. Eight same-cell pointer moves with
  a gap left the grid attributes unchanged and retained the 4×5 preview.
- A real grid click selected a size without editing. Double-clicking inserted a
  4-column × 5-row table in one edit, closed the dialog, and left the caret in
  the header. Adding a row to six, Undo to five, and Redo to six all passed.
- The local table toolbar kept all 10 controls visible without viewport
  overflow or selected-cell obscuration; at 320×650 it moved above the cell
  when needed.
- Five tested palettes kept enabled toolbar-control contrast at or above
  7.06:1 and table-modal contrast at or above 4.53:1; every measured surface
  was at least 4.5:1.
- The full unit suite passed 124 tests across 12 files, including 15 table UX
  cases. TypeScript compilation and the format check passed, and lint reported
  zero errors with the existing 16 `any` warnings.
- No host behavior changed in 0.0.6. The native integration run was not
  repeated; the 0.0.5 native result remains historical evidence.
- Final packaging passed: the 0.0.6 VSIX contains 12 files and is 1.99 MB;
  bundled-formatter verification passed. Zip inspection confirmed icon
  registration and PNG-byte equality, with `md/**` and `sample.md` absent.

The 0.0.5 and earlier evidence above remains historical.

## 0.0.9 long-table scroll verification

- The browser check kept an 80-row table freely scrollable at 1100px and
  500px: wheel scrolling reached the table's end and returned to the table,
  while the selection and Markdown source stayed unchanged. Resizing to 320px
  preserved `scrollTop` at 900. A 60-row table also accepted the row-below
  action from its last cell (row 61 to row 62), and typing at the end followed
  by Arrow Down entered writable body text after the table. The full validation
  passed 177 tests, TypeScript compilation, lint, format checks, and packaging.

## 0.0.10 toolbar, profile, and list verification

- The Mint button was removed; **Source** is the final toolbar action and stays
  at the right edge at 1200, 500, and 320 pixel widths without overflow.
- **CommonMark** is selectable alongside GitHub and GitLab. Profile changes
  retain synchronization and IME protections, and the native round trip keeps
  the Markdown source unchanged.
- Toolbar and menu controls use one accessible tooltip for hover, focus,
  SVG-child hover, and disabled actions. Escape, leave, blur, click, and scroll
  close the tooltip without leaving native duplicate titles.
- Bullet, ordered, and task-list commands toggle the active list on a second
  activation, support partial and nested selections plus `Cmd+A`, and expose
  state through `aria-pressed`.
- The main browser acceptance covered the three list toggles, Source at 1200,
  500, and 320 pixels, CommonMark switching, 20 tooltip targets in light and
  dark themes, and free scrolling through an 80-row table while preserving
  selection and Markdown.
- The native `npm run test:extension` check passed the CommonMark round trip and
  same-tab Source transition. The full unit suite passed 198/198 tests;
  TypeScript compilation and formatting passed. Lint reported zero errors with
  the existing 16 `any` warnings.

## 0.0.11 inline table toolbar and numbering

- Table row, column, alignment, numbering, and delete actions mount inside the
  main top toolbar. The contextual groups appear only for a cursor or
  `CellSelection` inside a table and stay out of the scrolling document stage.
- The compact table groups wrap within the toolbar at narrow widths without
  reserving document padding or changing the scroll position. Selection and
  action bookmarks remain available when the toolbar receives focus.
- The Numbering toggle adds a `#` header cell and sequential `1` through `n`
  body cells, preserves the selected table cells, and removes only that column
  when activated again. Its `aria-pressed` state and shared tooltip reflect the
  current table.
- Undo and redo remain keyboard/native history commands; their toolbar buttons
  are removed. CommonMark/read-only/IME gating continues to control contextual
  actions.

- Final verification passed with 213/213 tests, TypeScript compile, lint with zero errors (the existing 16 any warnings remain), formatting, and native npm run test:extension.
- Browser verification covered the conditional toolbar at 320/500/1200px, light/dark tooltips, stable 80-row scrolling with selection and source preservation, numbering and CellSelection behavior, reload, adjacent-table deletion, and all five Markdown fixtures rendering without source changes.

## 0.0.12 GitHub and GitLab feature toolbar

- Rich GitHub and GitLab modes expose a profile feature row with Alert, Details,
  Math, and Mermaid controls. GitLab additionally exposes TOC, description
  list, added diff, and removed diff controls.
- The row is hidden in CommonMark and dedicated preview, and moves below the
  contextual table row when a table is selected. Controls remain responsive at
  narrow widths and retain shared tooltips and accessible labels.
- TOC inserts immediately. Other features use guarded dialogs with selection
  defaults, cancel and Escape focus restoration, IME/read-only/conflict guards,
  and stale document/profile checks before insertion.

## 0.0.23 code-block UI and interaction verification

- Code blocks now share one card/header model across the rich editor, native
  preview, and dedicated preview. The shared metadata keeps the original
  info-string language and suffix while separating display labels, aliases,
  highlight state, and custom-language fallback behavior.
- The full unit suite passed 266 tests across 23 files. TypeScript compilation
  and the format check passed. Lint reported zero errors with 30 existing
  `any` warnings in the test suite.
- The local 0.0.23 VSIX was installed in real VS Code and
  `md/common-test.md` was opened in Markdown Mint without changing the source.
  Normal cards, the searchable language picker, an `acme-dsl` custom-language
  fallback, the three-dot menu, and Webview-internal expansion were exercised;
  screenshots were captured for the normal card, picker, custom-language
  fallback, menu, and expanded view.
- `npm run test:extension` was attempted after the build but terminated with
  `SIGABRT` before completing the native assertions, so no native automated
  pass is claimed for this version.
- The five required fixtures (`common-test.md`, `github-test.md`,
  `github-test-class-B.md`, `gitlab-test.md`, and `gitlab-test-class-B.md`)
  were opened in real VS Code through Markdown Mint without editing their
  source. Code-block controls were confirmed in the common, GitHub, and
  GitLab class-B fixtures; the common fixture was used for the interaction
  screenshots above. Real OS IME candidate UI and pixel measurements at
  100%, 150%, and 200% zoom remain manual checks.

## 0.0.25 code-block follow-up verification

- Explicit language identities remain distinct from shared highlight.js
  grammars: TSX/TypeScript, HTML/XML, TOML/INI, and JSX/JavaScript can be
  selected independently while same-language aliases preserve their spelling
  and info-string suffixes.
- Removing a language from an info string with additional metadata opens a
  cancellable warning. Cancel leaves the document untouched; confirmation
  removes the complete info string in one edit. Suffix-free removal remains
  immediate.
- Browser-harness verification covered the rich editor and dedicated preview.
  Computed metrics matched for line numbers, `pre`, and `code`: `12.88px`
  font size and `19.32px` line height. The searchable picker selected TSX and
  updated the rendered card without collapsing the language identity.
- Unit validation passed 291 tests across 23 files, TypeScript compilation,
  lint with zero errors (33 existing `any` warnings), formatting, and package
  verification. The native Extension Host check was attempted but terminated
  before assertions with `SIGABRT` under Node `v24.5.0` and VS Code `1.137.0`;
  A retry under Node `v18.0.0` produced the same result, so the failure is
  attributed to the VS Code host environment rather than the project test
  assertions; see the release/PR report for the exact runner location.

## 0.0.29 Mermaid flowchart label alignment verification

- Mermaid 11.17.2 flowcharts emit node-label `<text>` at `x=0` and rely on
  Mermaid's generated stylesheet for `text-anchor: middle`. The browser
  harness reproduced the strict-CSP failure: computed `text-anchor` was
  `start`, and the six reproduction nodes had viewport-coordinate center
  deltas from 9.27px to 34.64px.
- `media/document.css` restores `text-anchor: middle` only for
  `svg[aria-roledescription="flowchart-v2"] .node .label text:not([text-anchor])`. The real
  Mermaid browser check measured all six nodes at 0.00–0.30px center delta in
  the Rich Editor, Dedicated Preview, and native Markdown Preview. Yes/No
  edge labels and sequence messages remained `middle`.
- The browser fixture kept the production CSP and reported only the known
  Mermaid inline `style-src-elem` violations; no unexpected CSP violation,
  external URL, sanitizer regression, or Markdown source change was observed.
  The before/after screenshots are captured under
  `output/playwright/mermaid-labels/` during local verification.

## 0.0.31 block spacing verification

- Block rhythm is now measured on the actual display surfaces rather than on
  Markdown source combinations alone. Rich NodeView wrappers own their outer
  margins, generated display elements have their inner margins cleared, and
  ordinary native preview blocks retain the shared `1em` rhythm.
- Alert-to-code, paragraph, and table transitions now retain the intended
  gap; the rich Alert-to-code case changed from `0px` to `14px`. Consecutive
  Alerts preserve their existing compact `10.5px` rhythm, while a preserved
  empty comment between Alerts uses the ordinary `14px` gap.
- GitLab TOC and description-list blocks receive ordinary flow margins. The
  TOC no longer inherits the approximately `2.52px` native list offset as its
  outer document spacing.
- Document-edge resets target the rich wrapper or the adjacent visible block,
  including when a hidden empty rendered NodeView represents an edge comment.
  Details, Alert, blockquote, and list terminal-child margins are removed only
  at their container edge, preserving Details padding, the summary/body gap,
  and interior list density.
- `npm run test:browser:spacing` covers the Rich Editor, Dedicated Preview,
  and native-preview fixture with real browser geometry. It includes 37
  representative spacing cases per surface plus code controls, Mermaid and
  math fallback, preserved inline content, typography, themes, and narrow
  viewport checks. The native fixture uses the installed VS Code Markdown
  stylesheet and does not claim a real Extension Host/IME pass.
- The browser harness intentionally preserves source comments and empty
  rendered atoms without inserting empty paragraphs, `<br>`, or zero-width
  placeholders. Manual OS IME candidate-window and zoom checks remain real
  VS Code checks.

## 0.0.32 table toolbar lifecycle

- The Rich GitHub/GitLab table toolbar is hidden when an editor opens, even if
  the document already contains tables. The first user table focus from a
  mouse click, keyboard movement, or `CellSelection` reveals the existing
  toolbar element and plays one short reveal animation.
- After reveal, moving outside a table keeps the toolbar mounted and visible;
  all table-specific controls become disabled until the current selection is
  inside a table again. A different table updates the same toolbar's target,
  and deleting the final table leaves the revealed toolbar disabled.
- Preview, CommonMark, read-only, conflict, and other existing availability
  gates continue to hide or disable the table controls. The revealed flag is
  held only by the current editor instance and is not serialized or persisted.

## 0.0.32 Rich Editor color-literal authoring aid

- In the Mint Rich Editor, a standalone six-digit RGB literal matching
  `#[0-9A-Fa-f]{6}` is displayed with that exact value as its text color. The
  original spelling and case remain unchanged in the ProseMirror document and
  serialized Markdown.
- The authoring aid is a display-only `Decoration.inline` in the existing
  rendering plugin. It adds no schema mark or AST data, rebuilds with the
  existing document-change lifecycle, and maps its ranges without rescanning
  on selection-only transactions.
- ASCII letters, digits, and underscore are token characters, so embedded
  substrings such as `abc#ff0000` and `#ff0000abc` are not decorated. Japanese
  and other non-ASCII prose can directly surround a literal.
- Paragraphs, headings, blockquotes, lists, table cells, strong, emphasis, and
  strike text are supported consistently in CommonMark, GitHub, and GitLab
  profiles. Inline code, fenced code blocks, link text, and raw nodes are
  intentionally excluded.
- Dedicated Preview, native Markdown Preview, the Source editor, and Alert
  body textareas are unchanged. No contrast correction, background, badge,
  swatch, border, underline, or font-weight styling is added.
- Automated coverage verifies accepted and rejected literals, supported and
  excluded contexts, live add/remove/color updates, selection-only mapping,
  Undo/Redo, exact source round trips, all three profiles, strict style input,
  and coexistence with heading, footnote, and syntax-highlight decorations.
- Final automated validation passed TypeScript compilation and all 364 unit
  tests across 26 files. Formatting passed; lint reported zero errors and the
  existing 33 test-suite `any` warnings. The native Extension Development Host
  acceptance run exited successfully.
- The real browser regression suite passed 37 Rich Editor/Dedicated Preview
  cases and 37 native-preview fixture cases. All five required Markdown
  fixtures rendered visibly under their matching profile with their source
  unchanged and no unsolicited edit message.
- Light- and dark-theme browser inspection confirmed the exact computed colors
  for red, green, blue, mixed-case, numeric, and bold literals. Inline code,
  link text, and fenced code remained undecorated; the Dedicated Preview had no
  color-literal decoration, source text was byte-for-byte unchanged, and the
  color fixture produced no CSP violation. Screenshots were captured under
  ignored `output/playwright/` test output.
- A focused scan benchmark measured a 0.05 ms median for the 48,767-byte
  long-lines fixture and 5.23 ms for the 434,328-byte, 40,000-cell table
  fixture (20 runs each). Both fixtures remained editable and Undo restored
  their exact source in the real browser harness.
- Packaging produced the verified 0.0.32 VSIX with 96 files (4.73 MB), including
  the bundled formatter and updated Webview implementation.

## 0.0.33 Insert block menu and slash trigger

- The empty-paragraph `+` affordance opens one shared **Insert block** popup.
  Its visible labels are **Bullet list**, **Ordered list**, **Task**, **Quote**,
  **Code**, **Table**, **Image**, and **Horizontal rule**. Image reuses the
  existing image dialog and popup saved-selection path; popup items keep their
  accessible labels without per-item tooltips, while the existing icons,
  profile gating, mouse commands, and table dialog are preserved.
- The popup follows its two-column row-major layout for ArrowLeft/Right
  (`±1`) and ArrowUp/Down (`±2`) with modulo wrapping. Disabled profile items
  are skipped using the same delta; Home and End select the first and last
  enabled items.
- In Rich mode, an empty top-level paragraph accepts `/` through ProseMirror's
  text-input hook without inserting it first. The same popup and saved-selection
  guards are reused. A committed command consumes the transient trigger; Escape,
  Tab, and outside cancellation materialize one literal slash; stale document,
  profile, mode, IME, and destroy paths discard it.

## 0.0.40 historical top-level block boundary caret

- Plain, collapsed ArrowLeft/Right and visual-line ArrowUp/Down navigation
  between direct children of the document uses a virtual
  `BlockBoundarySelection`. The selection maps with document transactions,
  does not serialize, and is rendered by an absolute Decoration widget so
  block layout and source separators do not change while navigating.
- Boundary traversal preserves BodyNavigation's visual-row and desired-X
  state, keeps closed Details closed, treats Math/Mermaid and other rendered
  blocks as existing atomic stops, and leaves table cell arrows, list content,
  modifiers, and composition navigation to their established handlers. Top-
  level table edges use the same boundary before or after the table.
- Printable text, `/`, Enter, composition input, and paste materialize one
  ordinary paragraph at the selected boundary and then continue through the
  existing ProseMirror input path. Backspace/Delete (including modified forms)
  are no-ops at a boundary; materialized edits remain normal host-backed
  Undo/Redo operations.
- Unit and Chromium checks cover bidirectional Code/Alert/Details traversal,
  wrapped Alert rows, desired-X preservation, atomic and closed rendered
  blocks, table edges, modifiers, composition setup, source/host/dirty/history
  invariants, paragraph and slash insertion, and all five display fixtures.

## 0.0.42 toolbar block-context selection boundaries

- Block quote and Code block active state now uses the shared ancestor chain of
  the complete ProseMirror selection. A cursor keeps the existing behavior;
  ranges crossing a normal paragraph or a separate same-type block are
  inactive, while nested content sharing an outer blockquote remains active.
- Regression coverage includes same-block and cross-block blockquote ranges,
  blockquote-to-paragraph ranges, same-block and cross-block code ranges, and
  nested blockquotes with a shared outer ancestor.
- `npm run compile`, `npm test` (609 tests across 34 files), and `npm run lint`
  passed; lint retains the repository's existing 48 `any` warnings. The
  verified package is `markdown-mint-0.0.42.vsix` with 96 files.

## Unreleased Selection Toolbar focus refinement

- Selection Toolbar buttons retain their accessible `aria-label` values while
  omitting per-button `data-tooltip` attributes, so hover and focus do not
  obscure the selected text. Existing `:focus-visible` styling remains the
  focus indication.
- In Rich mode, when a non-empty `TextSelection` has a visible, eligible
  Selection Toolbar, Tab captures the existing selection state and focuses the
  first enabled button. Native button order supplies subsequent Tab and
  Shift+Tab movement; Enter/Space use the existing commands and Escape returns
  focus to the editor without a document edit.
- The Tab interception runs before the existing Table/List keymap path. A
  collapsed list cursor still indents, table selections still move between
  cells, and code-block selections remain outside the Selection Toolbar path.
- Automated writing-UX coverage verifies tooltip removal, accessible labels,
  Tab focus and selection preservation, Bold activation, Escape, CommonMark
  disabled-button skipping, list indentation, table navigation, and the
  removal of the former formatting-toolbar shortcut.

## 0.0.41 toolbar semantic active state

- The main toolbar derives persistent active state from one current
  EditorState/Selection context. Bold, italic, strikethrough, inline code, and
  link use the same `storedMarks`, `$from.marks()`, and `rangeHasMark()` helper
  as the Selection toolbar.
- Bullet, ordered, and task lists retain `activeListKind()` semantics and
  remain mutually exclusive. Blockquote and code block buttons activate only
  when the current cursor or selection remains inside that block.
- The main Table button activates for a text cursor, another table cell, or a
  rectangular `CellSelection` by reusing `tableContext(selection)`. It clears
  immediately after leaving the table. Image and horizontal rule activate only
  for an explicit `NodeSelection` of the corresponding node.
- Stateful controls synchronize both `aria-pressed` and `.is-active`; disabled
  CommonMark controls are forced inactive. Format, Emoji, and other insert-only
  actions do not receive persistent active state.
- Selection changes, document transactions, profile/document updates, and mode
  transitions all refresh the same semantic state. No toolbar layout, CSS
  colors, table contextual UX, or Markdown serialization behavior changes.
- Regression coverage exercises list exclusivity, Table cursor/cell changes and
  `CellSelection`, blockquote/code-block transitions, empty and non-empty mark
  selections, explicit image/rule `NodeSelection`, and CommonMark disabled
  controls. The full unit suite passed 606 tests across 34 files; TypeScript
  compilation and lint passed with the repository's existing 48 `any` warnings.
- The browser fixture check passed 37 Rich/Preview and 37 native cases, and the
  native Extension Development Host acceptance suite exited successfully. The
  verified package is `markdown-mint-0.0.41.vsix` with 96 files. The repository
  format check still reports the pre-existing warning in
  `tests/browser/block-editing.test.mjs`, which is outside this change.

## 0.0.41 historical native Code vertical movement

The editor owns only the transition out of a textblock. For a collapsed,
unmodified ArrowUp or ArrowDown, `EditorView.endOfTextblock()` remains the
boundary decision. When it reports an interior displayed row, the webview
returns `false` without calling `preventDefault()`, allowing the browser and
ProseMirror DOM selection to retain native visual-row, syntax-highlight span,
wrapping, and scroll behavior. At the first or last row, the existing
`BlockBoundarySelection` path runs and reuses the captured desired X column for
the adjacent block. Alert textareas and table keymaps keep their separate
native/navigation handlers.

The browser regression uses the JavaScript `greet` fixture from a 180–190px
viewport, measures each code-block selection offset and caret visibility while
the stage scrolls, walks through a blank line in both directions, verifies the
virtual boundary, and repeats the sequence 20 times at two viewport widths.
A second case enables Code line wrapping and verifies three visual rows remain
native interior movement. The focused run passed in Chromium; native VS Code
zoom, font loading, and operating-system IME candidate UI remain manual checks.

## 0.0.43 Math rendered-atom editing

- The shared `MATH_FENCE_LANGUAGES` set and `isMathFenceLanguage(info)` helper
  keep parser, renderer, and source-editor recognition aligned for `math`,
  `latex`, `tex`, and `asciimath`, including case-insensitive info strings and
  additional metadata. Existing fence marker, length, alias casing, metadata,
  indentation, line endings, closing spacing, and embedded-fence safety remain
  source-preserving.
- Inline `$...$`, display `$$...$$` (including compact, multiline, CRLF, CR,
  and up-to-three-space indented forms), and all four Math fence aliases use the
  existing Edit Math dialog. Inline Math remains an atomic `NodeSelection` with
  `tabIndex=-1`; Enter/Space on a selected atom and programmatic activation are
  available without adding every inline expression to normal Tab order.
- Single clicks only select Math, while double clicks on the Math atom open the
  dialog. Ordinary text double clicks remain native, interactive descendants are
  excluded, surrounding marks and links are retained, escaped dollars remain
  intact, and stale targets keep their draft without applying it to a different
  node. Mermaid, Code, Details, block-boundary navigation, synchronization, and
  recovery paths retain their existing behavior.
- Table-driven unit coverage checks alias/parser/editor alignment, mixed-case
  metadata, fence and display source matrices, inline marks/links/escaped
  dollars, multiple and identical expressions, keyboard activation, and stale
  drafts. Chromium coverage exercises one document containing inline Math,
  display Math, and all four fenced aliases through single click, double click,
  Cancel, Update, body checks, and wrapper checks.

## 0.0.44 linked inline Math mark preservation

- Generic inline serialization groups every contiguous range with the same
  link mark, including a range containing only one raw inline Math atom. Marks
  shared by the link range are serialized around the link when possible, while
  mixed surrounding link/mark shapes continue through the inner serializer.
  Strong, emphasis, strikethrough, their combined forms, link titles, and
  distinct destinations on identical Math sources are preserved by
  parse/serialize/parse checks.
- Math-only edits continue to use `preserveRawInlineSourceSlice()` so the
  original Markdown nesting and line bytes remain intact. A generic edit to
  neighboring paragraph text is tested separately and retains the Math source,
  link, and marks. Linked image and hard-break branches are also covered by a
  focused round-trip audit.
- A Chromium flow double-clicks linked inline Math, updates `$x$` to `$y$`,
  then edits surrounding text through the normal editor input path. The saved
  source and PM node state retain the Math atom, strong mark, and link.

## 0.0.48 Insert popup input modality

- The shared Insert block popup opened by the `+` affordance or `/` command
  keeps its real DOM focus navigation and `:focus-visible` indication while
  tracking `pointer` or `keyboard` modality on the popup itself.
- Arrow keys and Home/End switch the open popup to keyboard modality, so a
  pointer left over another item cannot add a second hover background. A real
  `pointermove` or `pointerdown` inside the popup returns it to pointer
  modality. Opening with a mouse click starts in pointer modality; ArrowDown
  and keyboard Enter/Space activation start in keyboard modality; slash also
  opens in keyboard modality. Closing removes the modality state before the
  next open.
- Writing-UX regression coverage verifies keyboard hover suppression state,
  pointer restoration, keyboard opening, Enter/Space activation, slash
  navigation, popup reopen reset, and the existing two-column navigation
  rules. The native operating-system pointer/IME visual behavior remains a
  manual check.

## 0.20.0 spreadsheet table paste

- `tableClipboard.ts` owns the bounded matrix parser/validator, clipboard
  priority detection, text-only external HTML extraction, internal rich-cell
  fallback, and header-first table-node construction. The TSV parser stops as
  soon as prospective rectangular padding would exceed 10,000 cells. The
  Insert Table dialog keeps its 20-column/50-row UI limits; clipboard matrices
  use the separate 10,000-cell limit and are rejected as a whole when
  oversized.
- In the Rich Editor's normal document flow, multi-cell internal clipboard,
  TSV, and HTML-table payloads insert one table transaction. Paragraph text is
  split around the inserted block, list and blockquote containers remain
  intact, and a `BlockBoundarySelection` is handled at its insertion point.
  TSV display values win over spreadsheet HTML, styles/formulas/metadata are
  not imported, and the first row is normalized to header cells.
- One-cell payloads, ordinary multiline text, CommonMark, Code/raw/source
  surfaces, native textareas/inputs, Alert bodies, and rendered/source editing
  surfaces retain plain-text/native paste behavior. Existing in-table matrix
  paste, expansion, CellSelection replacement, copy, cut, and malformed
  internal-cell fallback remain covered by the webview suite.
- Regression coverage checks Unicode, empty cells, quoted TSV, CRLF and inner
  newlines, literal quotes/pipes/HTML punctuation, HTML `rowspan`/`colspan`,
  lazy TSV-versus-HTML priority, internal rich cells, one-cell rejection,
  boundary insertion, nested containers, malformed/oversized HTML safeguards,
  CommonMark/Code exclusions, final serialized-source rejection, and the
  exact 10,000 / 10,001-cell boundary. Actual Ctrl/Cmd clipboard gestures and
  operating system IME candidate behavior remain manual checks rather than
  claims from synthetic clipboard events.

Historical record: PR #48 (`834f97e`) intentionally prepared `0.20.0` as a
release candidate, including its package metadata, changelog entry, and VSIX.
It did not create a Git tag or GitHub Release, or publish to the Marketplace.
PR #49 (`97548cb`) later returned the package version to `0.3.0`; the inspected
Git history does not record why.

## 0.0.52 Link dialog relative destinations

- The Link dialog uses a plain text destination field with URL-oriented input
  hints, so relative paths such as `./docs/guide.md`, `../README.md`, and
  `/docs/guide.md`, fragments, HTTPS URLs, and mailto URLs can be submitted.
- Link dialog edits retain the entered destination in the ProseMirror link mark
  and Markdown serialization. Existing relative links are loaded back into the
  dialog unchanged, while the Core `safeUrl` rendering guard remains intact.
- Webview regression coverage exercises Apply for every supported destination,
  existing relative-link editing, and both platform primary-modifier Enter
  shortcuts.

## 0.0.50 table toolbar SVG assets

- The contextual table toolbar uses the shared `ToolbarIconName` and
  `appendToolbarIcon()` path for all row, column, alignment, numbering, and
  table actions. Each action maps to its dedicated repository SVG asset while
  retaining the existing group order, labels, tooltip text, commands,
  selection handling, disabled state, and `aria-pressed` state.
- Table toolbar icons keep the `.mm-table-toolbar-icon` class and 14px SVG
  width/height attributes. Repository-fixed `#111827` colors are normalized to
  `currentColor` before rendering so the assets follow the active VS Code
  theme, including the table/row/column delete variants.
- Normalized SVG templates are cached by icon name. Every render clones the
  template and applies call-specific class, size, `data-icon`, and accessibility
  attributes, so repeated table updates avoid reparsing while DOM nodes and
  attributes remain isolated between calls. Unit coverage checks all eleven
  table mappings, theme-color normalization, clone independence, and size
  isolation.

## 0.0.49 table clipboard text paste

`handlePaste()` classifies the clipboard payload before entering the table
matrix replacement path. An ordinary text paste from a `TextSelection` inside
a cell now returns `false`, so ProseMirror inserts at the caret or replaces
only the selected text. A `CellSelection` retains its whole-cell 1×1 fallback;
internal Markdown Mint table data, an HTML `<table>`, and recognized TSV still
use matrix replacement and table expansion. The generic `tableContext()`
meaning remains unchanged for navigation and toolbar state.

The focused webview regression covers caret insertion, partial text selection,
TSV expansion, and CellSelection replacement. The final unit suite passed 742
tests across 34 files; the browser fixture suite passed all five required
fixtures on Rich, dedicated Preview, and native-preview surfaces; and the
installed VS Code Extension Development Host exited successfully. Actual
Ctrl/Cmd clipboard gestures and operating-system IME behavior remain manual
checks rather than claims from the synthetic clipboard tests.

## Current Arrow navigation invariant

Plain collapsed ArrowLeft/Right/Up/Down navigation has one actual-target graph.
Flow content consists of paragraphs (including empty and image-containing
paragraphs unless the paragraph contains only an image), headings, blockquotes,
and list/task-list containers. Structural targets are code blocks, tables,
Alert/raw blocks, Details, horizontal rules, image-only paragraphs, and other
raw/protected atomic blocks. The shared `isStructuralNavigationTarget()` and
`shouldStopAtStructuralGap()` helpers classify the normalized actual targets;
they do not use the generic `node.isBlock` flag.

Flow-to-flow, flow-to-structural, and structural-to-flow transitions select the
next actual target in one key. Only adjacent structural-to-structural targets
expose one top-level `BlockBoundarySelection` stop. An arrow from that boundary
selects the next actual target in one key and never creates another boundary.
Collapsed Details and atomic blocks remain visible targets, while hidden content
is skipped. The position-based graph works at arbitrary list, blockquote,
Details, and table depth, but structural boundary stops are limited to direct
children of the document. Interior vertical text movement remains native and
keeps its visual row and goal X. At a document edge the arrow is handled with
no move, selection change, scroll escape, edit, or transient paragraph.

`BlockBoundarySelection` retains its insertion role for structural gaps and
explicit non-arrow insertion paths. Typing materializes an ordinary paragraph,
Enter materializes an empty paragraph, and `/` reuses the existing Insert block
popup. The hover `+` affordance remains a separate, source-omitted transient
insertion path.
This invariant is covered by the unit and Chromium block-navigation
regressions, including the five required Markdown fixtures on Rich, dedicated
Preview, and native-preview surfaces.

Chromium can move the DOM selection around a non-editable block to the start of
the document just after arrow navigation selects it. The first selection change
after such a move is checked, and the block selection is restored before
ProseMirror reads the reset as a caret move.

## Current top-level block-gap insertion invariant

Navigation and insertion remain separate. Hovering the visual gap between
adjacent direct children of the ProseMirror document reveals one reusable
`.mm-block-gap-insert` button. Its position is derived from the direct-child
document positions and `view.nodeDOM(position)` rectangles, not from inferred
Markdown or nested DOM structure. The button is an absolute overlay, so
showing or hiding it does not change block margins, paragraph positions, scroll
height, or document layout. Gaps inside list items, blockquotes, table cells,
and Details bodies remain outside this affordance's scope.

Clicking the gap button inserts one `meaningful: false` transient empty
paragraph at the boundary, places the caret there, and opens the existing
Insert block popup with its existing items. The transient paragraph is omitted
from the serialized source and does not create a host edit, dirty state,
autosave, or undo entry until typing or an Insert block command makes it
meaningful. Ordinary arrow keys continue to use the structural actual-target
graph and do not stop on this mouse-created transient paragraph. Slash input at
an existing boundary uses the same transient source-omission guard until the
popup command is chosen.

Profile block features use a separate direct insertion primitive. Alert,
Details, Math, Mermaid, and GitLab block features accept a valid
`BlockBoundarySelection` as their insertion target and insert at its exact
top-level position. The command selects the inserted block without adding an
implicit empty paragraph, so the existing dialog can be opened and committed
without pressing Enter first. Dialog generation/profile and stale-document
guards remain in force; Cancel leaves the boundary, ProseMirror document,
source, and host edit count unchanged.

## Current direct table manipulation invariant

- In Rich GitHub and GitLab editing, a supported rectangular, unmerged table
  exposes one editor-only overlay with body-row handles on the left and
  column handles on the top. Clicking a handle records transient structural
  state without creating a ProseMirror `CellSelection`, changing the caret,
  or sending a host edit. A roughly 6px pointer threshold distinguishes a
  click from a drag; pointer movement only updates the drop preview.
- The control geometry distinguishes the table element's outer/scroll viewport
  from the union of its direct `th`/`td` cell rectangles. Row and column rails,
  highlights, insertion lines, move indicators, and append buttons use the
  actual cell-grid rectangle and its visible intersection with the table and
  stage clips; external handles remain independently positioned beside the
  visible grid. Resizing, stage scrolling, and the table's own horizontal
  scrolling remeasure the same direct-cell geometry, and an off-screen append
  control is never relocated into a visible middle position.
- Normal presentation is quiet: handles are small six-dot grips and only the
  matching hovered/focused/selected candidate is visible for each axis. A
  hover or focus highlights the complete target row or column; a structural
  click leaves a stronger translucent range and outline until Escape or an
  ordinary cell interaction. Boundary insertion uses one small rounded `+`
  control at a valid boundary, while append controls stay small and near the
  actual grid end without an oversized transparent hit rail. The existing
  Table Toolbar uses the same group/button styling and icon path: normal cells
  show only the six-dot grip, row selection shows grip plus up/down moves, and
  column selection shows grip plus left/right moves. Unrelated move buttons are
  hidden and removed from the Tab order; boundary moves remain visible but are
  disabled, and switching states does not change toolbar height or document
  position.
- A row or column can be moved within its current table by a real pointer drag.
  The overlay uses the explicit table document position and measured row or
  column boundaries, cancels on an invalid/outside drop, document replacement,
  mode change, pointer cancellation, window blur, or destroy, and never moves
  between tables. Boundary `+` controls insert before an indicated body row or
  data column; the bottom and right `+` controls append one row or column and
  place the caret in the new cells. New rows retain existing per-column
  alignment attributes; moved, deleted, and untouched cells retain their
  ProseMirror content and marks.
- During a drag, the original range remains lightly muted, a pointer-following
  preview is built from bounded `textContent` only, and a valid insertion
  boundary keeps only its line on the table. The preview card includes the
  source label, bounded cell values, and the `Move to position N` explanation;
  there is no separate destination label. Column values are vertical and row
  values are horizontal with restrained separators; empty headers remain
  identifiable as `Column N`, numbered rows retain their number and body
  identifiers, and an ellipsis marks omitted values. The preview is
  pointer-inert, aria-hidden, and placed from candidates that account for the
  pointer, visible grid, and move line while staying inside the viewport clip.
  Invalid and no-op destinations show no move line or destination explanation;
  Escape clears the preview, origin, line, pointer capture, and auto-scroll
  before a later pointerup can commit. A successful drop briefly gives the
  final structural range a targeted drop flash and then keeps the normal
  structural selection; stale table targets and timers are discarded.
- Direct transformations live in `src/webview/tableCommands.ts` and validate
  the supplied table position, rectangular unit-cell shape, and no-op
  boundary. Existing merged or otherwise unsupported tables continue to use
  the existing table commands. The ordinary table minimum is one column.
  Numbered tables protect the first `#` column, prohibit left insertion, and
  retain at least one data column. The existing strict `isNumberedTable()`
  predicate is the only automatic-numbering gate; a manually edited number or
  custom first-column value is not auto-renumbered.
- A valid numbered row move, insertion, or deletion and its sequential
  renumbering are one ProseMirror transaction, so Markdown/source sync, dirty
  state, and Undo/Redo see one structural edit. Structural selection is
  cleared by ordinary text or CellSelection interaction, outside focus/click,
  Escape, mode changes, external updates, and destroy. Delete/Backspace acts
  structurally only while a handle is selected; normal text selection,
  CellSelection copy/paste, alignment, and table navigation retain their
  existing behavior. The existing contextual table toolbar remains available,
  with keyboard-accessible handle focus and auxiliary row/column move buttons.
  The Handles action exposes one roving Tab stop per row and column group;
  before a structural selection, row ArrowUp/ArrowDown and column
  ArrowLeft/ArrowRight move focus, while Enter/Space selects the focused
  handle and Escape clears the selection.
  No Cmd/Ctrl+D duplication path, Alt-drag duplication, or custom context menu
  is added; the browser and VS Code context-menu behavior remains unchanged.
- The overlay and direct Table Toolbar are styled only in `media/webview.css`;
  the toolbar uses the existing table SVG assets for additions and separate
  arrow-only table-move SVG assets for movement; it has no separate dashed
  Direct/Handles group or Unicode arrow controls. `media/document.css` and
  the five required Markdown fixtures (`common-test.md`, `github-test.md`,
  `github-test-class-B.md`, `gitlab-test.md`, and `gitlab-test-class-B.md`) are
  unchanged. Theme variables provide normal highlight colors, and forced-color
  mode uses system-color borders and visible line caps rather than relying on
  background alone. `npm run test:browser:tables` covers real Chromium
  pointer, keyboard, scrolling, numbering, source-sync, history, preview
  clipping, rectangle overlap, light/dark/forced-color presentation, and the
  drop-flash path. Native VS Code focus/IME behavior remains a separate
  acceptance/manual check.
- The browser presentation regression also records idle, hover, drag, drop,
  row-drag, row-drop-flash, forced-color row-drag, numbered-row-drag,
  wide-scroll, light, dark, and high-contrast screenshots under
  `output/playwright/table-controls/`. It also records
  `table-toolbar-default.png`, `table-toolbar-row-selected.png`,
  `table-toolbar-column-selected.png`, `table-toolbar-dark.png`, and
  `table-toolbar-high-contrast.png` for the integrated toolbar states; the five
  required Markdown acceptance fixtures remain unchanged.

## Current structured recovery invariant

When serializer failure leaves a structured recovery pending, the review
dialog and separate-copy command materialize the latest persisted ProseMirror
JSON against a validated snapshot parsed from its recorded
`recoveryBaseMarkdown` and `recoveryProfile`. This keeps source-only metadata,
such as footnote and reference definitions, available without changing the
current editor, profile, or authoritative host snapshot. The review text must
therefore represent the materialized PM document rather than its potentially
stale `recoveryDraft` companion.

As soon as automatic recovery is declined, a root recovery is promoted to the
pending slot when that slot is free, so review does not depend on another edit
to the current document. If a pending slot is already occupied, it is never
overwritten; the root recovery remains protected until the existing slot is
explicitly resolved, after which it can be promoted. Pending recovery remains
reviewable and explicitly discardable even when its `documentId` differs from
the current editor; document identity gates automatic restore only. If
materialization fails, the pending slot is retained, the separate-copy action
is disabled, and an explanatory error is reported. A successful separate-copy
response consumes only the exact pending snapshot that was sent for that
operation, so a replacement pending recovery cannot be deleted by a late host
response.

## Current text escaping invariant

An edited block is regenerated from the model, so its literal text must be
escaped without rewriting what the author typed. A character is escaped only
where it would otherwise become syntax: block markers at the start of a
paragraph line, delimiters that could pair, brackets that could form a link,
task, footnote, or TOC, and text that would read as HTML, an entity, or an
emoji. Headings and table cells have no block markers in their first line.
Literal `[text]` stays escaped while the document defines link references.
Unchanged blocks still keep their exact source. Redundant escapes in an edited
block are removed, including ones typed by hand such as `\#123`.

## Current nesting limit invariant

Markdown-it stops at 100 nested block levels, which is about 50 list levels.
Blocks beyond the limit become one read-only source block inside the deepest
parsed container, and every following block stays in the model. The limit is not
raised further because parsing and the editor model are recursive.

## Explicit limits

Dropped and pasted images are copied beside the document. Unused image files are
not removed, and the folder and file name pattern are not configurable. Native IME and visual
geometry require a manual check in a real editor window. Project formatter-file
resolution targets local `file:` documents in the desktop Extension Host;
Remote and Web workspace URI schemes are outside this scaffold. The acceptance
runner uses a copied fixture under a temporary workspace and never mutates the
user's working files.

The Marketplace publisher id is `masa-ryu`.
