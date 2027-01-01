# Changelog

## 0.11.0

- Show Git changes beside the visual editor: added, modified, and deleted
  content, compared with the staged version as in VS Code's text editor. Lists
  are marked by item and tables by row, and unsaved edits are included. The
  markers follow the theme colors and the `scm.diffDecorations` setting.
- Fix the remaining cases where the caret jumped to the start of the document
  after an arrow key selected an equation or another rendered block.

## 0.10.0

- Paste a screenshot or a copied image into the Rich editor with Ctrl+V or
  Cmd+V. It is saved in the `images` folder next to the document and inserted at
  the cursor. Clipboard content that also has text or a table, such as Excel
  cells, is still pasted as text or a table.
- Stop the caret from jumping to the start of the document when an arrow key
  selects an equation or another rendered block.
- Retry removing the temporary browser profile, so a finished PDF export no longer
  reports an `ENOTEMPTY` error.
- Ask to save the document first when an image is added to an unsaved file.

## 0.9.11

- Stop showing "VS Code did not save the Markdown document" after Ctrl+S or
  Cmd+S saved the file. A save that really fails is still reported.

## 0.9.10

- Stop adding a backslash to every symbol in an edited block. Text such as
  `Version 1.2` or `snake_case` is saved as written, and only characters that
  would otherwise become Markdown syntax are escaped.
- Show and keep everything after a list nested about fifty or more levels deep.
  The rest of the document was hidden and could be deleted by editing that
  list. Levels beyond the limit are shown as Markdown source.

## 0.9.9

- Measure unit test coverage with floors for the code that preserves Markdown,
  and compare editor performance and bundle sizes with the previous release
  every day. There are no changes to the extension itself.

## 0.9.8

- Keep footnote definitions exactly as written when another part of the
  document is edited. Continuation lines could be deleted, and blank lines and
  the end of the file could change.
- Show and keep everything after a list nested ten or more levels deep in the
  CommonMark profile. The rest of the document was hidden and could be deleted
  by editing that list.
- Make **Open in Markdown Mint** above the source work in VS Code 1.90 and other
  supported releases without in-place editor replacement. A source tab with
  unsaved changes stays open there.
- Add source-preservation, synchronization, and table history tests, a daily
  regression workflow covering VS Code 1.90.0 and stable, and a manual release
  checklist.

## 0.9.7

- Keep edit synchronization, acknowledgements, and saves responsive while image
  files are being imported from or to a slow file provider. Images dropped
  together are still inserted in order.
- Refresh file, image, and directory suggestions as soon as files are created,
  deleted, or renamed outside VS Code or imported by Markdown Mint, keeping the
  five-second refresh as a fallback. Late results from an older scan can no
  longer discard the newer one.
- Document the Shift key for image drag-and-drop, the browser needed for PDF
  export, and optional Copilot suggestions, and bring all README translations
  up to date.

## 0.9.6

- Move release validation and publication to standard GitHub-hosted Ubuntu
  runners. Package and publish one VSIX in the same job with fixed timestamps,
  SHA-256 verification, and draft recovery, without Actions artifact storage.
- Require stable VS Code Extension Host acceptance on Ubuntu, Windows, and
  macOS through the existing `extension-smoke` check, with separate OS logs
  and explicit line-ending and native-path expectations.
- Keep diagnostics in job logs and disable Actions artifact uploads and
  dependency caches.

## 0.9.5

- Validate image-import and workspace-URI payloads without an unbounded Base64
  regex, and return correlated failure results so rejected imports release
  pending placeholders.

## 0.9.4

- Preserve explicitly quoted empty final rows when parsing spreadsheet TSV,
  including inputs without a trailing newline, while keeping cell limits and
  ordinary trailing newline handling intact.

## 0.9.3

- Add independent GitHub-hosted PR quality, browser, Extension Host, and VSIX
  package checks; retain the manual release workflow for main-only publication.
- Resolve temporary test workspaces through the operating system, select and
  report the VS Code test version, and load the matching native Markdown CSS
  with actionable diagnostics.

## 0.9.2

