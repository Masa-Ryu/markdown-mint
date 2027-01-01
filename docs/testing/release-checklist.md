# Manual release checklist

Automated checks cannot open an operating system IME candidate window, listen
to a screen reader, or judge native focus. Run this list in a real VS Code
window with the packaged VSIX before publishing a version. Copy the record
table into the release pull request or issue and fill it in there. Write
"not tested" instead of leaving a row out.

## Before you start

1. Confirm that the latest [Regression workflow](../../.github/workflows/regression.yml)
   run on `main` succeeded.
2. Build the VSIX with `npm run package` and install it with
   **Extensions: Install from VSIX...**.
3. Open a copy of each file in `tests/md/`, not the repository file itself.

## Checks

| ID  | Area               | Steps                                                                                                                            | Expected result                                                                                      |
| --- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| M1  | Unedited files     | Open the five fixtures in Rich mode, switch to Preview and Source, and close them.                                               | No dirty mark appears, and `git diff --no-index` against the original is empty.                      |
| M2  | Japanese IME       | Type `にほんご`, convert it, and confirm with Enter in a paragraph, table cell, code block, Alert, and link dialog.              | The candidate window follows the caret. Enter confirms the text without splitting or moving a block. |
| M3  | IME cancellation   | Start a conversion in the same places and press Escape.                                                                          | Only the conversion is cancelled. Dialogs and block editors stay open.                               |
| M4  | IME and saving     | Save during a conversion, and change the same file from another program during a conversion.                                     | No characters are lost or doubled.                                                                   |
| M5  | Keyboard only      | Reach the toolbar, table handles, code language field, and dialogs without a mouse.                                              | Focus is always visible, follows the visual order, and returns to the editor after a dialog closes.  |
| M6  | Screen reader      | With VoiceOver, NVDA, or Orca, move through a heading, list, task, table, and toolbar.                                           | Roles, names, and checked or pressed states are announced.                                           |
| M7  | Links              | Hover a relative link, then use Cmd+Click (macOS) or Ctrl+Click for a file in the root, in a subfolder, and one that is missing. | The destination is shown and opened. The missing file reports an error and creates nothing.          |
| M8  | Drag and drop      | Hold Shift and drop an image from the file manager and from the Explorer.                                                        | The image is inserted at the drop position with a relative path.                                     |
| M9  | Themes             | Check a light, a dark, and a high-contrast theme.                                                                                | Text, focus rings, table handles, Git change markers, and Mermaid diagrams stay readable.            |
| M10 | Undo across modes  | Edit in Rich mode, switch to Source, and undo and redo repeatedly.                                                               | Each step matches one edit, and the final text equals the original.                                  |
| M11 | Copilot (optional) | With a signed-in Copilot account, trigger a suggestion, accept it with Tab, and dismiss one with Escape.                         | Nothing is requested before consent. Accepting is one undo step. Suggestions stay hidden during IME. |
| M12 | Image paste        | Paste a screenshot, an image file copied in the file manager, and a range of Excel cells.                                        | The images are saved in `images` and shown at the caret. The Excel range becomes a table.            |
| M13 | Git changes        | In a repository, type with an IME in a tracked file, save it, stage it, and commit it.                                           | Markers appear beside the edited blocks, typing is not disturbed, and staging clears them.           |

## Record

| ID  | Version | OS and VS Code version | IME or assistive technology | Result | Tester and date | Notes |
| --- | ------- | ---------------------- | --------------------------- | ------ | --------------- | ----- |
| M1  |         |                        |                             |        |                 |       |
| M2  |         |                        |                             |        |                 |       |
| M3  |         |                        |                             |        |                 |       |
| M4  |         |                        |                             |        |                 |       |
| M5  |         |                        |                             |        |                 |       |
| M6  |         |                        |                             |        |                 |       |
| M7  |         |                        |                             |        |                 |       |
| M8  |         |                        |                             |        |                 |       |
| M9  |         |                        |                             |        |                 |       |
| M10 |         |                        |                             |        |                 |       |
| M11 |         |                        |                             |        |                 |       |
| M12 |         |                        |                             |        |                 |       |
| M13 |         |                        |                             |        |                 |       |
