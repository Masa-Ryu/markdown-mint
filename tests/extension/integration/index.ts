import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import * as path from "node:path";
import { deflateSync } from "node:zlib";
import * as vscode from "vscode";
import { reportBenchmark } from "../../../scripts/quality/benchmark-report.mjs";
import { GitBaselineHost } from "../../../src/extension/gitBaseline";
import { saveImageImport } from "../../../src/extension/imageImport";
import {
  MAX_IMAGE_IMPORT_BYTES,
  PROTOCOL_VERSION,
  parseWebviewMessage,
} from "../../../src/shared/protocol";
import { classifyLinkNavigation } from "../../../src/extension/linkNavigation";
import {
  scanWorkspaceDirectories,
  WorkspaceFileSearchHost,
} from "../../../src/extension/workspaceFileSearch";
import { isImageFileName } from "../../../src/shared/workspaceFileSearch";
import { runAiSuggestionAcceptance } from "./ai-suggestions";

const VIEW_TYPE = "markdownMint.editor";
const TEST_FILE = process.env.MARKDOWN_MINT_TEST_FILE;
const FIXTURE_DIR = process.env.MARKDOWN_MINT_FIXTURE_DIR;
const OPEN_IN_MINT_COMMAND = "markdownMint.openInEditor";
const OPEN_IN_MINT_TITLE = "🌿 Open in Markdown Mint";
const REQUIRED_MARKDOWN_FIXTURES = [
  ["common-test.md", "Markdown Rich Editor Test"],
  ["github-test.md", "GitHub Markdown Test"],
  ["github-test-class-B.md", "GitHub Markdown Torture Test"],
  ["gitlab-test.md", "GitLab Markdown Test"],
  ["gitlab-test-class-B.md", "GitLab Markdown Torture Test"],
] as const;

const PNG_CRC_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  let checksum = value;
  for (let bit = 0; bit < 8; bit += 1)
    checksum =
      (checksum & 1) === 1 ? 0xedb88320 ^ (checksum >>> 1) : checksum >>> 1;
  return checksum >>> 0;
});

function pngChunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  let checksum = 0xffffffff;
  for (const byte of body)
    checksum =
      (PNG_CRC_TABLE[(checksum ^ byte) & 0xff] ?? 0) ^ (checksum >>> 8);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE((checksum ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, body, crc]);
}