- Add workspace directories to Link dialog and selected-text Link picker
  suggestions, show a folder icon, and insert encoded document-relative paths
  with a trailing slash. Keep Image suggestions limited to image files and
  preserve the existing candidate ranking and interaction behavior.
- Include empty directories through one cached `workspace.fs.readDirectory`
  scan bounded by depth, directory count, entry count, and elapsed time; keep
  `.git`, `node_modules`, and enabled `files.exclude` patterns out of results.
- Use `workspace.fs.stat` to reveal directory links in the VS Code Explorer and
  continue opening file links with `vscode.open`.
- Match `files.exclude` with VS Code-compatible brace and character-class
  patterns, including conditional sibling rules, and skip directory discovery
  for image searches.
- Refresh workspace search results after external filesystem changes using a
  five-second cache lifetime while retaining immediate VS Code-operation
  invalidation.

## 0.9.1

- Allow Copilot suggestions to be retried from an explicit toolbar/user action after the VS Code Language Model API reports a blocked state.
- Keep first-run Copilot setup lazy and preserve the user's automatic-suggestion preference while recovering provider access.
- Show a one-time first-run prompt to enable Copilot suggestions, while keeping setup lazy until the user explicitly opts in.

## 0.9.0

- Use VS Code's public Language Model API for optional Copilot continuations
  in Markdown prose, fenced code blocks, and Mermaid source. Automatically
  choose an available editor-suitable model and send bounded context around
  the active cursor; keep model consent under VS Code's user-initiated flow.
- After explicit setup, save the non-secret selected model ID/version and
  reacquire only that exact model after restart on debounced real text input;
  recheck public request access before sending.
- Keep suggestions transient until Tab acceptance, preserve existing Markdown
  and source structure, and keep AI requests independent of document save/edit
  queue work. Package one universal VSIX without a bundled Copilot SDK.
- AI suggestions require VS Code 1.91 or newer; ordinary Markdown editing
  remains available at the existing 1.90 engine minimum.

## 0.8.0

- Add a Mermaid template picker with 13 examples across 10 diagram types,
  vertical/horizontal flowchart variants, and a live preview of the current
  code. Open the picker for a new insertion without selected Mermaid code, and
  open selected Mermaid code and existing diagrams directly in code editing.
- Confirm replacement of existing or edited code, restore the previous code
  with its caret and scroll position, and commit only through Insert/Update.
  Share the existing lazy local runtime, strict rendering, SVG sanitization,
  and source/history guards across document and modal previews.
- Preserve Git graph connector, commit, and label rendering under the strict
  content security policy.
- Keep Mermaid template navigation above the code editor heading and remove
  the modal-only replacement restore action. Replacement confirmation remains,
  and committed Markdown changes use normal document Undo/Redo.

## 0.7.2

- Preserve release-note bytes during GitHub Release draft recovery and report
  recovery-planner failures directly.

## 0.7.1

- Add an explicit GitHub Actions release workflow that validates, packages, and
  attaches one verified VSIX to a GitHub Release.

## 0.7.0

- Add A4 PDF export from the Export menu and Command Palette. Reuse the
  standalone HTML renderer, wait for fonts, images, and Mermaid diagrams, and
  print through the Chrome DevTools Protocol. Prefer the configured executable
  or an installed Chrome, Edge, or Chromium; if none is available, explain the
  requirement and offer the official Chrome download page without installing
  anything.
- Convert PDF `[ ]` and `[x]` task list items to editable AcroForm checkboxes;
  keep GitLab `[~]` tasks static and keep PDF checkbox changes local to the PDF.

## 0.6.0

- Add standalone HTML export from the Rich Editor toolbar and Command Palette,
  using the current unsaved Markdown, the selected profile, embedded local
  images and KaTeX fonts, and the existing Mermaid runtime when needed. Keep
  local `file://` image parsing scoped to export, track the active Mint editor,
  pin Mermaid to the light palette, and render mixed GitLab tasks without the
  Mermaid bundle.

## 0.5.7

- Share document-wide heading and footnote render context, cache unchanged
  footnote fragments and rendered sections, and skip unnecessary NodeView
  rerenders when heading and reference context has not changed.

## 0.5.6

- Coalesce visible Preview refreshes per animation frame and debounce
  compatibility diagnostics during typing bursts with a one-second maximum
  wait, while keeping source synchronization, recovery, and host edits
  immediate.

## 0.5.5

- Lazy-load the packaged Mermaid runtime only when a Mermaid diagram or syntax
  validation is first requested, sharing one local nonce-protected load across
  concurrent requests while preserving offline source fallback behavior.
- Use a lightweight native-preview loader, minify production bundles while
  keeping watch sourcemaps readable, and add startup/first-use benchmark and
  package-asset verification coverage.

## 0.5.4

- Preserve direct table-control handle DOM during ordinary cell edits, reuse
  one cell-rectangle measurement for row and column geometry, and coalesce
  resize/scroll/update layout work per animation frame while retaining stale
  drag protection and structural-operation feedback.
- Add a reproducible real-Webview 100x10 table-controls benchmark reporting
  edit latency, cell-rectangle queries, handle replacements, and synchronized
  Markdown output.

## 0.5.3

- Follow VS Code icon foreground colors for toolbar and table icons across
  light, dark, and high-contrast themes while preserving semantic delete-color
  accents.

## 0.5.2

- Cache fingerprints for immutable ProseMirror nodes during source-preserving
  serialization, avoiding repeated JSON conversion for unchanged editor blocks
  while retaining weak cache lifetime and existing source matching behavior.

## 0.5.1

- Keep strong, emphasis, and strikethrough delimiter boundaries parseable when
  marked text touches whitespace or Unicode punctuation, including links,
  images, and table cells, while preserving the original text.

- Share profile-aware heading-anchor calculation across the core renderer,
  Rich Editor, dedicated preview, native preview, and GitLab table of
  contents, preserving Unicode and preventing final-ID collisions.

- Keep escaped task-like text such as `\[x\]`, `\[ \]`, and GitLab's
  `\[~\]` as ordinary list content instead of converting it to a checkbox.

- Preserve safe tilde/backtick fences when editing code blocks whose info
  strings or bodies contain fence candidates, including source and line-ending
  preservation for info-only edits.

- Preserve ASCII space-only inline code contents when neighboring paragraph or
  table text is edited, including repeated serialize-and-parse cycles, without
  adding padding or regressing safe backtick fences.

- Release provider-owned Markdown document state after panels and documents
  close or queued operations settle, avoiding accumulation from Source-only
  changes while preserving pending edits and multi-panel synchronization.

- Preserve zero-based and nine-digit ordered-list starts when editing and
  serializing lists, including nested lists, without emitting invalid
  ten-digit markers.
- Preserve backslashes and literal character-reference text in link and image
  titles across Rich edits, including table cells and repeated serialization.
- Preserve logical cell positions when pasting HTML tables with `rowspan` or
  `colspan`, and reject malformed, nested, or over-budget layouts safely.

## 0.5.0

- Preserve structured recovery drafts in a separate pending slot when the
  authoritative document, profile, or recovery source prevents automatic
  restoration, so later input, acknowledgements, saves, and external changes
  cannot overwrite the retained ProseMirror JSON and provenance.
- Add an explicit pending-draft review flow that keeps cancellation safe,
  opens a confirmed draft as a separate untitled document, and supports
  deliberate discard without applying stale content to the current document.

## 0.4.9

- Restore source-only Markdown metadata, including footnote and reference
  definitions, when recovering structured drafts after serializer failures;
  validate recovery provenance and keep unsafe legacy drafts pending instead of
  synchronizing incomplete Markdown.

## 0.4.8

- Add full README translations for 13 languages under `docs/i18n/`, preserving
  the English README content, structure, and demo images.
- Add language navigation to the root README and all translations, ordered
  by total speaker population with Simplified and Traditional Chinese grouped
  together.

## 0.4.7

- Bound three-way Markdown merge work and retained trace state so broad external
  changes cannot monopolize the Webview, falling back to the existing explicit
  conflict path when the safety budget is exhausted.
- Preserve recoverable local drafts and their original base provenance across
  stale edits, delayed acknowledgements, external changes, and Webview
  recreation.