function createLargePng(width: number, height: number): Buffer {
  const rowBytes = width * 3;
  const pixels = randomBytes(rowBytes * height);
  const scanlines = Buffer.alloc((rowBytes + 1) * height);
  for (let row = 0; row < height; row += 1) {
    const targetStart = row * (rowBytes + 1);
    scanlines[targetStart] = 0;
    pixels.copy(
      scanlines,
      targetStart + 1,
      row * rowBytes,
      (row + 1) * rowBytes,
    );
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(scanlines, { level: 1 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Small Extension Development Host acceptance suite. It intentionally uses
 * only public VS Code APIs so the same checks can run against the installed
 * Code build selected by scripts/test-extension.mjs.
 */
export async function run(): Promise<void> {
  assert.ok(TEST_FILE, "MARKDOWN_MINT_TEST_FILE must point at a fixture");
  const testApp = process.env.MARKDOWN_MINT_TEST_APP;
  if (process.platform === "darwin" && testApp) {
    // The hosted macOS agent launches executables in the background. Ask
    // LaunchServices to activate this already-running test application so
    // activeTextEditor and the selected tab describe the same native window.
    execFileSync("/usr/bin/open", ["-a", testApp], {
      stdio: "inherit",
      timeout: 10_000,
    });
    await waitFor(
      () => vscode.window.state.focused,
      "the native test window to gain OS focus",
    );
  }
  const filePath = path.resolve(TEST_FILE);
  const fileUri = vscode.Uri.file(filePath);
  const extension = vscode.extensions.getExtension("masa-ryu.markdown-mint");
  assert.ok(extension, "Markdown Mint is available in the development host");
  if (process.env.MM_WORKSPACE_FILE_SEARCH_ONLY === "1") {
    await runWorkspaceFileSearchAcceptance(filePath);
    if (process.env.MM_FILE_SEARCH_HOST_BENCHMARK === "1")
      await runWorkspaceFileSearchHostBenchmark(filePath);
    return;
  }
  await runCodeLensAcceptance(filePath, fileUri, extension);
  const api = await extension.activate();
  assert.equal(typeof api.extendMarkdownIt, "function");
  assert.equal(typeof api.renderWithNativeMarkdown, "function");
  await runLinkUriAcceptance(filePath);
  await runWorkspaceFileSearchAcceptance(filePath);
  if (process.env.MM_FILE_SEARCH_HOST_BENCHMARK === "1")
    await runWorkspaceFileSearchHostBenchmark(filePath);
  await runRequiredMarkdownFixtureAcceptance(api);
  await runLargeImageImportAcceptance(fileUri);
  await runGitBaselineAcceptance(filePath);
  const aiUri = vscode.Uri.file(
    path.join(path.dirname(filePath), "ai-suggestions.md"),
  );
  await writeFile(aiUri.fsPath, "Native prose\n", "utf8");
  await runAiSuggestionAcceptance(extension.extensionUri, aiUri);

  const commands = await vscode.commands.getCommands(true);
  for (const command of [
    "markdownMint.openPreview",
    "markdownMint.openSource",
    "markdownMint.formatDocument",
    "markdownMint.exportHtml",
    "markdownMint.exportPdf",
    "markdownMint.aiSuggestions.trigger",
    OPEN_IN_MINT_COMMAND,
  ]) {
    assert.ok(commands.includes(command), `registered command: ${command}`);
  }

  let document = await vscode.workspace.openTextDocument(fileUri);
  assert.equal(document.languageId, "markdown");
  const original = document.getText();

  await vscode.commands.executeCommand("vscode.openWith", fileUri, VIEW_TYPE);
  await waitFor(
    () =>
      vscode.window.tabGroups.all.some((group) =>
        group.tabs.some((tab) => {
          const input = tab.input;
          return (
            input instanceof vscode.TabInputCustom &&
            input.viewType === VIEW_TYPE &&
            input.uri.toString() === fileUri.toString()
          );
        }),
      ),
    "the Markdown Mint custom editor to open",
  );

  const customGroup = vscode.window.tabGroups.all.find((group) =>
    group.tabs.some((tab) => {
      const input = tab.input;
      return (
        input instanceof vscode.TabInputCustom &&
        input.viewType === VIEW_TYPE &&
        input.uri.toString() === fileUri.toString()
      );
    }),
  );
  assert.ok(customGroup, "the custom editor has an editor group");
  const customViewColumn = customGroup.viewColumn;

  await vscode.commands.executeCommand("markdownMint.openSource", fileUri);
  await waitFor(() => {
    const activeGroup = vscode.window.tabGroups.activeTabGroup;
    const input = activeGroup.activeTab?.input;
    return (
      activeGroup.viewColumn === customViewColumn &&
      input instanceof vscode.TabInputText &&
      input.uri.toString() === fileUri.toString()
    );
  }, "the standard source editor in the custom editor group");
  const standardSourceEditor = vscode.window.activeTextEditor;
  assert.ok(
    standardSourceEditor,
    "the standard Markdown source editor is active",
  );
  assert.equal(
    standardSourceEditor.document.uri.toString(),
    fileUri.toString(),
  );
  assert.equal(standardSourceEditor.document.languageId, "markdown");
  assert.equal(
    standardSourceEditor.viewColumn,
    customViewColumn,
    "the standard source editor stays in the custom editor group",
  );

  await vscode.commands.executeCommand("vscode.openWith", fileUri, VIEW_TYPE, {
    viewColumn: customViewColumn,
    preview: false,
    preserveFocus: false,
  });
  await waitFor(() => {
    const activeInput = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    return (
      activeInput instanceof vscode.TabInputCustom &&
      activeInput.viewType === VIEW_TYPE &&
      activeInput.uri.toString() === fileUri.toString()
    );
  }, "the Markdown Mint custom editor to become active again");

  const customChanged =
    original +
    documentLineEnding(document) +
    "<!-- custom resource edit -->" +
    documentLineEnding(document);
  const customWorkspaceEdit = new vscode.WorkspaceEdit();
  customWorkspaceEdit.replace(
    fileUri,
    fullDocumentRange(document),
    customChanged,
  );
  assert.equal(
    await vscode.workspace.applyEdit(customWorkspaceEdit),
    true,
    "a WorkspaceEdit should apply while the custom editor is active",
  );
  await waitFor(
    () => document.getText() === customChanged,
    "the custom editor resource edit",
  );
  await vscode.commands.executeCommand("undo");
  await waitFor(
    () => document.getText() === original,
    "native undo with the custom editor active",
  );
  await vscode.commands.executeCommand("redo");
  await waitFor(
    () => document.getText() === customChanged,
    "native redo with the custom editor active",
  );

  // Open a separate source document before testing native history. This keeps
  // the custom editor's resource history check above independent while still
  // exercising a real source TextEditor and the same native undo service.
  const sourceHistoryUri = vscode.Uri.file(
    path.join(path.dirname(filePath), "source-history.md"),
  );
  let sourceHistoryDocument =
    await vscode.workspace.openTextDocument(sourceHistoryUri);
  await vscode.commands.executeCommand(
    "markdownMint.openSource",
    sourceHistoryUri,
  );
  const sourceEditor = await vscode.window.showTextDocument(
    sourceHistoryDocument,
    {
      preview: false,
    },
  );
  const sourceOriginal = sourceHistoryDocument.getText();
  const sourceChanged =
    sourceOriginal +
    documentLineEnding(sourceHistoryDocument) +
    "<!-- native acceptance edit -->" +
    documentLineEnding(sourceHistoryDocument);
  const applied = await sourceEditor.edit((builder) => {
    builder.replace(fullDocumentRange(sourceHistoryDocument), sourceChanged);
  });
  assert.equal(applied, true, "native source edit should apply");
  await waitFor(
    () => sourceHistoryDocument.getText() === sourceChanged,
    "the source document edit",
  );
  await vscode.commands.executeCommand(
    "workbench.action.focusActiveEditorGroup",
  );
  await waitFor(
    () => vscode.window.activeTextEditor?.document === sourceHistoryDocument,
    "the native source editor to be active",
  );
  await vscode.commands.executeCommand("undo");
  await waitFor(
    () => sourceHistoryDocument.getText() === sourceOriginal,
    "native source undo to restore the original document",
  );
  await vscode.commands.executeCommand("redo");
  await waitFor(
    () => sourceHistoryDocument.getText() === sourceChanged,
    "native source redo to restore the edit",
  );

  // The extension format command applies a minimal WorkspaceEdit. The
  // fixture intentionally has no final newline so disk output proves the
  // formatter and save path ran. tests/fixtures/.editorconfig requires CRLF
  // on every OS; start from LF to verify that the project setting wins.
  await vscode.commands.executeCommand("markdownMint.openSource", fileUri);
  document = await vscode.workspace.openTextDocument(fileUri);
  const sourceDocumentEditor = await vscode.window.showTextDocument(document, {
    preview: false,
  });
  const unformatted = "# Native format check";
  await sourceDocumentEditor.edit((builder) => {
    builder.setEndOfLine(vscode.EndOfLine.LF);
    builder.replace(fullDocumentRange(document), unformatted);
  });
  await vscode.commands.executeCommand("markdownMint.formatDocument", fileUri);
  document = await vscode.workspace.openTextDocument(fileUri);
  await waitFor(
    () => document.getText() === `${unformatted}\r\n`,
    "the native format command to add the final newline",
  );
  await document.save();
  assert.equal(document.eol, vscode.EndOfLine.CRLF);
  assert.equal(await readFile(filePath, "utf8"), `${unformatted}\r\n`);

  // This fixture overrides the project CRLF setting with LF. Start with
  // explicit CRLF bytes so neither direction relies on the OS default EOL.
  const lfUri = vscode.Uri.file(
    path.join(path.dirname(filePath), "format-lf.md"),
  );
  await writeFile(lfUri.fsPath, "# LF format check\r\n", "utf8");
  const lfDocument = await vscode.workspace.openTextDocument(lfUri);
  assert.equal(lfDocument.eol, vscode.EndOfLine.CRLF);
  await vscode.commands.executeCommand("markdownMint.formatDocument", lfUri);
  await lfDocument.save();
  assert.equal(lfDocument.eol, vscode.EndOfLine.LF);
  assert.equal(await readFile(lfUri.fsPath, "utf8"), "# LF format check\n");

  const configuration = vscode.workspace.getConfiguration(
    "markdownMint",
    fileUri,
  );
  await configuration.update(
    "formatOnSave",
    true,
    vscode.ConfigurationTarget.Workspace,
  );
  await sourceDocumentEditor.edit((builder) => {
    builder.replace(fullDocumentRange(document), "# Format on save check");
  });
  await document.save();
  assert.equal(
    await readFile(filePath, "utf8"),
    "# Format on save check\r\n",
    "format-on-save must format the file before it reaches disk",
  );

  const nativeHtml = await vscode.commands.executeCommand<unknown>(
    "markdown.api.render",
    document,
  );
  const nativeHtmlText = extractHtml(nativeHtml);
  assert.match(nativeHtmlText, /<h1\b[^>]*>Format on save check<\/h1>/);

  // The extension API accepts source strings for callers that do not have an
  // ITextDocument. URI/profile-sensitive rendering is covered by the native
  // command above, which receives the real TextDocument and current URI.
  const apiHtml = await api.renderWithNativeMarkdown("# API render check");
  assert.match(apiHtml, /<h1\b[^>]*>API render check<\/h1>/);

  const tableSource = "| A | B |\n| --- | --- |\n| 1 | 2 |\n";
  await sourceDocumentEditor.edit((builder) => {
    builder.replace(fullDocumentRange(document), tableSource);
  });
  document = await vscode.workspace.openTextDocument(fileUri);
  const profileGroupBefore = vscode.window.tabGroups.activeTabGroup;
  const profileTabBefore = profileGroupBefore.activeTab;
  assert.ok(
    profileTabBefore,
    "the source tab remains active for profile changes",
  );
  assert.ok(
    profileTabBefore.input instanceof vscode.TabInputText &&
      profileTabBefore.input.uri.toString() === fileUri.toString(),
    "profile changes start from the same Markdown source tab",
  );
  const profileTabIndexBefore =
    profileGroupBefore.tabs.indexOf(profileTabBefore);
  const profileTabCountBefore = profileGroupBefore.tabs.length;
  const profileTabsBefore = profileGroupBefore.tabs.map((tab) => tab.label);
  const profileTextBefore = document.getText();
  const profileDiskBefore = await readFile(filePath, "utf8");

  await configuration.update(
    "profile",
    "github",
    vscode.ConfigurationTarget.Workspace,
  );
  const githubHtml = extractHtml(
    await vscode.commands.executeCommand<unknown>(
      "markdown.api.render",
      document,
    ),
  );
  assert.match(githubHtml, /<table\b/);
  await configuration.update(
    "profile",
    "commonmark",
    vscode.ConfigurationTarget.Workspace,
  );
  const commonmarkHtml = extractHtml(
    await vscode.commands.executeCommand<unknown>(
      "markdown.api.render",
      document,
    ),
  );
  assert.doesNotMatch(commonmarkHtml, /<table\b/);
  await configuration.update(
    "profile",
    "github",
    vscode.ConfigurationTarget.Workspace,
  );
  const githubAgainHtml = extractHtml(
    await vscode.commands.executeCommand<unknown>(
      "markdown.api.render",
      document,
    ),
  );
  assert.match(githubAgainHtml, /<table\b/);
  assert.equal(document.getText(), profileTextBefore);
  assert.equal(
    await readFile(filePath, "utf8"),
    profileDiskBefore,
    "profile changes must not write the source file",
  );
  const profileGroupAfter = vscode.window.tabGroups.all.find(
    (group) => group.viewColumn === profileGroupBefore.viewColumn,
  );
  assert.ok(
    profileGroupAfter,
    "the source group remains after profile changes",
  );
  assert.equal(
    profileGroupAfter.tabs.length,
    profileTabCountBefore,
    `profile changes must preserve tabs: ${JSON.stringify(profileTabsBefore)} -> ${JSON.stringify(profileGroupAfter.tabs.map((tab) => tab.label))}`,
  );
  const profileTabAfter = profileGroupAfter.activeTab;
  assert.ok(
    profileTabAfter,
    "the source tab remains active after profile changes",
  );
  assert.equal(
    profileGroupAfter.tabs.indexOf(profileTabAfter),
    profileTabIndexBefore,
  );
  assert.ok(
    profileTabAfter.input instanceof vscode.TabInputText &&
      profileTabAfter.input.uri.toString() === fileUri.toString(),
    "profile changes keep the existing source tab",
  );

  const imageSource = "![icon](assets/icon.svg)\n";
  const imageEditor = await vscode.window.showTextDocument(document, {
    preview: false,
  });
  await imageEditor.edit((builder) => {
    builder.replace(fullDocumentRange(document), imageSource);
  });
  document = await vscode.workspace.openTextDocument(fileUri);
  const imageHtml = extractHtml(
    await vscode.commands.executeCommand<unknown>(
      "markdown.api.render",
      document,
    ),
  );
  assert.match(imageHtml, /src="[^"]*icon\.svg[^"]*"/);

  await configuration.update(
    "profile",
    "github",
    vscode.ConfigurationTarget.Workspace,
  );
  const configUri = vscode.Uri.file(
    path.join(path.dirname(filePath), "config.md"),
  );
  const configDocument = await vscode.workspace.openTextDocument(configUri);
  await vscode.commands.executeCommand(
    "markdownMint.formatDocument",
    configUri,
  );
  await configDocument.save();
  const configDisk = await readFile(configUri.fsPath, "utf8");
  assert.match(configDisk, /\r\n/, "the project EditorConfig CRLF setting");
  assert.ok(
    configDisk
      .split("\r\n")
      .filter((line) => line.length > 0)
      .every((line) => line.length <= 24),
    "the project Prettier printWidth/proseWrap settings should apply",
  );

  const ignoredUri = vscode.Uri.file(
    path.join(path.dirname(filePath), "ignored.md"),
  );
  const ignoredDocument = await vscode.workspace.openTextDocument(ignoredUri);
  const ignoredBefore = ignoredDocument.getText();
  await vscode.commands.executeCommand(
    "markdownMint.formatDocument",
    ignoredUri,
  );
  await new Promise<void>((resolve) => setTimeout(resolve, 100));
  assert.equal(
    ignoredDocument.getText(),
    ignoredBefore,
    ".prettierignore must leave an ignored source untouched",
  );

  await configuration.update(
    "formatOnSave",
    undefined,
    vscode.ConfigurationTarget.Workspace,
  );
  await vscode.commands.executeCommand("workbench.action.closeAllEditors");
}

/** Follow a real repository through the built-in Git extension. */
async function runGitBaselineAcceptance(testFile: string): Promise<void> {
  const root = path.join(path.dirname(testFile), "git-baseline");
  await mkdir(root, { recursive: true });
  const git = (...args: string[]): void => {
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Markdown Mint",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "core.autocrlf=false",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { cwd: root, stdio: "pipe", timeout: 30_000 },
    );
  };
  const note = vscode.Uri.file(path.join(root, "メモ.md"));
  const untracked = vscode.Uri.file(path.join(root, "untracked.md"));
  git("init");
  await writeFile(note.fsPath, "# 最初\n", "utf8");
  await writeFile(untracked.fsPath, "# New\n", "utf8");
  git("add", "--", note.fsPath);
  git("commit", "-m", "Add note");
  await writeFile(note.fsPath, "# 変更\n", "utf8");

  const extension = vscode.extensions.getExtension("vscode.git");
  assert.ok(extension, "the built-in Git extension is available");
  const api = (await extension.activate()).getAPI(1);
  const baselines = new GitBaselineHost(() => undefined);
  try {
    baselines.track(note);
    baselines.track(untracked);
    const repository = await api.openRepository(vscode.Uri.file(root));
    assert.ok(repository, "the Git extension opened the test repository");
    await waitFor(
      () => baselines.baseline(note) === "# 最初\n",
      "the committed content as the Git baseline",
    );
    assert.equal(baselines.baseline(untracked), undefined);

    git("add", "--", note.fsPath);
    await repository.status();
    await waitFor(
      () => baselines.baseline(note) === "# 変更\n",
      "the staged content as the Git baseline",
    );

    git("rm", "--cached", "--force", "--", note.fsPath);
    await repository.status();
    await waitFor(
      () => baselines.baseline(note) === undefined,
      "no Git baseline after the file leaves the index",
    );
  } finally {
    baselines.dispose();
  }
}

async function runLargeImageImportAcceptance(
  documentUri: vscode.Uri,
): Promise<void> {
  const image = createLargePng(1400, 1300);
  assert.ok(image.byteLength > 5 * 1024 * 1024);
  assert.ok(image.byteLength <= MAX_IMAGE_IMPORT_BYTES);
  const base64 = image.toString("base64");
  const request = parseWebviewMessage({
    protocolVersion: PROTOCOL_VERSION,
    type: "image-import",
    requestId: "image:large-extension-host-test",
    fileName: "large-image.png",
    mimeType: "image/png",
    base64,
  });
  assert.ok(request && request.type === "image-import");

  const result = await saveImageImport(documentUri, request, {
    fs: vscode.workspace.fs,
    joinPath: (base, ...parts) => vscode.Uri.joinPath(base, ...parts),
  });
  assert.deepEqual(result, {
    success: true,
    relativePath: "./images/large-image.png",
  });

  const imageDirectory = vscode.Uri.joinPath(documentUri, "..", "images");
  const saved = await vscode.workspace.fs.readFile(
    vscode.Uri.joinPath(imageDirectory, "large-image.png"),
  );
  assert.deepEqual(Buffer.from(saved), image);
  await vscode.workspace.fs.delete(imageDirectory, {
    recursive: true,
    useTrash: false,
  });

  console.log(
    `Large PNG image import: ${image.byteLength} bytes; Node ${process.version}; ` +
      `Electron ${process.versions.electron ?? "not exposed to Extension Host"}; ` +
      `VS Code ${vscode.version}`,
  );
}

async function runLinkUriAcceptance(filePath: string): Promise<void> {
  const documentPath = path.join(path.dirname(filePath), "docs", "manual.md");
  await mkdir(path.dirname(documentPath), { recursive: true });
  await writeFile(documentPath, "# Link URI acceptance\n");

  const documentUri = vscode.Uri.file(documentPath);
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(documentUri);
  assert.ok(workspaceFolder, "the link document is inside the test workspace");

  const localCases = [
    ["./hoge%20manual.pdf", "hoge manual.pdf"],
    ["../docs/design%20spec.pdf", "design spec.pdf"],
    ["./c%23-guide.md", "c#-guide.md"],
    ["./日本語%20guide.md", "日本語 guide.md"],
  ] as const;
  for (const [href, filename] of localCases) {
    const expectedPath = path.join(path.dirname(documentPath), filename);
    await writeFile(expectedPath, "link target\n");
    const target = classifyLinkNavigation(href, documentUri, workspaceFolder);
    assert.equal(target.kind, "internal", href);
    if (target.kind !== "internal") continue;
    assert.equal(target.uri.scheme, documentUri.scheme, href);
    assert.equal(target.uri.authority, documentUri.authority, href);
    assert.equal(target.uri.fsPath, vscode.Uri.file(expectedPath).fsPath, href);
    await vscode.workspace.fs.stat(target.uri);
  }

  const questionTarget = classifyLinkNavigation(
    "./question%3Fguide.md",
    documentUri,
    workspaceFolder,
  );
  assert.equal(questionTarget.kind, "internal");
  if (questionTarget.kind === "internal") {
    const expectedQuestionUri = vscode.Uri.file(
      path.join(path.dirname(documentPath), "question?guide.md"),
    );
    assert.equal(questionTarget.uri.path, expectedQuestionUri.path);
    assert.equal(questionTarget.uri.query, "");
    assert.equal(questionTarget.uri.fragment, "");
  }

  const malformed = classifyLinkNavigation(
    "./broken%2",
    documentUri,
    workspaceFolder,
  );
  assert.deepEqual(malformed, {
    kind: "invalid",
    reason: "malformed",
  });

  const remoteDocument = vscode.Uri.parse(
    "vscode-remote://ssh-remote+dev/workspace/docs/manual.md",
  );
  const remoteWorkspace = {
    uri: vscode.Uri.parse("vscode-remote://ssh-remote+dev/workspace"),
    name: "remote",
    index: 0,
  } satisfies vscode.WorkspaceFolder;
  const remoteTarget = classifyLinkNavigation(
    "./design%20spec.pdf",
    remoteDocument,
    remoteWorkspace,
  );
  assert.equal(remoteTarget.kind, "internal");
  if (remoteTarget.kind === "internal") {
    assert.equal(remoteTarget.uri.scheme, "vscode-remote");
    assert.equal(remoteTarget.uri.authority, "ssh-remote+dev");
    assert.equal(remoteTarget.uri.path, "/workspace/docs/design spec.pdf");
  }
}

async function runWorkspaceFileSearchAcceptance(
  filePath: string,
): Promise<void> {
  const documentPath = path.join(path.dirname(filePath), "docs", "search.md");
  const documentDirectory = path.dirname(documentPath);
  const specsDirectory = path.join(path.dirname(documentDirectory), "specs");
  const assetsDirectory = path.join(documentDirectory, "assets");
  const excludedDirectory = path.join(
    path.dirname(documentDirectory),
    "excluded",
  );
  const emptyDirectory = path.join(documentDirectory, "empty");
  const emptyLogoDirectory = path.join(assetsDirectory, "logo");
  const excludedEmptyDirectory = path.join(excludedDirectory, "hidden-empty");
  await mkdir(documentDirectory, { recursive: true });
  await mkdir(specsDirectory, { recursive: true });
  await mkdir(assetsDirectory, { recursive: true });
  await mkdir(excludedDirectory, { recursive: true });
  await mkdir(emptyDirectory, { recursive: true });
  await mkdir(emptyLogoDirectory, { recursive: true });
  await mkdir(excludedEmptyDirectory, { recursive: true });
  await writeFile(documentPath, "# Search acceptance\n");
  await writeFile(path.join(documentDirectory, "hoge manual.pdf"), "pdf\n");
  await writeFile(path.join(specsDirectory, "design spec.pdf"), "pdf\n");
  await writeFile(path.join(documentDirectory, "c#-guide.md"), "guide\n");
  await writeFile(path.join(documentDirectory, "percent%guide.md"), "guide\n");
  await writeFile(path.join(excludedDirectory, "hidden.md"), "hidden\n");
  for (const extension of [
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".svg",
    ".avif",
    ".bmp",
  ])
    await writeFile(path.join(assetsDirectory, `logo${extension}`), "image\n");
  await writeFile(path.join(assetsDirectory, "notes.md"), "not image\n");

  const documentUri = vscode.Uri.file(documentPath);
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(documentUri);
  assert.ok(workspaceFolder, "the autocomplete document is in the workspace");
  const filesConfiguration = vscode.workspace.getConfiguration(
    "files",
    documentUri,
  );
  await filesConfiguration.update(
    "exclude",
    { "**/excluded/**": true },
    vscode.ConfigurationTarget.Workspace,
  );
  // Node created the fixtures outside the VS Code filesystem API. Wait for
  // the native provider to observe them before testing the bounded 150 ms
  // directory scan; cold provider activation is not the scan under test.
  const readinessStarted = performance.now();
  await vscode.workspace.fs.readDirectory(workspaceFolder.uri);
  const fixtureEntries = await vscode.workspace.fs.readDirectory(
    vscode.Uri.file(documentDirectory),
  );
  assert.ok(
    fixtureEntries.some(
      ([name, type]) =>
        name === "empty" && (type & vscode.FileType.Directory) !== 0,
    ),
    "the native filesystem provider observes the empty fixture directory",
  );
  console.log(
    `Native filesystem fixture readiness: ${(performance.now() - readinessStarted).toFixed(1)} ms`,
  );
  await verifyExternalFileInvalidation(documentUri, workspaceFolder);
  const search = new WorkspaceFileSearchHost();
  try {
    const linkCandidates = await search.searchFiles(
      documentUri,
      workspaceFolder,
      "hoge",
      "all",
    );
    assert.deepEqual(linkCandidates[0], {
      kind: "file",
      fileName: "hoge manual.pdf",
      directory: "docs/",
      relativePath: "./hoge%20manual.pdf",
    });

    const percentCandidates = await search.searchFiles(
      documentUri,
      workspaceFolder,
      "percent",
      "all",
    );
    assert.equal(percentCandidates[0]?.relativePath, "./percent%25guide.md");

    const parentCandidates = await search.searchFiles(
      documentUri,
      workspaceFolder,
      "../specs/design",
      "all",
    );
    assert.equal(
      parentCandidates[0]?.relativePath,
      "../specs/design%20spec.pdf",
    );

    const emptyDirectoryCandidates = await search.searchFiles(
      documentUri,
      workspaceFolder,
      "empty",
      "all",
    );
    assert.ok(
      emptyDirectoryCandidates.some(
        (candidate) =>
          candidate.kind === "directory" &&
          candidate.relativePath === "./empty/",
      ),
      "empty directories are available as link candidates",
    );
    const emptyDirectoryLink = classifyLinkNavigation(
      "./empty/",
      documentUri,
      workspaceFolder,
    );
    assert.equal(emptyDirectoryLink.kind, "internal");
    if (emptyDirectoryLink.kind === "internal") {
      const emptyDirectoryStat = await vscode.workspace.fs.stat(
        emptyDirectoryLink.uri,
      );
      assert.ok((emptyDirectoryStat.type & vscode.FileType.Directory) !== 0);
    }
    const hiddenEmptyDirectoryCandidates = await search.searchFiles(
      documentUri,
      workspaceFolder,
      "hidden-empty",
      "all",
    );
    assert.deepEqual(hiddenEmptyDirectoryCandidates, []);

    const imageCandidates = await search.searchFiles(
      documentUri,
      workspaceFolder,
      "logo",
      "image",
    );
    assert.equal(imageCandidates.length, 8);
    assert.ok(
      imageCandidates.every(
        (candidate) =>
          candidate.kind === "file" && isImageFileName(candidate.fileName),
      ),
    );
    assert.equal(
      imageCandidates.some((candidate) => candidate.fileName === "notes.md"),
      false,
    );

    const hiddenCandidates = await search.searchFiles(
      documentUri,
      workspaceFolder,
      "hidden",
      "all",
    );
    assert.deepEqual(hiddenCandidates, []);

    const generatedLink = linkCandidates[0];
    assert.ok(generatedLink, "a real workspace candidate is returned");
    const resolved = classifyLinkNavigation(
      generatedLink.relativePath,
      documentUri,
      workspaceFolder,
    );
    assert.equal(resolved.kind, "internal");
    if (resolved.kind === "internal") {
      assert.equal(
        resolved.uri.fsPath,
        vscode.Uri.file(path.join(documentDirectory, "hoge manual.pdf")).fsPath,
      );
      await vscode.workspace.fs.stat(resolved.uri);
    }

    const generatedPercentLink = percentCandidates[0];
    assert.ok(
      generatedPercentLink,
      "the percent filename candidate is returned",
    );
    const resolvedPercent = classifyLinkNavigation(
      generatedPercentLink.relativePath,
      documentUri,
      workspaceFolder,
    );
    assert.equal(resolvedPercent.kind, "internal");
    if (resolvedPercent.kind === "internal") {
      assert.equal(
        resolvedPercent.uri.fsPath,
        vscode.Uri.file(path.join(documentDirectory, "percent%guide.md"))
          .fsPath,
      );
      await vscode.workspace.fs.stat(resolvedPercent.uri);
    }
  } finally {
    search.dispose();
    await filesConfiguration.update(
      "exclude",
      undefined,
      vscode.ConfigurationTarget.Workspace,
    );
  }
}

/** The timed refresh is disabled, so only the native watcher can update it. */
async function verifyExternalFileInvalidation(
  documentUri: vscode.Uri,
  workspaceFolder: vscode.WorkspaceFolder,
): Promise<void> {
  const search = new WorkspaceFileSearchHost(Number.POSITIVE_INFINITY);
  const externalPath = path.join(
    path.dirname(documentUri.fsPath),
    "external-watch.md",
  );
  // VS Code drops a creation and deletion that land in one batch of native
  // events. Observe the creation itself before deleting, so each change is
  // delivered separately, and report the events if a refresh never happens.
  const events: string[] = [];
  const observer = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(workspaceFolder, "**/external-watch.md"),
  );
  observer.onDidCreate(() => events.push("create"));
  observer.onDidChange(() => events.push("change"));
  observer.onDidDelete(() => events.push("delete"));
  const waitForCandidate = async (expected: boolean): Promise<void> => {
    const deadline = performance.now() + 20_000;
    for (;;) {
      const candidates = await search.searchFiles(
        documentUri,
        workspaceFolder,
        "external-watch",
        "all",
      );
      if (candidates.length > 0 === expected) return;
      assert.ok(
        performance.now() < deadline,
        `an external file ${expected ? "creation" : "deletion"} refreshes the search (native events: ${events.join(", ") || "none"})`,
      );
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };
  try {
    await waitForCandidate(false);
    await writeFile(externalPath, "external\n");
    await waitForCandidate(true);
    await waitFor(
      () => events.includes("create"),
      "the native watcher to report the external file creation",
    );
    await rm(externalPath);
    await waitForCandidate(false);
  } finally {
    await rm(externalPath, { force: true });
    observer.dispose();
    search.dispose();
  }
}

async function runWorkspaceFileSearchHostBenchmark(
  filePath: string,
): Promise<void> {
  const documentUri = vscode.Uri.file(filePath);
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(documentUri);
  assert.ok(workspaceFolder, "the benchmark document is in the workspace");
  const samples = Math.max(
    20,
    Number.parseInt(process.env.MM_FILE_SEARCH_BENCHMARK_SAMPLES ?? "100", 10),
  );
  const timings = new Map<string, number>();
  const metrics: Array<{ id: string; unit: "ms"; samples: number[] }> = [];
  const imageSearch = new WorkspaceFileSearchHost();
  let linkSearch: WorkspaceFileSearchHost | undefined;
  let start = performance.now();
  try {
    start = performance.now();
    const firstImages = await imageSearch.searchFiles(
      documentUri,
      workspaceFolder,
      "logo",
      "image",
    );
    const firstImageMilliseconds = performance.now() - start;
    timings.set("First Image search (cold)", firstImageMilliseconds);
    assert.ok(firstImages.length > 0, "cold Image search returns image files");

    const imageSamples: number[] = [];
    for (let index = 0; index < samples; index += 1) {
      start = performance.now();
      const candidates = await imageSearch.searchFiles(
        documentUri,
        workspaceFolder,
        "logo",
        "image",
      );
      assert.ok(candidates.length > 0, "cached Image search has candidates");
      imageSamples.push(performance.now() - start);
    }
    timings.set(
      "Cached Image search (p50)",
      percentile(
        imageSamples.slice().sort((left, right) => left - right),
        0.5,
      ),
    );
    metrics.push(
      {
        id: "first Image search",
        unit: "ms",
        samples: [firstImageMilliseconds],
      },
      { id: "cached Image search", unit: "ms", samples: imageSamples },
    );

    linkSearch = new WorkspaceFileSearchHost();
    start = performance.now();
    const firstLinks = await linkSearch.searchFiles(
      documentUri,
      workspaceFolder,
      "empty",
      "all",
    );
    const firstLinkMilliseconds = performance.now() - start;
    timings.set("First Link search (cold)", firstLinkMilliseconds);
    assert.ok(
      firstLinks.some((candidate) => candidate.kind === "directory"),
      "cold Link search returns directory candidates",
    );

    const linkSamples: number[] = [];
    for (let index = 0; index < samples; index += 1) {
      start = performance.now();
      const candidates = await linkSearch.searchFiles(
        documentUri,
        workspaceFolder,
        "empty",
        "all",
      );
      assert.ok(candidates.length > 0, "cached Link search has candidates");
      linkSamples.push(performance.now() - start);
    }
    timings.set(
      "Cached Link search (p50)",
      percentile(
        linkSamples.slice().sort((left, right) => left - right),
        0.5,
      ),
    );
    metrics.push(
      {
        id: "first Link search",
        unit: "ms",
        samples: [firstLinkMilliseconds],
      },
      { id: "cached Link search", unit: "ms", samples: linkSamples },
    );
  } finally {
    imageSearch.dispose();
    linkSearch?.dispose();
  }

  const scanCapRoot = path.join(path.dirname(filePath), "benchmark-scan-cap");
  for (let index = 0; index < 600; index += 1)
    await mkdir(
      path.join(
        scanCapRoot,
        `benchmark-scan-cap-${String(index).padStart(3, "0")}`,
      ),
      { recursive: true },
    );

  let delayedDirectoryReads = 0;
  start = performance.now();
  const cappedScan = await scanWorkspaceDirectories(
    workspaceFolder,
    [],
    async (uri) => {
      delayedDirectoryReads += 1;
      await new Promise((resolve) => setTimeout(resolve, 50));
      return vscode.workspace.fs.readDirectory(uri);
    },
  );
  timings.set("Directory scan (150 ms cap)", performance.now() - start);
  assert.ok(cappedScan.directories.length > 0, "capped scan finds directories");
  assert.ok(
    delayedDirectoryReads >= 8,
    "the 150 ms scenario starts enough parallel directory reads",
  );

  console.log(
    "Real VS Code Extension Host file search timings (searchFiles calls)",
  );
  console.log(
    "Cold rows use new host instances; cached rows are p50 over " +
      samples +
      " queries.",
  );
  console.log(
    "The final row adds a 50 ms delay per readDirectory call to exercise the configured 150 ms cap.",
  );
  console.log("| scenario | elapsed ms |");
  console.log("| --- | ---: |");
  for (const [scenario, milliseconds] of timings)
    console.log(`| ${scenario} | ${milliseconds.toFixed(3)} |`);
  await reportBenchmark(
    "file-search-extension",
    { samples, vscode: vscode.version },
    metrics,
  );
}

function percentile(sorted: readonly number[], fraction: number): number {
  const index = (sorted.length - 1) * fraction;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower] ?? 0;
  const weight = index - lower;
  return (
    (sorted[lower] ?? 0) +
    ((sorted[upper] ?? 0) - (sorted[lower] ?? 0)) * weight
  );
}

async function runRequiredMarkdownFixtureAcceptance(api: {
  renderWithNativeMarkdown: (
    source: string,
    uri?: vscode.Uri,
  ) => Thenable<string>;
}): Promise<void> {
  assert.ok(
    FIXTURE_DIR,
    "MARKDOWN_MINT_FIXTURE_DIR must point at the required Markdown fixtures",
  );
  for (const [filename, heading] of REQUIRED_MARKDOWN_FIXTURES) {
    const fixturePath = path.join(FIXTURE_DIR, filename);
    const source = await readFile(fixturePath, "utf8");
    const html = await api.renderWithNativeMarkdown(
      source,
      vscode.Uri.file(fixturePath),
    );
    assert.ok(source.length > 0, `${filename} is not empty`);
    assert.match(html, /<h1\b[^>]*>/, `${filename} renders a heading`);
    assert.ok(
      html.includes(heading),
      `${filename} renders its document heading`,
    );
    assert.equal(
      await readFile(fixturePath, "utf8"),
      source,
      `${filename} remains unchanged after rendering`,
    );
  }
}

async function runCodeLensAcceptance(
  filePath: string,
  fileUri: vscode.Uri,
  extension: vscode.Extension<unknown>,
): Promise<void> {
  const activationEvents = extension.packageJSON.activationEvents;
  assert.ok(
    Array.isArray(activationEvents) &&
      activationEvents.includes("onLanguage:markdown"),
    "Markdown Mint declares onLanguage:markdown activation",
  );

  const markdownDocument = await vscode.workspace.openTextDocument(fileUri);
  const markdownEditor = await vscode.window.showTextDocument(
    markdownDocument,
    { preview: false },
  );
  assert.equal(markdownDocument.languageId, "markdown");
  const sourceViewColumn = markdownEditor.viewColumn;
  assert.ok(sourceViewColumn, "the Markdown source has a view column");
  assert.ok(
    vscode.window.tabGroups.activeTabGroup.activeTab?.input instanceof
      vscode.TabInputText,
    "the CodeLens starts in a standard text editor",
  );

  await waitFor(
    () => extension.isActive,
    "Markdown Mint to activate from onLanguage:markdown",
  );

  // A dirty untitled model can surface as a tab asynchronously after this
  // check, contaminating later assertions that profile changes preserve tabs.
  const plainPath = path.join(path.dirname(filePath), "plain-text.txt");
  await writeFile(plainPath, "Plain text has no Markdown Mint CodeLens.\n");
  const plainDocument = await vscode.workspace.openTextDocument(plainPath);
  assert.equal(plainDocument.languageId, "plaintext");
  assert.equal(
    (await codeLensesFor(plainDocument.uri)).length,
    0,
    "non-Markdown documents should not receive the CodeLens",
  );

  const siblingUri = vscode.Uri.file(
    path.join(path.dirname(filePath), "source-history.md"),
  );
  const siblingDocument = await vscode.workspace.openTextDocument(siblingUri);
  const siblingEditor = await vscode.window.showTextDocument(siblingDocument, {
    viewColumn: vscode.ViewColumn.Beside,
    preview: false,
  });
  const siblingViewColumn = siblingEditor.viewColumn;
  assert.ok(siblingViewColumn, "the sibling source has a view column");
  assert.notEqual(
    siblingViewColumn,
    sourceViewColumn,
    "the sibling source is in another editor group",
  );
  // showTextDocument can resolve before the Extension Host receives the
  // active-editor notification. Finish the sibling transition before
  // requesting the transition back to the original source editor.
  await waitFor(
    () =>
      vscode.window.tabGroups.activeTabGroup.viewColumn === siblingViewColumn &&
      vscode.window.activeTextEditor?.document.uri.toString() ===
        siblingUri.toString(),
    "the sibling source editor to be active",
  );

  const sourceEditor = await vscode.window.showTextDocument(markdownDocument, {
    viewColumn: sourceViewColumn,
    preview: false,
    preserveFocus: false,
  });
  // Give the text widget editor focus before testing CodeLens behavior.
  await vscode.commands.executeCommand(
    "workbench.action.focusActiveEditorGroup",
  );
  await waitFor(() => {
    const activeGroup = vscode.window.tabGroups.activeTabGroup;
    const activeInput = activeGroup.activeTab?.input;
    return (
      activeGroup.viewColumn === sourceViewColumn &&
      activeInput instanceof vscode.TabInputText &&
      activeInput.uri.toString() === fileUri.toString() &&
      vscode.window.activeTextEditor?.document.uri.toString() ===
        fileUri.toString()
    );
  }, "the Markdown source editor to be active");

  const sourceGroupBefore = vscode.window.tabGroups.all.find(
    (group) => group.viewColumn === sourceViewColumn,
  );
  assert.ok(sourceGroupBefore, "the source editor group is available");
  const sourceTabBefore = sourceGroupBefore.activeTab;
  assert.ok(sourceTabBefore, "the source tab is active");
  const sourceTabIndexBefore = sourceGroupBefore.tabs.indexOf(sourceTabBefore);
  assert.ok(sourceTabIndexBefore >= 0, "the source tab has a stable index");
  const sourceTabCountBefore = sourceGroupBefore.tabs.length;
  const groupShapeBefore = vscode.window.tabGroups.all.map((group) => ({
    viewColumn: group.viewColumn,
    tabCount: group.tabs.length,
  }));
  const siblingGroupBefore = vscode.window.tabGroups.all.find(
    (group) => group.viewColumn === siblingViewColumn,
  );
  assert.ok(siblingGroupBefore, "the sibling editor group is available");
  const siblingTabCountBefore = siblingGroupBefore.tabs.length;
  const diskBefore = await readFile(filePath, "utf8");
  const original = markdownDocument.getText();
  const dirtyText =
    original +
    documentLineEnding(markdownDocument) +
    "<!-- CodeLens dirty buffer -->" +
    documentLineEnding(markdownDocument);

  assert.equal(
    await sourceEditor.edit((builder) => {
      builder.replace(fullDocumentRange(markdownDocument), dirtyText);
    }),
    true,
    "the dirty Markdown edit should apply",
  );
  await waitFor(
    () => markdownDocument.getText() === dirtyText && markdownDocument.isDirty,
    "the dirty Markdown source buffer",
  );

  const lenses = await codeLensesFor(fileUri);
  assert.equal(lenses.length, 1, "Markdown has one CodeLens");
  const lens = lenses.at(0);
  assert.ok(lens, "the Markdown CodeLens is returned");
  assert.ok(lens.command, "the Markdown CodeLens has a command");
  assert.equal(lens.command.title, OPEN_IN_MINT_TITLE);
  assert.equal(lens.command.command, OPEN_IN_MINT_COMMAND);
  assert.ok(
    lens.range.isEqual(new vscode.Range(0, 0, 0, 0)),
    "the CodeLens range is the first line above the document",
  );

  // Releases without this command cannot replace a dirty tab in place, so the
  // text tab stays open immediately before the Markdown Mint tab.
  const extraTabs = (await vscode.commands.getCommands(true)).includes(
    "reopenActiveEditorWith",
  )
    ? 0
    : 1;
  console.log(
    `VS Code ${vscode.version}: CodeLens ${extraTabs === 0 ? "replaces the text tab" : "keeps a dirty text tab"}`,
  );
  await vscode.commands.executeCommand(
    lens.command.command,
    ...(lens.command.arguments ?? []),
  );
  await waitFor(() => {
    const group = vscode.window.tabGroups.activeTabGroup;
    const input = group.activeTab?.input;
    return (
      group.viewColumn === sourceViewColumn &&
      input instanceof vscode.TabInputCustom &&
      input.viewType === VIEW_TYPE &&
      input.uri.toString() === fileUri.toString()
    );
  }, "the existing source tab to switch to Markdown Mint");

  const sourceGroupAfter = vscode.window.tabGroups.all.find(
    (group) => group.viewColumn === sourceViewColumn,
  );
  assert.ok(sourceGroupAfter, "the source editor group remains available");
  assert.equal(sourceGroupAfter.tabs.length, sourceTabCountBefore + extraTabs);
  const activeTabAfter = sourceGroupAfter.activeTab;
  assert.ok(activeTabAfter, "the switched tab is active");
  assert.equal(
    sourceGroupAfter.tabs.indexOf(activeTabAfter),
    sourceTabIndexBefore + extraTabs,
    "the Markdown Mint editor keeps the source tab index",
  );
  assert.deepEqual(
    vscode.window.tabGroups.all.map((group) => ({
      viewColumn: group.viewColumn,
      tabCount: group.tabs.length,
    })),
    groupShapeBefore.map((group) =>
      group.viewColumn === sourceViewColumn
        ? { ...group, tabCount: group.tabCount + extraTabs }
        : group,
    ),
    "switching editors does not add an unexpected tab or editor group",
  );

  const siblingGroupAfter = vscode.window.tabGroups.all.find(
    (group) => group.viewColumn === siblingViewColumn,
  );
  assert.ok(siblingGroupAfter, "the sibling editor group remains available");
  assert.equal(siblingGroupAfter.tabs.length, siblingTabCountBefore);
  assert.ok(
    siblingGroupAfter.tabs.some((tab) => {
      const input = tab.input;
      return (
        input instanceof vscode.TabInputText &&
        input.uri.toString() === siblingUri.toString()
      );
    }),
    "the text sibling in the other group remains open",
  );

  assert.equal(markdownDocument.getText(), dirtyText);
  assert.equal(markdownDocument.isDirty, true);
  assert.equal(await readFile(filePath, "utf8"), diskBefore);

  assert.equal(
    (await codeLensesFor(fileUri)).length,
    0,
    "the custom editor should not receive the CodeLens",
  );

  const diffUri = vscode.Uri.file(
    path.join(path.dirname(filePath), "ignored.md"),
  );
  await vscode.commands.executeCommand(
    "vscode.diff",
    fileUri,
    diffUri,
    "Markdown Mint CodeLens acceptance diff",
  );
  await waitFor(
    () =>
      vscode.window.tabGroups.activeTabGroup.activeTab?.input instanceof
      vscode.TabInputTextDiff,
    "the Markdown diff editor to open",
  );
  assert.equal(
    (await codeLensesFor(fileUri)).length,
    0,
    "the diff editor should not receive the CodeLens",
  );

  await vscode.commands.executeCommand("workbench.action.closeActiveEditor");
  await vscode.window.showTextDocument(markdownDocument, {
    viewColumn: sourceViewColumn,
    preview: false,
  });
  await vscode.commands.executeCommand(
    "workbench.action.focusActiveEditorGroup",
  );
  await waitFor(
    () => vscode.window.activeTextEditor?.document === markdownDocument,
    "the source editor to regain focus after the diff",
  );
  // Restore the isolated fixture explicitly. Native source/custom-editor
  // Undo/Redo is asserted separately; cleanup must not target the diff
  // widget's own undo context after it has been closed.
  await vscode.commands.executeCommand(
    "workbench.action.files.revert",
    fileUri,
  );
  await waitFor(
    () => markdownDocument.getText() === original && !markdownDocument.isDirty,
    "the Markdown source buffer cleanup",
  );
  await vscode.commands.executeCommand(OPEN_IN_MINT_COMMAND, fileUri);
  await waitFor(() => {
    const group = vscode.window.tabGroups.activeTabGroup;
    const input = group.activeTab?.input;
    return (
      group.viewColumn === sourceViewColumn &&
      input instanceof vscode.TabInputCustom &&
      input.viewType === VIEW_TYPE &&
      input.uri.toString() === fileUri.toString() &&
      !group.tabs.some(
        (tab) =>
          tab.input instanceof vscode.TabInputText &&
          tab.input.uri.toString() === fileUri.toString(),
      )
    );
  }, "Markdown Mint to supersede a clean source tab");
  assert.equal(markdownDocument.getText(), original);
  await vscode.commands.executeCommand("workbench.action.closeAllEditors");
}

function documentLineEnding(document: vscode.TextDocument): string {
  return document.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
}

async function codeLensesFor(uri: vscode.Uri): Promise<vscode.CodeLens[]> {
  return (
    (await vscode.commands.executeCommand<vscode.CodeLens[]>(
      "vscode.executeCodeLensProvider",
      uri,
    )) ?? []
  );
}

function fullDocumentRange(document: vscode.TextDocument): vscode.Range {
  return new vscode.Range(
    document.positionAt(0),
    document.positionAt(document.getText().length),
  );
}

function extractHtml(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const html = (value as { html?: unknown }).html;
    if (typeof html === "string") return html;
  }
  return "";
}

async function waitFor(
  predicate: () => boolean,
  description: string,
  timeoutMs = 10_000,
): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started >= timeoutMs) {
      const group = vscode.window.tabGroups.activeTabGroup;
      throw new Error(
        `Timed out waiting for ${description}. ` +
          JSON.stringify({
            activeDocument:
              vscode.window.activeTextEditor?.document.uri.toString(),
            activeDocumentDirty:
              vscode.window.activeTextEditor?.document.isDirty,
            activeDocumentEol: vscode.window.activeTextEditor?.document.eol,
            activeGroup: group.viewColumn,
            activeTab: group.activeTab?.label,
            activeInput: group.activeTab?.input?.constructor.name,
            windowFocused: vscode.window.state.focused,
            visibleEditors: vscode.window.visibleTextEditors.map((editor) => ({
              uri: editor.document.uri.toString(),
              column: editor.viewColumn,
            })),
          }),
      );
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
  }
}