## 0.4.6

- Complete edit, format, and save operation failure paths when VS Code rejects
  or throws during WorkspaceEdit application or document reopening, preserving
  the Webview draft and preventing stuck synchronization state.

## 0.4.5

- Prevent large code-block and inline-code serializations from overflowing
  function arguments while selecting a safe backtick fence.

## 0.4.3

- Preserve multiline and code-adjacent reference definitions when neighboring
  Markdown blocks are deleted or edited, including mixed line endings and
  first-valid duplicate resolution without rescuing fenced-code text.

## 0.4.2

- Preserve structured recovery snapshots after serializer failures, including
  when the saved ProseMirror document cannot be restored, without overwriting
  or synchronizing stale Markdown fallback.
- Keep the authoritative document displayed while retaining the pending
  structured recovery for a later or explicit recovery attempt.

## 0.4.1

- Preserve semantic backslash-and-pipe sequences in non-code raw inline math
  and HTML content when neighboring table cells are edited or serialized
  repeatedly, without double-escaping code-marked raw inline content.
- Keep the existing image alt/title, link title/destination, inline code, and
  table-cell pipe protection behavior intact.

## 0.4.0

- Add direct row and column table controls based on the visible cell grid,
  including structural selection, drag previews, boundary insertion, append
  controls, keyboard movement, numbering protection, source synchronization,
  and Undo/Redo-safe transactions.
- Keep drag previews bounded and readable by combining destination text with
  the preview, using horizontal row and vertical column excerpts, and
  supporting light, dark, and forced-color themes with visible move indicators
  and drop feedback.
- Integrate table movement actions into the existing Table Toolbar with
  separate arrow-only movement icons, while retaining the existing table/grid
  icons for row and column additions.

## 0.3.6

- Show the Rich Editor Selection Toolbar for non-empty text selections within
  a single table cell while keeping CellSelection, cross-cell selections,
  collapsed cursors, and table-boundary selections excluded.
- Preserve the existing table toolbar, Tab navigation, profile restrictions,
  and inline formatting actions.

## 0.3.5

- Enable VS Code's standard Webview Find Widget in the Markdown Mint Custom
  Editor without changing dedicated preview behavior or adding editor-side
  search logic.

## 0.3.4

- Make document containers responsive across the Rich Editor, Dedicated
  Preview, and native Markdown preview, using approximately 85% of the
  available width with a 640px minimum and 1800px maximum while preserving
  narrow viewport behavior.

## 0.3.3

- Fix modal keyboard activation so synthesized button clicks continue to run
  their intended actions instead of being mistaken for backdrop cancellation.
- Keep dirty-dialog discard confirmation and focus restoration intact while
  closing the clean Emoji picker and code-language removal confirmation from a
  safe backdrop click without adding dirty confirmation.

## 0.3.2

- Improve the table deletion toolbar by disabling Row and Column deletion for
  full-axis cell selections while keeping Table deletion available.
- Preview only the deleted logical row or column across rowspan and colspan
  cells without changing the ProseMirror document, selection, or table layout.

## 0.3.1

- Collapse a Rich Editor Selection Toolbar text selection to its ProseMirror
  head on Escape without changing Markdown, dirty state, or edit history.
- Keep the shared `+` and `/` Insert popup's Arrow/Home/End navigation as one
  continuous two-column grid across standard commands and profile features,
  while retaining circular Tab and Shift+Tab navigation through enabled items.
- Prevent Profile Feature dialogs opened from the Insert popup from restoring
  focus to hidden menu items; Escape and Cancel return focus to the editor.

## 0.3.0

- Redesign Link and Image file autocomplete with responsive dialogs, a
  selection-aware Link picker, single active-candidate keyboard and pointer
  behavior, and workspace-file search exclusions for `.git` and
  `node_modules`.
- Improve autocomplete responsiveness with index-complete warm-up, prepared
  metadata ranking, bounded top-ten results, explicit loading/empty states,
  stale-result protection, and incremental active-row DOM updates.
- Preserve raw Markdown destinations, percent-encoded filenames, external
  link handling, query and fragment behavior, and remote/virtual workspace URI
  scheme and authority values.

## 0.20.0

- Interpret multi-cell TSV, HTML-table, and Markdown Mint internal clipboard
  payloads pasted outside the Rich Editor's existing tables as a header-first
  Markdown table, while keeping ordinary multiline text, one-cell pastes,
  CommonMark, code, raw, and native text-oriented surfaces on their normal
  paste paths.
- Preserve displayed cell strings and internal rich content where safe, use
  the internal → TSV → HTML priority lazily, reject malformed or oversized
  matrices as a whole at the shared 10,000-cell limit, and keep the existing
  table paste, expansion, copy, cut, and selection behavior. Table HTML with
  no safe fallback never reaches the native HTML parser, and spreadsheet paste
  checks the final serialized Markdown against the shared two-million UTF-16
  code-unit source limit before committing the ProseMirror transaction.

## 0.2.0

- Add local PNG, JPEG/JPG, GIF, WebP, and SVG image import to the Rich Editor
  via Shift + drag-and-drop from files or workspace resources. Imported images
  are stored in a sibling `images/` directory and inserted with portable,
  URL-safe relative Markdown paths.
- Make image import safe under concurrent drops and filename collisions without
  overwriting existing files, while keeping filenames with URL-special
  characters usable in Markdown.
- Preserve the intended drop position across asynchronous imports and document
  edits, reject invalid insertion locations before saving, and cleanly handle
  failed imports without modifying the Markdown document.

## 0.1.0

- Improve Mermaid Insert and Edit dialogs with a large, viewport-bounded,
  editor-first layout and accessible source labeling.
- Use concise `Insert Mermaid` and `Edit Mermaid` titles without changing the
  shared Profile Feature labels or other feature dialog titles.
- Show the installed Mermaid runtime version, humanized diagram type, and
  debounced live syntax status while keeping the existing strict renderer
  security settings and source normalization.
- Block empty, checking, invalid, stale, and out-of-date Mermaid submissions,
  including Ctrl/Cmd+Enter, and protect asynchronous validation from races and
  dialog closure.

## 0.0.53

- Improve Marketplace metadata and README searchability for visual WYSIWYG
  Markdown editing, tables, GitHub/GitLab Markdown, Mermaid, math, and source
  editing.

## 0.0.52

- Update the Link dialog destination field to accept relative paths, root paths,
  fragments, HTTPS URLs, and mailto URLs without converting or normalizing the
  Markdown href. Preserve the existing safe URL rendering controls for unsafe
  schemes.

## 0.0.50

- Move every contextual table-toolbar icon to the shared SVG asset pipeline,
  preserving the existing groups, labels, commands, accessibility state, and
  14px icon attributes while using the dedicated table/row/column delete
  artwork.
- Normalize each imported SVG once and clone its cached template for later
  renders, avoiding repeated DOMParser work without sharing DOM nodes or
  leaking per-call class, size, or accessibility attributes.

## 0.0.49

- Delegate ordinary text pasted into a table cell from a `TextSelection` to
  ProseMirror's standard paste pipeline, preserving the surrounding text and
  replacing only the selected range. Keep rectangular TSV, HTML table,
  Markdown Mint internal clipboard, and `CellSelection` table paste behavior.

## 0.0.48

- Prevent Insert popup items from showing simultaneous keyboard-focus and
  stale-pointer hover backgrounds. Track popup input modality so `+` and `/`
  keyboard opening and Arrow/Home/End navigation use keyboard styling, while
  actual pointer movement restores normal hover feedback.

- Keep the Code language picker idle on open: the search input receives focus,
  no candidate is active, and only the configured language is selected.
- Track keyboard and pointer modality separately so Arrow/search navigation
  exposes one active candidate while pointer movement restores hover feedback.
  Empty Enter no longer removes a language implicitly.

## 0.0.47

- Apply authoritative terminal whitespace changes to the Rich document instead
  of retaining stale empty paragraphs. Keep source-authored blank-line shape
  visible with a bounded, source-preserving spacer for oversized blank runs,
  and align empty-paragraph preview geometry across Rich and native surfaces.

## 0.0.46

- Materialize source-authored surplus top-level blank lines as editable Rich
  empty paragraphs while preserving their original LF/CRLF source slices.
  Round-trip Rich-created blank paragraphs, explicit Format Markdown cleanup,
  and transient trailing caret paragraphs without leaking generated spacing.

## 0.0.45

- Commit only the paragraph typed after clicking below the final Rich editor
  block. Generated transient spacing is removed in the same edit, preserving
  LF/CRLF block separators and host undo behavior.

- Add a hover-only top-level block-gap `+` affordance that reuses the existing
  Insert block popup without changing layout or Markdown until a block is
  committed. Keep flow-to-flow and flow-to-structural arrow navigation direct,
  and expose a boundary stop only between adjacent structural top-level
  blocks. An active boundary decoration temporarily reserves one visual line
  without changing the ProseMirror document, and first/last structural blocks
  expose corresponding document-edge insertion boundaries; flow edges remain
  handled no-ops. Profile block features now accept that
  `BlockBoundarySelection` directly, so Alert, Details, Math, Mermaid, and
  GitLab block features insert at the exact gap without a temporary paragraph.

## 0.0.44

- Preserve strong, emphasis, strikethrough, combined marks, link destinations,
  and link titles when generic serialization edits a paragraph containing a
  linked inline Math atom, including single-child and identical Math links.
  Keep source-slice preservation for Math-only edits and avoid nested link
  markup when a rendered Math NodeView is wrapped by a ProseMirror link mark.

## 0.0.43

- Make every supported Math form consistently editable from its rendered atom:
  inline `$...$`, display `$$...$$`, and fenced `math`, `latex`, `tex`, and
  `asciimath` sources now share the existing Edit Math dialog. Preserve Math
  wrappers, aliases, metadata, fence style, indentation, line endings, marks,
  links, and stale drafts while keeping ordinary text double clicks native.

## 0.0.42

- Restrict Block quote and Code block toolbar active state to selections that
  share the target block ancestor. Ranges across separate same-type blocks or
  a normal paragraph are inactive, while nested selections sharing an outer
  blockquote remain active.

## 0.0.41

- Unify the main and selection toolbar's semantic active state from the current
  ProseMirror selection. Bold, italic, strikethrough, inline code, and link
  now share one mark helper, while list, blockquote, code block, and table
  state is reflected through synchronized `aria-pressed` and active styling.
- Keep Table active for text cursors, cross-cell selections, and `CellSelection`
  through the existing table context rules. Image and horizontal rule expose
  active state only for an explicit `NodeSelection`; insert-only commands keep
  no persistent state, and CommonMark-disabled controls remain inactive.

- Delegate ordinary ArrowUp and ArrowDown movement inside ProseMirror
  textblocks, including syntax-highlighted and wrapped Code blocks, to the
  browser's native caret and scrolling behavior. Markdown Mint still uses
  `endOfTextblock()` to place a virtual boundary only at the first or last
  displayed row, preserving the desired horizontal column when crossing
  blocks.
- Add a repeated Chromium regression fixture for multiline JavaScript, blank
  rows, viewport scrolling, wrapped lines, reverse movement, and unchanged
  Markdown/history state. Expanded Code, Alert textarea navigation, table
  navigation, and atomic block boundaries remain on their existing paths.

## 0.0.40

- Add a virtual, keyboard-only caret between top-level blocks. Plain horizontal
  and visual-line vertical navigation now crosses Code, Alert, Details,
  rendered blocks, tables, and paragraphs through an intermediate boundary
  without changing Markdown, dirty state, or undo history.
- Materialize one real paragraph only when text, Enter, composition input, or
  paste begins at a boundary. Existing direct editing, atomic block selection,
  table navigation, slash insertion, and source-preserving serialization remain
  intact.

## 0.0.39

- Remove the persistent Math/Mermaid source labels. Rendered Math and Mermaid
  blocks now open the existing edit dialog on double click or Enter/Space,
  while interactive descendants keep their own controls.
- Select Details and Code nodes from their non-editing padding, headers, or
  line numbers without adding history or dirty state. Body text and existing
  controls retain direct editing, and standard Delete/Backspace removes the
  selected node for host-backed Undo/Redo restoration.

## 0.0.38

- Keep physical Alert header mouse clicks inert while making the accessible
  `role="button"` activation work for synthetic clicks, Enter, and Space.
- Ignore duplicate synthetic activation after keyboard opening so one dialog
  and one source flush are performed.

## 0.0.37

- Keep Alert bodies directly editable on a single click while opening the
  existing Alert editor dialog from a body or header double click.
- Remove the single-click Alert type picker and suppress the block selection
  outline while the native body editor or its dialog is active. Flush the
  latest textarea value before opening the dialog and restore body focus after
  it closes. Preserve physical mouse single-click inertness while supporting
  keyboard and assistive-technology activation of the accessible header.

## 0.0.36

- Use markdown-it inline tokens when finding Details tags. Details-like text in
  general HTML attributes, link destinations/titles, image alt text, comments,
  code spans, and escaped text no longer changes Details ranges or nesting.
- Keep real `html_inline` Details wrappers, nested Details, source attributes,
  inline HTML, summary markup, and profile-aware serialization intact.

## 0.0.35

- Detect Details within markdown-it block contexts so unmatched backticks cannot
  consume later blocks and raw HTML, including script, style, pre and textarea,
  cannot supply false closing or nested Details tags.
- Reuse profile-aware Details ranges during rendering and direct edits. Retain
  original attributes, raw HTML, nesting, LF/CRLF/CR and adjacent source
  separators when changing a summary or body.
- Integrate the latest synchronization/recovery changes from main while retaining
  accepted Alert input during rejected edits and deferred composition rebases.

## 0.0.34

- Keep Details directly editable when surrounding Markdown contains escaped
  backticks, HTML comment openers, or Details tags. Respect backslash parity,
  remaining backticks after an escape, and paragraph boundaries while retaining
  literal code/comment content and exact Markdown source.

## 0.0.33

- Make focused Alert bodies read-only immediately after a synchronization
  conflict, retaining accepted text and delayed composition input in recovery.
- Preserve movement between displayed rows inside expanded code blocks while
  preventing vertical movement into the background document at their edges.
- Recognize Details around literal HTML comment markers in inline and fenced
  code, while excluding real comments in source order.
- Allocate heading anchors by document position so cached identical Details
  bodies have unique HTML, rich-editor, and TOC targets; refresh TOCs after edits.

## 0.0.32

- Keep code and Alert bodies directly editable; use single-click language/type
  labels and preserve source whitespace, fences, metadata, and body selections.
- Edit Details headings inline with independent disclosure controls and a
  structured, directly editable body. Preserve original tags, attributes,
  nested source, local expansion state, IME input, and conflicting drafts.
- Edit existing Math/Mermaid source from their header labels without inserting
  duplicate blocks or losing focus after an update.
- Move in both directions between editable bodies with plain arrows, including
  wrapped Alert rows, persistent horizontal caret positions, closed/rendered
  block stops, and document-end caret targets that do not dirty Markdown.

## Earlier unreleased changes

- Improved Selection Toolbar keyboard access: its five selection buttons keep
  accessible aria-labels without overlapping per-button tooltips, and Tab from
  an eligible text selection moves focus to the first enabled button while
  preserving the selection. Native Tab/Shift+Tab navigation, keyboard command
  activation, Escape, and existing Table/List Tab behavior are unchanged.

- Improved the Rich Editor's empty-line Insert block menu with explicit Bullet
  list and Ordered list labels, two-dimensional keyboard navigation that skips
  profile-disabled items, and a transient `/` trigger for the same popup.
  Canceling the slash menu restores and materializes one literal slash, while
  committed commands consume it without adding a slash-only edit. The popup
  also includes Image through the existing image dialog and saved-selection
  path, with accessible item labels and no redundant item tooltips.

- Improved TextDocument-authoritative synchronization and save handling. Exact
  edit bases now survive queued input, delayed or duplicate acknowledgements,
  and bounded stale retries; safe independent external changes are merged
  automatically while overlapping changes preserve both sources. Save results
  distinguish the requested version from later unsaved input, and real save
  failures remain visible through VS Code and the Markdown Mint output channel.
- Recovery data now records document identity, base source, version, and
  profile. Matching drafts, including an empty draft, restore automatically
  without a Recover control; parser and serializer failures preserve raw or
  structured input. Removed the dedicated bottom synchronization/recovery
  status UI and its empty layout space.

- Improved the Rich editor table toolbar lifecycle: it stays hidden until the
  first table focus, then remains mounted and visible while table actions are
  disabled outside the current table. The initial reveal uses one short,
  reduced-motion-aware animation; table selection, targeting, serialization,
  and existing profile/mode restrictions are unchanged.

- Added a Rich Editor authoring aid that displays validated six-digit
  hexadecimal RGB literals in their own color. The display-only decoration
  updates while editing without changing Markdown source, previews, links,
  inline code, fenced code blocks, or raw nodes.

- Fixed block spacing across the rich editor, dedicated preview, and native
  Markdown preview. Rich NodeView wrappers now own outer margins while their
  inner display blocks stay margin-free; GitLab TOC and description lists use
  the ordinary block rhythm; terminal details, alert, quote, and list content
  no longer adds an extra bottom gap; and empty rendered nodes stay hidden
  without changing preserved Markdown comments or source structure.

- Fixed plain `ArrowUp` at the first visual row of a code block so it moves to
  the previous editable block, including wrapped lines and nested containers,
  while preserving normal in-code movement, controls, modifiers, IME, and
  expanded-code focus trapping.

- Fixed Mermaid flowchart node labels that drifted right when Mermaid's inline
  stylesheet was blocked by the strict Webview CSP. Shared external CSS now
  restores centering only for `flowchart-v2` node labels; edge labels, other
  diagram types, CSP, sanitization, and Markdown source preservation remain
  unchanged.

- Simplified the code-language picker to show language labels only while
  retaining searchable identifiers, aliases, and highlighting metadata.

- Fixed modal submit shortcuts to use the platform primary modifier: Command+Enter
  on macOS and Ctrl+Enter on Windows/Linux. Link, image, profile-feature, and
  table insertion/editing modals capture the shortcut at the document boundary
  before nested controls can stop propagation. Submission preserves IME
  composition, excludes destructive confirmations, and lets modal-local key
  handlers update their state before the form is submitted.

- Fixed image insertion to accept relative paths while preserving the original
  Markdown source and existing absolute URL support.

- Fixed Block quote toolbar toggling to unwrap blockquotes with ProseMirror's
  lift transform while preserving Markdown, block structure, and cursor
  position.
- Fixed explicit code-language switching for languages that share a
  highlight.js grammar, aligned code-block gutter/body typography across
  preview surfaces, and added confirmation before removing info-string
  metadata.

- Reduced unnecessary edit-time serialization, hidden preview rendering, and
  re-highlighting of unchanged code while preserving synchronization, safety,
  and display quality.

- Improved inline Alert editing without changing its visual design. Lazy
  blockquote continuation lines, quoted blank lines, separators, and line
  endings round-trip correctly; input keeps the existing textarea and focus;
  ArrowLeft/ArrowRight move between consecutive Alert bodies and adjacent
  paragraphs at their boundaries; native textarea composition and host history
  commands remain protected.

- Added Alert source editing through the existing Profile Feature dialog.
  Insert and Edit modes now share the dialog, preserve the existing Alert body,
  update the same raw Alert block, and keep lazy continuation source unchanged
  when only the Alert type changes.

## 0.0.23

- Reworked code-block headers across the rich editor, dedicated preview, and
  native Markdown preview with searchable language selection, preserved
  info-string metadata, reliable copy feedback, in-Webview expansion, and
  working display actions for wrapping, line numbers, and Markdown copying.

## 0.0.12

- Added GitHub and GitLab feature controls for alerts, details, math, Mermaid,
  and GitLab-only TOC, description-list, and inline diff insertion.
- Added guarded feature dialogs with selection defaults, accessible tooltips,
  responsive toolbar rows, and stale-edit protection.
