import { describe, expect, it, vi } from "vitest";
import MarkdownIt from "markdown-it";
import { isHostMessage, type HostMessage } from "../../src/shared/protocol";
import type { AiSuggestionsEnvironment } from "../../src/extension/aiSuggestions";
import { LanguageModelSuggestions } from "../../src/extension/languageModelSuggestions";

const vscode = vi.hoisted(() => {
  type Listener = (...args: never[]) => void;
  function normalizePath(value: string): string {
    const absolute = value.startsWith("/");
    const segments: string[] = [];
    for (const segment of value.split("/")) {
      if (!segment || segment === ".") continue;
      if (segment === ".." && segments.length > 0 && segments.at(-1) !== "..") {
        segments.pop();
      } else if (segment !== ".." || !absolute) {
        segments.push(segment);
      }
    }
    const normalized = segments.join("/");
    return absolute ? `/${normalized}` : normalized;
  }
  class Disposable {
    public constructor(
      public readonly disposeHandler: () => void = () => undefined,
    ) {}
    public dispose(): void {
      this.disposeHandler();
    }
  }
  class Uri {
    public readonly scheme: string;
    public readonly authority: string;
    public readonly fsPath: string;
    public readonly path: string;
    public readonly query: string;
    public readonly fragment: string;
    private constructor(
      value: string,
      components?: {
        scheme: string;
        authority: string;
        path: string;
        query: string;
        fragment: string;
      },
    ) {
      if (components) {
        this.scheme = components.scheme;
        this.authority = components.authority;
        this.path = normalizePath(
          components.path || (components.scheme === "file" ? "/" : ""),
        );
        this.query = components.query;
        this.fragment = components.fragment;
        this.fsPath = this.path;
        return;
      }
      const schemeMatch = value.match(/^([a-z][a-z0-9+.-]*):/i);
      this.scheme = schemeMatch?.[1] ?? "file";
      const rest = schemeMatch ? value.slice(schemeMatch[0].length) : value;
      const hash = rest.indexOf("#");
      const withoutFragment = hash < 0 ? rest : rest.slice(0, hash);
      this.fragment = hash < 0 ? "" : rest.slice(hash + 1);
      const query = withoutFragment.indexOf("?");
      const resource =
        query < 0 ? withoutFragment : withoutFragment.slice(0, query);
      this.query = query < 0 ? "" : withoutFragment.slice(query + 1);
      const authorityMatch = resource.match(/^\/\/([^/]*)(\/.*)?$/);
      this.authority = authorityMatch?.[1] ?? "";
      const resourcePath = authorityMatch
        ? (authorityMatch[2] ?? "/")
        : resource;
      this.path = normalizePath(
        this.scheme === "file" && this.authority
          ? `//${this.authority}${resourcePath}`
          : resourcePath || (this.scheme === "file" ? "/" : ""),
      );
      this.fsPath = this.scheme === "file" ? this.path : this.path;
    }
    public static file(value: string): Uri {
      return new Uri(`file://${value}`);
    }
    public static parse(value: string): Uri {
      return new Uri(value);
    }
    public static joinPath(base: Uri, ...parts: string[]): Uri {
      return Uri.fromComponents(
        base.scheme,
        base.authority,
        normalizePath([base.path, ...parts].join("/")),
        base.query,
        base.fragment,
      );
    }
    public static fromComponents(
      scheme: string,
      authority: string,
      path: string,
      query: string,
      fragment: string,
    ): Uri {
      return new Uri("", { scheme, authority, path, query, fragment });
    }
    public with(options: {
      scheme?: string;
      authority?: string;
      path?: string;
      query?: string;
      fragment?: string;
    }): Uri {
      return Uri.fromComponents(
        options.scheme ?? this.scheme,
        options.authority ?? this.authority,
        options.path ?? this.path,
        options.query ?? this.query,
        options.fragment ?? this.fragment,
      );
    }
    public toString(): string {
      const authorityPart = this.authority ? `//${this.authority}` : "";
      const pathPart =
        authorityPart && !this.path.startsWith("/")
          ? `/${this.path}`
          : this.path;
      return `${this.scheme}:${
        this.scheme === "file" && !authorityPart ? "//" : authorityPart
      }${pathPart}${
        this.query ? `?${this.query}` : ""
      }${this.fragment ? `#${this.fragment}` : ""}`;
    }
  }
  class RelativePattern {
    public constructor(
      public readonly base: unknown,
      public readonly pattern: string,
    ) {}
  }
  class Position {
    public constructor(
      public readonly line: number,
      public readonly character: number,
    ) {}
  }
  class Range {
    public constructor(
      public readonly start: Position,
      public readonly end: Position,
    ) {}
  }
  class TextEdit {
    private constructor(
      public readonly range: Range,
      public readonly text: string,
    ) {}
    public static replace(range: Range, text: string): TextEdit {
      return new TextEdit(range, text);
    }
    public static setEndOfLine(_eol: number): TextEdit {
      return new TextEdit(
        new Range(new Position(0, 0), new Position(0, 0)),
        "",
      );
    }
  }
  class WorkspaceEdit {
    public readonly entries: Array<{ uri: Uri; range: Range; text: string }> =
      [];
    public replace(uri: Uri, range: Range, text: string): void {
      this.entries.push({ uri, range, text });
    }
    public set(uri: Uri, edits: readonly TextEdit[]): void {
      for (const edit of edits) {
        if (edit.text.length > 0) this.replace(uri, edit.range, edit.text);
      }
    }
  }
  class TextDocument {
    public languageId = "markdown";
    public isDirty = false;
    public eol = 1;
    public constructor(
      public readonly uri: Uri,
      private text: string,
      public version = 1,
      public readonly fileName = uri.fsPath,
    ) {}
    public getText(): string {
      return this.text;
    }
    public positionAt(offset: number): Position {
      const prefix = this.text.slice(0, offset);
      const lines = prefix.split(/\r?\n/);
      return new Position(lines.length - 1, lines.at(-1)?.length ?? 0);
    }
    public replaceText(value: string): void {
      this.text = value;
      this.version += 1;
      this.isDirty = true;
    }
    public async save(): Promise<boolean> {
      this.isDirty = false;
      return true;
    }
    public reset(value: string, nextVersion = 1): void {
      this.text = value;
      this.version = nextVersion;
      this.isDirty = false;
    }
  }
  type TextDocumentChangeEvent = {
    document: TextDocument;
    reason?: number;
    contentChanges: readonly unknown[];
  };
  class Webview {
    public cspSource = "https://webview.test";
    public options: unknown;
    public html = "";
    public readonly messages: unknown[] = [];
    private listener: ((value: unknown) => void) | undefined;
    public onDidReceiveMessage(listener: (value: unknown) => void): Disposable {
      this.listener = listener;
      return new Disposable(() => {
        this.listener = undefined;
      });
    }
    public asWebviewUri(uri: Uri): Uri {
      return uri;
    }
    public async postMessage(value: unknown): Promise<boolean> {
      this.messages.push(value);
      return true;
    }
    public receive(value: unknown): void {
      this.listener?.(value);
    }
  }
  class WebviewPanel {
    public readonly webview = new Webview();
    public active = true;
    public viewColumn = 2;
    private disposeListener: Listener | undefined;
    private readonly viewStateListeners: Array<() => void> = [];
    public onDidChangeViewState(listener: () => void): Disposable {
      this.viewStateListeners.push(listener);
      return new Disposable(() => {
        const index = this.viewStateListeners.indexOf(listener);
        if (index >= 0) this.viewStateListeners.splice(index, 1);
      });
    }
    public setActive(active: boolean): void {
      this.active = active;
      for (const listener of this.viewStateListeners) listener();
    }
    public onDidDispose(listener: Listener): Disposable {
      this.disposeListener = listener;
      return new Disposable(() => {
        this.disposeListener = undefined;
      });
    }
    public reveal(): void {
      this.active = true;
    }
    public dispose(): void {
      this.disposeListener?.();
    }
  }

  const documentUri = Uri.file("/workspace/docs/manual.md");
  const document = new TextDocument(documentUri, "# Original");
  const documents = new Map<string, TextDocument>([
    [document.uri.toString(), document],
  ]);
  let workspaceFolder: { uri: Uri; name: string; index: number } | undefined;
  const textDocumentListeners: Array<(event: TextDocumentChangeEvent) => void> =
    [];
  const closeDocumentListeners: Array<(value: TextDocument) => void> = [];
  const saveListeners: Array<
    (event: {
      document: TextDocument;
      waitUntil(value: Promise<unknown>): void;
    }) => void
  > = [];
  const didSaveListeners: Array<(value: TextDocument) => void> = [];
  const configurationListeners: Array<
    (event: {
      affectsConfiguration(section: string, uri: Uri): boolean;
    }) => void
  > = [];
  const createFileListeners: Array<() => void> = [];
  const deleteFileListeners: Array<() => void> = [];
  const renameFileListeners: Array<() => void> = [];
  const activeEditorListeners: Array<
    (editor: { document: TextDocument } | undefined) => void
  > = [];
  const workspaceState = {
    formatOnSave: false,
    profile: "github" as string,
    prettierOptions: {} as Record<string, unknown>,
  };
  const previousTexts: string[] = [];
  const redoTexts: string[] = [];
  let applyEditMode: "success" | "false" | "reject" | "reject-after-change" =
    "success";
  let applyEditGate: Promise<void> | undefined;
  let releaseApplyEditGate: (() => void) | undefined;
  let historyCommandGate: Promise<void> | undefined;
  let releaseHistoryCommandGate: (() => void) | undefined;
  let openTextDocumentError: Error | undefined;
  const panel = new WebviewPanel();
  const outputLines: string[] = [];
  let saveDialogResult: Uri | undefined;
  let showErrorAction: string | undefined;
  const saveDialogCalls: unknown[] = [];
  const exportWrites: Array<{ uri: Uri; contents: Uint8Array }> = [];
  const userNotifications: Array<{
    level: "info" | "warning" | "error";
    message: string;
  }> = [];
  const existingFiles = new Set([
    "/workspace/docs/guide.md",
    "/workspace/docs/hoge manual.pdf",
    "/workspace/docs/design spec.pdf",
    "/workspace/docs/c#-guide.md",
    "/workspace/docs/question?guide.md",
    "/workspace/README.md",
    "/workspace/root.md",
    "/workspace/second/root.md",
    "/workspace-b/docs/hoge manual.pdf",
    "/workspace/.git/ignored.md",
    "/workspace/node_modules/ignored.md",
    "/workspace/docs/theme",
  ]);
  const initialFiles = [...existingFiles];
  const initialDirectories = [
    "/workspace/docs",
    "/workspace/docs/empty",
    "/workspace/docs/folder",
    "/workspace/docs/theme",
    "/workspace/design",
    "/workspace/empty",
    "/workspace/.git",
    "/workspace/node_modules",
    "/workspace/hidden-empty",
    "/remote/workspace/docs/folder",
  ];
  const existingDirectories = new Set(initialDirectories);
  const fileExcludes: Record<string, boolean | { when?: string }> = {};
  const statErrors = new Map<string, string>();
  const findFilesCalls: Array<{ include: unknown; exclude: unknown }> = [];
  const readDirectoryCalls: string[] = [];
  let readDirectoryDelayMs = 0;
  const openExternalCalls: Uri[] = [];
  let openExternalResult = true;
  let openExternalError: Error | undefined;
  const configurationUpdates: Array<{
    section: string;
    key: string;
    value: unknown;
    target: number;
  }> = [];
  const window = {
    activeTextEditor: { document },
    onDidChangeActiveTextEditor(
      listener: (editor: { document: TextDocument } | undefined) => void,
    ): Disposable {
      activeEditorListeners.push(listener);
      return new Disposable(() => {
        const index = activeEditorListeners.indexOf(listener);
        if (index >= 0) activeEditorListeners.splice(index, 1);
      });
    },
    async showTextDocument(
      value: TextDocument,
    ): Promise<{ document: TextDocument }> {
      window.activeTextEditor = { document: value };
      return { document: value };
    },
    createWebviewPanel(): WebviewPanel {
      return new WebviewPanel();
    },
    async showInformationMessage(
      message?: string,
    ): Promise<string | undefined> {
      if (message) userNotifications.push({ level: "info", message });
      return undefined;
    },
    async showWarningMessage(message: string): Promise<string | undefined> {
      userNotifications.push({ level: "warning", message });
      return undefined;
    },
    async showErrorMessage(
      message: string,
      ..._items: unknown[]
    ): Promise<string | undefined> {
      userNotifications.push({ level: "error", message });
      return showErrorAction;
    },
    async showSaveDialog(options: unknown): Promise<Uri | undefined> {
      saveDialogCalls.push(options);
      return saveDialogResult;
    },
    async withProgress<T>(
      _options: unknown,
      task: (
        progress: { report(value: unknown): void },
        token: {
          isCancellationRequested: boolean;
          onCancellationRequested(listener: () => void): Disposable;
        },
      ) => Promise<T>,
    ): Promise<T> {
      return task(
        { report: () => undefined },
        {
          isCancellationRequested: false,
          onCancellationRequested: () => new Disposable(),
        },
      );
    },
    createOutputChannel(name: string): {
      name: string;
      appendLine(value: string): void;
      dispose(): void;
    } {
      return {
        name,
        appendLine(value: string): void {
          outputLines.push(value);
        },
        dispose(): void {
          return undefined;
        },
      };
    },
    setStatusBarMessage(): Disposable {
      return new Disposable();
    },
    createStatusBarItem: vi.fn(() => ({
      name: "",
      command: "",
      text: "",
      tooltip: "",
      hide: vi.fn(),
      show: vi.fn(),
      dispose: vi.fn(),
    })),
    registerCustomEditorProvider(): Disposable {
      return new Disposable();
    },
    tabGroups: {
      activeTabGroup: {
        viewColumn: 2,
      },
    },
  };
  const workspace = {
    isTrusted: true,
    fs: {
      async readFile(uri: Uri): Promise<Uint8Array> {
        if (uri.fsPath === "/extension/media/document.css")
          return new TextEncoder().encode(".markdown-body { color: #1f2328; }");
        if (uri.fsPath === "/extension/media/export.css")
          return new TextEncoder().encode(":root { color-scheme: light; }");
        if (uri.fsPath === "/extension/dist/katex/katex.css")
          return new TextEncoder().encode(
            "@font-face{src:url(fonts/KaTeX_Main-Regular.woff2);}",
          );
        if (
          uri.fsPath === "/extension/dist/katex/fonts/KaTeX_Main-Regular.woff2"
        )
          return new TextEncoder().encode("font-data");
        throw new Error("test file does not exist");
      },
      async writeFile(uri: Uri, contents: Uint8Array): Promise<void> {
        exportWrites.push({ uri, contents });
      },
      async createDirectory(): Promise<void> {},
      async delete(uri: Uri): Promise<void> {
        if (!existingFiles.delete(uri.fsPath))
          throw Object.assign(new Error("missing"), { code: "FileNotFound" });
      },
      async rename(_source: Uri, target: Uri): Promise<void> {
        if (existingFiles.has(target.fsPath))
          throw Object.assign(new Error("exists"), { code: "FileExists" });
        existingFiles.add(target.fsPath);
      },
      async stat(uri: Uri): Promise<unknown> {
        const errorCode = statErrors.get(uri.fsPath);
        if (errorCode) {
          const error = new Error(`test filesystem error: ${errorCode}`);
          Object.assign(error, { code: errorCode });
          throw error;
        }
        if (
          !existingFiles.has(uri.fsPath) &&
          !existingDirectories.has(uri.fsPath)
        ) {
          const error = new Error(`test file does not exist: ${uri.fsPath}`);
          Object.assign(error, { code: "FileNotFound" });
          throw error;
        }
        return {
          type: existingDirectories.has(uri.fsPath) ? 2 : 1,
          ctime: 0,
          mtime: 0,
          size: 0,
        };
      },
      async readDirectory(uri: Uri): Promise<[string, number][]> {
        readDirectoryCalls.push(uri.fsPath);
        if (readDirectoryDelayMs > 0)
          await new Promise((resolve) =>
            setTimeout(resolve, readDirectoryDelayMs),
          );
        const parent = uri.fsPath.replace(/\/$/, "");
        const children = new Map<string, number>();
        for (const path of [...existingFiles, ...existingDirectories]) {
          if (!path.startsWith(`${parent}/`)) continue;
          const remainder = path.slice(parent.length + 1);
          const slash = remainder.indexOf("/");
          const name = slash < 0 ? remainder : remainder.slice(0, slash);
          if (name)
            children.set(
              name,
              slash >= 0 || existingDirectories.has(`${parent}/${name}`)
                ? 2
                : 1,
            );
        }
        return [...children.entries()];
      },
    },
    textDocuments: [document],
    onDidChangeTextDocument(
      listener: (event: TextDocumentChangeEvent) => void,
    ): Disposable {
      textDocumentListeners.push(listener);
      return new Disposable(() => {
        const index = textDocumentListeners.indexOf(listener);
        if (index >= 0) textDocumentListeners.splice(index, 1);
      });
    },
    onDidCloseTextDocument(
      listener: (value: TextDocument) => void,
    ): Disposable {
      closeDocumentListeners.push(listener);
      return new Disposable(() => {
        const index = closeDocumentListeners.indexOf(listener);
        if (index >= 0) closeDocumentListeners.splice(index, 1);
      });
    },
    onWillSaveTextDocument(
      listener: (event: {
        document: TextDocument;
        waitUntil(value: Promise<unknown>): void;
      }) => void,
    ): Disposable {
      saveListeners.push(listener);
      return new Disposable(() => {
        const index = saveListeners.indexOf(listener);
        if (index >= 0) saveListeners.splice(index, 1);
      });
    },
    onDidSaveTextDocument(listener: (value: TextDocument) => void): Disposable {
      didSaveListeners.push(listener);
      return new Disposable(() => {
        const index = didSaveListeners.indexOf(listener);
        if (index >= 0) didSaveListeners.splice(index, 1);
      });
    },
    onDidChangeConfiguration(
      listener: (event: {
        affectsConfiguration(section: string, uri: Uri): boolean;
      }) => void,
    ): Disposable {
      configurationListeners.push(listener);
      return new Disposable(() => {
        const index = configurationListeners.indexOf(listener);
        if (index >= 0) configurationListeners.splice(index, 1);
      });
    },
    onDidCreateFiles(listener: () => void): Disposable {
      createFileListeners.push(listener);
      return new Disposable(() => {
        const index = createFileListeners.indexOf(listener);
        if (index >= 0) createFileListeners.splice(index, 1);
      });
    },
    onDidDeleteFiles(listener: () => void): Disposable {
      deleteFileListeners.push(listener);
      return new Disposable(() => {
        const index = deleteFileListeners.indexOf(listener);
        if (index >= 0) deleteFileListeners.splice(index, 1);
      });
    },
    onDidRenameFiles(listener: () => void): Disposable {
      renameFileListeners.push(listener);
      return new Disposable(() => {
        const index = renameFileListeners.indexOf(listener);
        if (index >= 0) renameFileListeners.splice(index, 1);
      });
    },
    async openTextDocument(
      value: Uri | { content: string; language: string },
    ): Promise<TextDocument> {
      if (value instanceof Uri && openTextDocumentError)
        throw openTextDocumentError;
      if (value instanceof Uri) {
        const existing = documents.get(value.toString());
        if (!existing) throw new Error(`test document is not open: ${value}`);
        return existing;
      }
      const draft = new TextDocument(
        Uri.parse("untitled:recovery.md"),
        value.content,
        1,
        "recovery.md",
      );
      documents.set(draft.uri.toString(), draft);
      workspace.textDocuments.push(draft);
      return draft;
    },
    async applyEdit(edit: WorkspaceEdit): Promise<boolean> {
      if (applyEditGate) await applyEditGate;
      if (applyEditMode === "false") return false;
      if (applyEditMode === "reject") throw new Error("injected apply failure");
      for (const entry of edit.entries) {
        previousTexts.push(document.getText());
        const lines = document.getText().split(/\r?\n/);
        const offsetAt = (position: Position): number => {
          let offset = 0;
          for (let index = 0; index < position.line; index += 1) {
            offset += (lines[index]?.length ?? 0) + 1;
          }
          return offset + position.character;
        };
        const before = document.getText();
        const start = offsetAt(entry.range.start);
        const end = offsetAt(entry.range.end);
        document.replaceText(
          before.slice(0, start) + entry.text + before.slice(end),
        );
      }
      redoTexts.length = 0;
      for (const listener of textDocumentListeners)
        listener({ document, contentChanges: [{}] });
      if (applyEditMode === "reject-after-change")
        throw new Error("injected apply failure after change");
      return true;
    },
    getConfiguration(section: string): {
      get<T>(key: string, fallback?: T): T;
      inspect<T>(key: string):
        | {
            workspaceFolderValue?: T;
          }
        | undefined;
      update<T>(key: string, value: T, target: number): Promise<void>;
    } {
      return {
        get<T>(key: string, fallback?: T): T {
          const value =
            section === "markdownMint"
              ? workspaceState[key as keyof typeof workspaceState]
              : section === "files" && key === "exclude"
                ? fileExcludes
                : undefined;
          return (value === undefined ? fallback : value) as T;
        },
        inspect<T>(key: string): { workspaceFolderValue?: T } | undefined {
          if (section !== "markdownMint" || key !== "prettierOptions")
            return undefined;
          return { workspaceFolderValue: workspaceState.prettierOptions as T };
        },
        async update<T>(key: string, value: T, target: number): Promise<void> {
          configurationUpdates.push({ section, key, value, target });
          if (section === "markdownMint" && key === "profile") {
            workspaceState.profile = String(value);
          }
        },
      };
    },
    getWorkspaceFolder():
      { uri: Uri; name: string; index: number } | undefined {
      return workspaceFolder;
    },
    findFiles(include: unknown, exclude?: unknown): Promise<Uri[]> {
      findFilesCalls.push({ include, exclude });
      return Promise.resolve(
        [...existingFiles].map((filePath) =>
          workspaceFolder && workspaceFolder.uri.scheme !== "file"
            ? Uri.fromComponents(
                workspaceFolder.uri.scheme,
                workspaceFolder.uri.authority,
                filePath,
                "",
                "",
              )
            : Uri.file(filePath),
        ),
      );
    },
  };
  const TextDocumentChangeReason = { Undo: 1, Redo: 2 } as const;
  const commandCalls: Array<{
    command: string;
    args: readonly unknown[];
  }> = [];
  let openWithError: Error | undefined;
  const commands = {
    async executeCommand(
      command: string,
      ...args: unknown[]
    ): Promise<unknown> {
      commandCalls.push({ command, args });
      if (command === "vscode.openWith" && openWithError) {
        throw openWithError;
      }
      if ((command === "undo" || command === "redo") && historyCommandGate)
        await historyCommandGate;
      if (command === "undo" && previousTexts.length) {
        redoTexts.push(document.getText());
        document.replaceText(previousTexts.pop() ?? document.getText());
        for (const listener of textDocumentListeners)
          listener({
            document,
            reason: TextDocumentChangeReason.Undo,
            contentChanges: [{}],
          });
      } else if (command === "redo" && redoTexts.length) {
        previousTexts.push(document.getText());
        document.replaceText(redoTexts.pop() ?? document.getText());
        for (const listener of textDocumentListeners)
          listener({
            document,
            reason: TextDocumentChangeReason.Redo,
            contentChanges: [{}],
          });
      }
      return undefined;
    },
    registerCommand(): Disposable {
      return new Disposable();
    },
  };
  const env = {
    uiKind: 1,
    remoteName: undefined,
    async openExternal(uri: Uri): Promise<boolean> {
      openExternalCalls.push(uri);
      if (openExternalError) throw openExternalError;
      return openExternalResult;
    },
  };
  const languages = {
    registerDocumentFormattingEditProvider(): Disposable {
      return new Disposable();
    },
  };
  const emitDocumentChange = (
    value: TextDocument,
    options: { reason?: number; contentChanges?: readonly unknown[] } = {},
  ): void => {
    for (const listener of textDocumentListeners)
      listener({
        document: value,
        contentChanges: options.contentChanges ?? [{}],
        ...(options.reason === undefined ? {} : { reason: options.reason }),
      });
  };
  const createDocument = (
    filePath: string,
    text = "# Original",
  ): TextDocument => {
    const value = new TextDocument(Uri.file(filePath), text);
    documents.set(value.uri.toString(), value);
    workspace.textDocuments.push(value);
    return value;
  };
  const closeDocument = (value: TextDocument): void => {
    const index = workspace.textDocuments.indexOf(value);
    if (index >= 0) workspace.textDocuments.splice(index, 1);
    for (const listener of closeDocumentListeners) listener(value);
  };
  const reopenDocument = (
    filePath: string,
    text = "# Reopened",
    version = 1,
  ): TextDocument => {
    const uri = Uri.file(filePath);
    const value = new TextDocument(uri, text, version);
    documents.set(uri.toString(), value);
    workspace.textDocuments.push(value);
    return value;
  };
  const emitExternal = (value: string): void => {
    document.replaceText(value);
    emitDocumentChange(document);
  };
  const emitDirtyState = (): void => {
    document.isDirty = !document.isDirty;
    for (const listener of textDocumentListeners)
      listener({ document, contentChanges: [] });
  };
  const emitEolChange = (): void => {
    document.eol = document.eol === 1 ? 2 : 1;
    for (const listener of textDocumentListeners)
      listener({ document, contentChanges: [] });
  };
  const emitTextChangeWithoutChanges = (value: string): void => {
    document.replaceText(value);
    for (const listener of textDocumentListeners)
      listener({ document, contentChanges: [] });
  };
  const emitNativeHistory = (reason: number, value: string): void => {
    document.replaceText(value);
    emitDocumentChange(document, { reason });
  };
  const emitConfiguration = (section: string): void => {
    for (const listener of configurationListeners)
      listener({
        affectsConfiguration(candidate: string): boolean {
          return candidate === section;
        },
      });
  };
  const emitDidSave = (value: TextDocument = document): void => {
    value.isDirty = false;
    for (const listener of [...didSaveListeners]) listener(value);
  };
  const runSave = async (): Promise<unknown> => {
    let result: unknown;
    for (const listener of saveListeners)
      listener({
        document,
        waitUntil(value) {
          result = value;
        },
      });
    return result === undefined ? undefined : await result;
  };
  const reset = (): void => {
    Object.defineProperty(document, "uri", {
      value: Uri.file("/workspace/docs/manual.md"),
      configurable: true,
      enumerable: true,
      writable: true,
    });
    releaseApplyEditGate?.();
    releaseApplyEditGate = undefined;
    applyEditGate = undefined;
    releaseHistoryCommandGate?.();
    releaseHistoryCommandGate = undefined;
    historyCommandGate = undefined;
    documents.clear();
    documents.set(document.uri.toString(), document);
    workspace.textDocuments.splice(0, workspace.textDocuments.length, document);
    document.reset("# Original");
    document.save = TextDocument.prototype.save.bind(document);
    document.eol = 1;
    previousTexts.length = 0;
    redoTexts.length = 0;
    panel.webview.messages.length = 0;
    window.activeTextEditor = { document };
    workspaceState.formatOnSave = false;
    workspaceState.profile = "github";
    workspaceState.prettierOptions = {};
    outputLines.length = 0;
    userNotifications.length = 0;
    configurationUpdates.length = 0;
    commandCalls.length = 0;
    openWithError = undefined;
    applyEditMode = "success";
    openTextDocumentError = undefined;
    openExternalCalls.length = 0;
    saveDialogCalls.length = 0;
    exportWrites.length = 0;
    saveDialogResult = undefined;
    showErrorAction = undefined;
    findFilesCalls.length = 0;
    readDirectoryCalls.length = 0;
    readDirectoryDelayMs = 0;
    existingFiles.clear();
    initialFiles.forEach((path) => existingFiles.add(path));
    existingDirectories.clear();
    initialDirectories.forEach((path) => existingDirectories.add(path));
    Object.keys(fileExcludes).forEach((key) => delete fileExcludes[key]);
    statErrors.clear();
    openExternalResult = true;
    openExternalError = undefined;
    workspaceFolder = undefined;
  };
  return {
    Disposable,
    Uri,
    Position,
    Range,
    RelativePattern,
    TextEdit,
    WorkspaceEdit,
    TextDocument,
    EndOfLine: { LF: 1, CRLF: 2 },
    FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
    ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
    UIKind: { Desktop: 1, Webworker: 2 },
    WebviewPanel,
    ViewColumn: { Beside: 2 },
    ProgressLocation: { Notification: 1 },
    LanguageModelChatMessage: {
      User: (content: string) => ({ role: 1, content }),
    },
    window,
    workspace,
    commands,
    env,
    languages,
    TextDocumentChangeReason,
    __state: {
      document,
      panel,
      createDocument,
      closeDocument,
      reopenDocument,
      emitDocumentChange,
      emitDidSave,
      emitExternal,
      emitDirtyState,
      emitEolChange,
      emitTextChangeWithoutChanges,
      emitNativeHistory,
      emitConfiguration,
      emitCreateFiles(): void {
        createFileListeners.forEach((listener) => listener());
      },
      emitDeleteFiles(): void {
        deleteFileListeners.forEach((listener) => listener());
      },
      emitRenameFiles(): void {
        renameFileListeners.forEach((listener) => listener());
      },
      runSave,
      reset,
      workspaceState,
      outputLines,
      saveDialogCalls,
      exportWrites,
      userNotifications,
      configurationUpdates,
      commandCalls,
      openExternalCalls,
      findFilesCalls,
      readDirectoryCalls,
      fileExcludes,
      statErrors,
      existingFiles,
      existingDirectories,
      setReadDirectoryDelay(delayMs: number): void {
        readDirectoryDelayMs = delayMs;
      },
      blockApplyEdit(): void {
        applyEditGate = new Promise<void>((resolve) => {
          releaseApplyEditGate = resolve;
        });
      },
      releaseApplyEdit(): void {
        releaseApplyEditGate?.();
        releaseApplyEditGate = undefined;
        applyEditGate = undefined;
      },
      blockHistoryCommand(): void {
        historyCommandGate = new Promise<void>((resolve) => {
          releaseHistoryCommandGate = resolve;
        });
      },
      releaseHistoryCommand(): void {
        releaseHistoryCommandGate?.();
        releaseHistoryCommandGate = undefined;
        historyCommandGate = undefined;
      },
      get openExternalResult(): boolean {
        return openExternalResult;
      },
      set openExternalResult(value: boolean) {
        openExternalResult = value;
      },
      get openExternalError(): Error | undefined {
        return openExternalError;
      },
      set openExternalError(value: Error | undefined) {
        openExternalError = value;
      },
      get workspaceFolder():
        { uri: Uri; name: string; index: number } | undefined {
        return workspaceFolder;
      },
      set workspaceFolder(
        value: { uri: Uri; name: string; index: number } | undefined,
      ) {
        workspaceFolder = value;
      },
      get openWithError(): Error | undefined {
        return openWithError;
      },
      set openWithError(value: Error | undefined) {
        openWithError = value;
      },
      get applyEditMode():
        "success" | "false" | "reject" | "reject-after-change" {
        return applyEditMode;
      },
      set applyEditMode(
        value: "success" | "false" | "reject" | "reject-after-change",
      ) {
        applyEditMode = value;
      },
      get openTextDocumentError(): Error | undefined {
        return openTextDocumentError;
      },
      set openTextDocumentError(value: Error | undefined) {
        openTextDocumentError = value;
      },
      set saveDialogResult(value: Uri | undefined) {
        saveDialogResult = value;
      },
      set showErrorAction(value: string | undefined) {
        showErrorAction = value;
      },
    },
  };
});

const pdfMocks = vi.hoisted(() => {
  class PdfBrowserExecutableNotFoundError extends Error {
    public constructor() {
      super(
        "PDF export requires Chrome, Edge, or Chromium. Install one of these browsers and try again.",
      );
    }
  }
  return {
    PdfBrowserExecutableNotFoundError,
    resolvePdfBrowserExecutable: vi.fn(
      async (_options: { configuredPath?: string }) => "/system/chrome",
    ),
    renderPdf: vi.fn(
      async (_html: string, _options: { executablePath: string }) =>
        new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]),
    ),
  };
});

vi.mock("vscode", () => ({
  ...vscode,
  lm: undefined,
  extensions: { getExtension: () => undefined },
  CancellationTokenSource: undefined,
}));
vi.mock("../../src/extension/export/browserDiscovery", () => ({
  PdfBrowserExecutableNotFoundError: pdfMocks.PdfBrowserExecutableNotFoundError,
  resolvePdfBrowserExecutable: pdfMocks.resolvePdfBrowserExecutable,
}));
vi.mock("../../src/extension/export/pdfExport", () => ({
  renderPdf: pdfMocks.renderPdf,
}));

const {
  MarkdownMintEditorProvider,
  extendMarkdownIt,
  webviewContentSecurityPolicy,
} = await import("../../src/extension/extension");

function modelText(value: string): { text: AsyncIterable<string> } {
  return {
    text: (async function* () {
      yield value;
    })(),
  };
}

function fakeAiEnvironment(
  sendRequest: () => Promise<{ text: AsyncIterable<string> }>,
  onCancel?: () => void,
): AiSuggestionsEnvironment {
  let autoTrigger = false;
  const model = {
    id: "copilot-mini",
    name: "Copilot Mini",
    vendor: "copilot",
    family: "gpt-4o-mini",
    version: "test",
    maxInputTokens: 32_000,
    countTokens: async () => 40,
    sendRequest,
  };
  return {
    languageModel: new LanguageModelSuggestions({
      api: { selectChatModels: async () => [model as never] },
      access: { canSendRequest: () => true },
    }),
    setupCompleted: () => false,
    markSetupCompleted: async () => undefined,
    onboardingCompleted: () => true,
    markOnboardingCompleted: async () => undefined,
    explicitAutoTriggerPreference: () => undefined,
    promptFirstRun: async () => undefined,
    supported: () => true,
    trusted: () => true,
    settings: () => ({ autoTrigger }),
    updateAutoTrigger: async (enabled) => {
      autoTrigger = enabled;
    },
    notify: () => undefined,
    tokenSource: () => {
      let cancelled = false;
      return {
        token: {
          get isCancellationRequested() {
            return cancelled;
          },
          onCancellationRequested: () => ({ dispose: () => undefined }),
        },
        cancel: () => {
          cancelled = true;
          onCancel?.();
        },
        dispose: () => undefined,
      } as never;
    },
  };
}

it("does not put model communication into the document edit/save queue", async () => {
  vscode.__state.reset();
  const { panel, document } = vscode.__state;
  let sends = 0;
  let cancelled = false;
  const response = deferred<{ text: AsyncIterable<string> }>();
  const environment = fakeAiEnvironment(
    () => {
      sends += 1;
      return response.promise;
    },
    () => {
      cancelled = true;
    },
  );
  const provider = new MarkdownMintEditorProvider(
    context() as never,
    environment,
  );
  await provider.resolveCustomTextEditor(
    document as never,
    panel as never,
    {} as never,
  );
  panel.webview.receive({ protocolVersion: 1, type: "ready" });
  await provider.triggerAiSuggestion();
  const state = panel.webview.messages
    .filter(
      (message) =>
        isHostMessage(message) && message.type === "ai-suggestion-state",
    )
    .at(-1);
  const trigger = panel.webview.messages
    .filter(
      (message) =>
        isHostMessage(message) && message.type === "ai-suggestion-trigger",
    )
    .at(-1);
  if (
    !isHostMessage(state) ||
    state.type !== "ai-suggestion-state" ||
    !isHostMessage(trigger) ||
    trigger.type !== "ai-suggestion-trigger"
  )
    throw Error("AI command did not publish state and invocation");
  panel.webview.receive({
    protocolVersion: 1,
    type: "ai-suggestion-request",
    requestId: "held-ai",
    sessionId: state.sessionId,
    documentId: document.uri.toString(),
    baseVersion: document.version,
    editorRevision: 1,
    settingsGeneration: state.settingsGeneration,
    position: document.getText().length,
    targetKind: "heading",
    trigger: "manual",
    invocationId: trigger.invocationId,
  });
  await waitForCondition(() => sends === 1, "held fake Language Model request");
  panel.webview.receive({
    protocolVersion: 1,
    type: "edit",
    baseVersion: document.version,
    operationId: "edit-during-ai",
    markdown: "# Edited during AI",
  });
  await waitForCondition(
    () => document.getText() === "# Edited during AI",
    "edit while model promise is unresolved",
  );
  panel.webview.receive({
    protocolVersion: 1,
    type: "save",
    baseVersion: document.version,
    operationId: "save-during-ai",
  });
  await waitForCondition(
    () =>
      panel.webview.messages.some(
        (message) =>
          isHostMessage(message) &&
          message.type === "save-result" &&
          message.operationId === "save-during-ai" &&
          message.saved,
      ),
    "save while model promise is unresolved",
  );
  expect(cancelled).toBe(true);
  expect(document.isDirty).toBe(false);
  provider.dispose();
});

it("returns an AI candidate when a non-mutating save is still queued", async () => {
  const scenario = await startDelayedAiSuggestion();
  const { document, panel, provider, response } = scenario;
  try {
    const markdownBefore = document.getText();
    const versionBefore = document.version;
    const enteredSave = deferred<void>();
    const releaseSave = deferred<void>();
    document.isDirty = true;
    document.save = async (): Promise<boolean> => {
      enteredSave.resolve(undefined);
      await releaseSave.promise;
      document.isDirty = false;
      return true;
    };

    panel.webview.receive({
      protocolVersion: 1,
      type: "save",
      baseVersion: versionBefore,
      operationId: "save-with-ai-pending",
    });
    await enteredSave.promise;
    expect(documentQueueDepth(provider)).toBe(1);
    expect(document.version).toBe(versionBefore);
    expect(document.getText()).toBe(markdownBefore);

    response.resolve(modelText('{"insertText":" continuation"}'));
    await waitForCondition(
      () =>
        panel.webview.messages.some(
          (message) =>
            isHostMessage(message) &&
            message.type === "ai-suggestion-result" &&
            message.requestId === "delayed-ai" &&
            message.reason === "ready",
        ),
      "AI candidate while save remains queued",
    );
    expect(document.getText()).toBe(markdownBefore);
    expect(document.version).toBe(versionBefore);

    releaseSave.resolve(undefined);
    await waitForCondition(
      () =>
        panel.webview.messages.some(
          (message) =>
            isHostMessage(message) &&
            message.type === "save-result" &&
            message.operationId === "save-with-ai-pending" &&
            message.saved,
        ),
      "successful non-mutating save",
    );
    expect(document.getText()).toBe(markdownBefore);
    expect(document.version).toBe(versionBefore);
    expect(document.isDirty).toBe(false);
  } finally {
    provider.dispose();
  }
});

it("cancels a pending AI response when format-on-save changes the document", async () => {
  const scenario = await startDelayedAiSuggestion("#Needs formatting");
  const { document, panel, provider, response } = scenario;
  try {
    const markdownBefore = document.getText();
    const versionBefore = document.version;
    vscode.__state.workspaceState.formatOnSave = true;
    document.isDirty = true;
    document.save = async (): Promise<boolean> => {
      const edits = (await vscode.__state.runSave()) as Array<{
        range: {
          start: { line: number; character: number };
          end: { line: number; character: number };
        };
        text: string;
      }>;
      const formatted = applyTextEdits(markdownBefore, edits);
      expect(formatted).not.toBe(markdownBefore);
      document.replaceText(formatted);
      vscode.__state.emitDocumentChange(document);
      document.isDirty = false;
      return true;
    };

    panel.webview.receive({
      protocolVersion: 1,
      type: "save",
      baseVersion: versionBefore,
      operationId: "format-save-with-ai-pending",
    });
    await waitForCondition(
      () =>
        panel.webview.messages.some(
          (message) =>
            isHostMessage(message) &&
            message.type === "save-result" &&
            message.operationId === "format-save-with-ai-pending" &&
            message.saved,
        ),
      "successful format-on-save",
      1000,
    );
    const formattedDocument = document.getText();
    const formattedVersion = document.version;
    expect(formattedDocument).not.toBe(markdownBefore);
    expect(formattedVersion).toBeGreaterThan(versionBefore);
    expect(
      panel.webview.messages.some(
        (message) =>
          isHostMessage(message) &&
          message.type === "document" &&
          message.version === formattedVersion,
      ),
    ).toBe(true);

    response.resolve(modelText('{"insertText":" stale continuation"}'));
    await flush();
    expect(document.getText()).toBe(formattedDocument);
    expect(document.version).toBe(formattedVersion);
    expect(
      panel.webview.messages.some(
        (message) =>
          isHostMessage(message) &&
          message.type === "ai-suggestion-result" &&
          message.requestId === "delayed-ai" &&
          message.reason === "ready",
      ),
    ).toBe(false);
  } finally {
    provider.dispose();
  }
});

function context(): {
  extensionUri: unknown;
  globalStorageUri: unknown;
  globalState: {
    get<T>(key: string): T | undefined;
    update(key: string, value: unknown): Promise<void>;
  };
  subscriptions: unknown[];
} {
  const values = new Map<string, unknown>();
  return {
    extensionUri: vscode.Uri.file("/extension"),
    globalStorageUri: vscode.Uri.file("/globalStorage"),
    globalState: {
      get: <T>(key: string) => values.get(key) as T | undefined,
      update: async (key: string, value: unknown) => {
        values.set(key, value);
      },
    },
    subscriptions: [],
  };
}

async function flush(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

async function startDelayedAiSuggestion(markdown = "# Original"): Promise<{
  provider: InstanceType<typeof MarkdownMintEditorProvider>;
  panel: typeof vscode.__state.panel & {
    webview: { receive(value: unknown): void; messages: unknown[] };
  };
  document: typeof vscode.__state.document & {
    getText(): string;
    version: number;
    isDirty: boolean;
    save(): Promise<boolean>;
    replaceText(value: string): void;
  };
  response: ReturnType<typeof deferred<{ text: AsyncIterable<string> }>>;
  requestCount(): number;
}> {
  vscode.__state.reset();
  const { panel, document } = vscode.__state;
  if (markdown !== document.getText()) document.reset(markdown);
  const response = deferred<{ text: AsyncIterable<string> }>();
  let requestCount = 0;
  const environment = fakeAiEnvironment(() => {
    requestCount += 1;
    return response.promise;
  });
  const provider = new MarkdownMintEditorProvider(
    context() as never,
    environment,
  );
  await provider.resolveCustomTextEditor(
    document as never,
    panel as never,
    {} as never,
  );
  panel.webview.receive({ protocolVersion: 1, type: "ready" });
  await provider.triggerAiSuggestion();
  const state = panel.webview.messages
    .filter(
      (message) =>
        isHostMessage(message) && message.type === "ai-suggestion-state",
    )
    .at(-1);
  const trigger = panel.webview.messages
    .filter(
      (message) =>
        isHostMessage(message) && message.type === "ai-suggestion-trigger",
    )
    .at(-1);
  if (
    !isHostMessage(state) ||
    state.type !== "ai-suggestion-state" ||
    !isHostMessage(trigger) ||
    trigger.type !== "ai-suggestion-trigger"
  )
    throw Error("AI command did not publish state and invocation");
  panel.webview.receive({
    protocolVersion: 1,
    type: "ai-suggestion-request",
    requestId: "delayed-ai",
    sessionId: state.sessionId,
    documentId: document.uri.toString(),
    baseVersion: document.version,
    editorRevision: 1,
    settingsGeneration: state.settingsGeneration,
    position: document.getText().length,
    targetKind: "heading",
    trigger: "manual",
    invocationId: trigger.invocationId,
  });
  await waitForCondition(
    () => requestCount === 1,
    "delayed fake Copilot request",
  );
  return {
    provider,
    panel,
    document,
    response,
    requestCount: () => requestCount,
  };
}

function applyTextEdits(
  markdown: string,
  edits: readonly {
    range: {
      start: { line: number; character: number };
      end: { line: number; character: number };
    };
    text: string;
  }[],
): string {
  const offsetAt = (position: { line: number; character: number }): number => {
    const lines = markdown.split("\n");
    let offset = position.character;
    for (let line = 0; line < position.line; line += 1)
      offset += (lines[line]?.length ?? 0) + 1;
    return offset;
  };
  const replacements = edits
    .map((edit) => ({
      start: offsetAt(edit.range.start),
      end: offsetAt(edit.range.end),
      text: edit.text,
    }))
    .filter((edit) => edit.start !== edit.end || edit.text.length > 0)
    .sort((a, b) => b.start - a.start);
  let formatted = markdown;
  for (const replacement of replacements)
    formatted =
      formatted.slice(0, replacement.start) +
      replacement.text +
      formatted.slice(replacement.end);
  return formatted;
}

async function waitForCondition(
  condition: () => boolean,
  description: string,
  attempts = 50,
): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (condition()) return;
    await flush();
  }
  throw new Error(`Timed out waiting for ${description}.`);
}

function stateCount(provider: object): number {
  return (
    provider as unknown as {
      states: Map<string, unknown>;
    }
  ).states.size;
}

function documentQueueDepth(provider: object): number {
  const states = (
    provider as unknown as { states: Map<string, { queueDepth: number }> }
  ).states;
  return [...states.values()][0]?.queueDepth ?? 0;
}

describe("MarkdownMintEditorProvider", () => {
  it("returns a correlated terminal result for an invalid image import", async () => {
    vscode.__state.reset();
    const { panel, document } = vscode.__state;
    const provider = new MarkdownMintEditorProvider(context() as never);
    await provider.resolveCustomTextEditor(
      document as never,
      panel as never,
      {} as never,
    );
    panel.webview.receive({ protocolVersion: 1, type: "ready" });
    panel.webview.receive({
      protocolVersion: 1,
      type: "image-import",
      requestId: "image:invalid-base64",
      fileName: "sample.png",
      mimeType: "image/png",
      base64: "not base64?",
    });
    await flush();

    expect(panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "image-import-result",
        requestId: "image:invalid-base64",
        success: false,
      }),
    );
    expect(document.getText()).toBe("# Original");
    expect(vscode.__state.exportWrites).toHaveLength(0);
    provider.dispose();
  });

  it("returns a correlated terminal result for an invalid URI image import", async () => {
    vscode.__state.reset();
    const { panel, document } = vscode.__state;
    const provider = new MarkdownMintEditorProvider(context() as never);
    await provider.resolveCustomTextEditor(
      document as never,
      panel as never,
      {} as never,
    );
    panel.webview.receive({ protocolVersion: 1, type: "ready" });
    panel.webview.receive({
      protocolVersion: 1,
      type: "image-import-uri",
      requestId: "image:invalid-uri",
      resourceUri: `file:///workspace/images/${String.fromCharCode(1)}.png`,
    });
    await flush();

    expect(panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "image-import-result",
        requestId: "image:invalid-uri",
        success: false,
      }),
    );
    expect(document.getText()).toBe("# Original");
    expect(vscode.__state.exportWrites).toHaveLength(0);
    provider.dispose();
  });

  it.each([
    [
      "image-import",
      "handleImageImport",
      {
        fileName: "sample.png",
        mimeType: "image/png",
        base64: "AA==",
      },
    ],
    [
      "image-import-uri",
      "handleImageImportUri",
      { resourceUri: "file:///workspace/images/sample.png" },
    ],
  ] as const)(
    "returns a bounded terminal result when %s processing throws",
    async (type, handler, payload) => {
      vscode.__state.reset();
      const { panel, document } = vscode.__state;
      const provider = new MarkdownMintEditorProvider(context() as never);
      const failure = "x".repeat(1_500);
      Object.defineProperty(provider, handler, {
        value: async () => {
          throw new Error(failure);
        },
      });
      await provider.resolveCustomTextEditor(
        document as never,
        panel as never,
        {} as never,
      );
      panel.webview.receive({ protocolVersion: 1, type: "ready" });
      const requestId = `image:unexpected:${type}`;
      panel.webview.receive({
        protocolVersion: 1,
        type,
        requestId,
        ...payload,
      });
      await flush();

      const response = panel.webview.messages.find(
        (candidate) =>
          isHostMessage(candidate) &&
          candidate.type === "image-import-result" &&
          candidate.requestId === requestId,
      );
      if (!isHostMessage(response) || response.type !== "image-import-result")
        throw new Error("The image import failure response was not sent.");
      expect(response.success).toBe(false);
      expect(response.message).toBe(failure.slice(0, 1_024));
      expect(response.message).toHaveLength(1_024);
      expect(document.getText()).toBe("# Original");
      expect(vscode.__state.exportWrites).toHaveLength(0);
      provider.dispose();
    },
  );

  describe("while image file I/O is pending", () => {
    const start = async () => {
      vscode.__state.reset();
      vscode.__state.workspaceFolder = {
        uri: vscode.Uri.file("/workspace"),
        name: "workspace",
        index: 0,
      };
      const { panel, document } = vscode.__state;
      const provider = new MarkdownMintEditorProvider(context() as never);
      await provider.resolveCustomTextEditor(
        document as never,
        panel as never,
        {} as never,
      );
      panel.webview.receive({ protocolVersion: 1, type: "ready" });
      return { panel, document, provider };
    };
    const dropImage = (
      panel: typeof vscode.__state.panel,
      name: string,
    ): void =>
      panel.webview.receive({
        protocolVersion: 1,
        type: "image-import",
        requestId: `image:${name}`,
        fileName: `${name}.png`,
        mimeType: "image/png",
        base64: "AA==",
      });
    const importResults = (panel: typeof vscode.__state.panel) =>
      panel.webview.messages.flatMap((message) =>
        isHostMessage(message) && message.type === "image-import-result"
          ? [message]
          : [],
      );

    it.each([
      ["image-import", "writeFile"],
      ["image-import-uri", "readFile"],
    ] as const)(
      "acknowledges edits and saves before a held %s %s",
      async (type, operation) => {
        const { panel, document, provider } = await start();
        const gate = deferred<Uint8Array>();
        const io = vi
          .spyOn(vscode.workspace.fs, operation)
          .mockImplementation((() => gate.promise) as never);
        try {
          if (type === "image-import") dropImage(panel, "held");
          else {
            vscode.__state.existingFiles.add("/workspace/source/held.png");
            panel.webview.receive({
              protocolVersion: 1,
              type,
              requestId: "image:held",
              resourceUri: "file:///workspace/source/held.png",
            });
          }
          await waitForCondition(
            () => io.mock.calls.length === 1,
            "held image I/O",
          );
          panel.webview.receive({
            protocolVersion: 1,
            type: "edit",
            baseVersion: 1,
            operationId: "edit-during-image",
            markdown: "# Edited",
          });
          await waitForCondition(
            () =>
              panel.webview.messages.some(
                (message) =>
                  isHostMessage(message) &&
                  message.type === "document" &&
                  message.reason === "ack" &&
                  message.operationId === "edit-during-image",
              ),
            "edit acknowledgement",
          );
          panel.webview.receive({
            protocolVersion: 1,
            type: "save",
            baseVersion: document.version,
            operationId: "save-during-image",
          });
          await waitForCondition(
            () =>
              panel.webview.messages.some(
                (message) =>
                  isHostMessage(message) &&
                  message.type === "save-result" &&
                  message.operationId === "save-during-image" &&
                  message.saved,
              ),
            "save result",
          );
          expect(document.getText()).toBe("# Edited");
          expect(document.isDirty).toBe(false);
          expect(importResults(panel)).toEqual([]);

          gate.resolve(new Uint8Array([1]));
          await waitForCondition(
            () => importResults(panel).length === 1,
            "image result",
          );
          expect(importResults(panel)[0]).toMatchObject({
            requestId: "image:held",
            success: true,
            relativePath: "./images/held.png",
          });
          expect(document.isDirty).toBe(false);
        } finally {
          io.mockRestore();
          provider.dispose();
        }
      },
    );

    it("runs images one at a time in order and continues after a failure", async () => {
      const { panel, provider } = await start();
      const first = deferred<void>();
      const io = vi
        .spyOn(vscode.workspace.fs, "writeFile")
        .mockImplementationOnce(async () => {
          await first.promise;
          throw new Error("disk full");
        });
      try {
        dropImage(panel, "a");
        dropImage(panel, "b");
        await waitForCondition(() => io.mock.calls.length === 1, "first write");
        await flush();
        expect(io).toHaveBeenCalledTimes(1);
        first.resolve(undefined);
        await waitForCondition(
          () => importResults(panel).length === 2,
          "both image results",
        );
        expect(
          importResults(panel).map((result) => [
            result.requestId,
            result.success,
          ]),
        ).toEqual([
          ["image:a", false],
          ["image:b", true],
        ]);
      } finally {
        io.mockRestore();
        provider.dispose();
      }
    });

    it("drops unstarted images and late results after the panel closes", async () => {
      const { panel, provider } = await start();
      const gate = deferred<void>();
      const io = vi
        .spyOn(vscode.workspace.fs, "writeFile")
        .mockImplementation(() => gate.promise);
      try {
        dropImage(panel, "a");
        dropImage(panel, "b");
        await waitForCondition(() => io.mock.calls.length === 1, "first write");
        panel.dispose();
        expect(stateCount(provider)).toBe(0);
        gate.resolve(undefined);
        await flush();
        await flush();
        expect(io).toHaveBeenCalledTimes(1);
        expect(importResults(panel)).toEqual([]);
      } finally {
        io.mockRestore();
        provider.dispose();
      }
    });

    it("offers an imported image to the next search without a file event", async () => {
      const { panel, provider } = await start();
      const searchFor = async (requestId: string): Promise<string[]> => {
        panel.webview.receive({
          protocolVersion: 1,
          type: "workspace-file-search",
          requestId,
          query: "fresh",
          filter: "image",
        });
        const find = () =>
          panel.webview.messages.find(
            (message) =>
              isHostMessage(message) &&
              message.type === "workspace-file-search-result" &&
              message.requestId === requestId,
          );
        await waitForCondition(() => Boolean(find()), requestId);
        const result = find();
        return isHostMessage(result) &&
          result.type === "workspace-file-search-result"
          ? result.candidates.map((candidate) => candidate.relativePath)
          : [];
      };
      expect(await searchFor("search:before")).toEqual([]);
      dropImage(panel, "fresh");
      await waitForCondition(
        () => importResults(panel).length === 1,
        "image result",
      );
      expect(await searchFor("search:after")).toEqual(["./images/fresh.png"]);
      provider.dispose();
    });
  });

  it("does not create a Mint suggestions StatusBarItem", () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);

    expect(vscode.window.createStatusBarItem).not.toHaveBeenCalled();
    provider.dispose();
  });

  it("accepts toolbar setup only from the sending editor session", async () => {
    vscode.__state.reset();
    const { panel, document } = vscode.__state;
    const environment = fakeAiEnvironment(async () => modelText(" next"));
    const selectModel = vi.spyOn(
      environment.languageModel,
      "selectForUserAction",
    );
    const updateSetting = vi.spyOn(environment, "updateAutoTrigger");
    const provider = new MarkdownMintEditorProvider(
      context() as never,
      environment,
    );
    await provider.resolveCustomTextEditor(
      document as never,
      panel as never,
      {} as never,
    );
    panel.webview.receive({ protocolVersion: 1, type: "ready" });
    const statesBeforeAction = panel.webview.messages.filter(
      (message) =>
        isHostMessage(message) && message.type === "ai-suggestion-state",
    ).length;

    panel.webview.receive({
      protocolVersion: 1,
      type: "ai-suggestion-toolbar-action",
      sessionId: "ai-another-panel",
    });
    await flush();
    expect(selectModel).not.toHaveBeenCalled();
    expect(updateSetting).not.toHaveBeenCalled();
    expect(
      panel.webview.messages.filter(
        (message) =>
          isHostMessage(message) && message.type === "ai-suggestion-state",
      ),
    ).toHaveLength(statesBeforeAction);

    const state = panel.webview.messages
      .filter(
        (message) =>
          isHostMessage(message) && message.type === "ai-suggestion-state",
      )
      .at(-1);
    if (!isHostMessage(state) || state.type !== "ai-suggestion-state")
      throw Error("Expected a registered editor session ID");
    panel.webview.receive({
      protocolVersion: 1,
      type: "ai-suggestion-toolbar-action",
      sessionId: state.sessionId,
    });
    await waitForCondition(
      () => updateSetting.mock.calls.length === 1,
      "toolbar setup to update the application setting",
    );
    expect(selectModel).toHaveBeenCalledTimes(1);
    expect(updateSetting).toHaveBeenCalledWith(true);
    expect(
      panel.webview.messages.some(
        (message) =>
          isHostMessage(message) && message.type === "ai-suggestion-trigger",
      ),
    ).toBe(false);
    provider.dispose();
  });

  it("allows KaTeX style attributes without broadening script or network policy", () => {
    const policy = webviewContentSecurityPolicy("vscode-resource:", "nonce");
    expect(policy).toContain("style-src vscode-resource:");
    expect(policy).toContain("style-src-elem vscode-resource:");
    expect(policy).toContain("style-src-attr 'unsafe-inline'");
    expect(policy).toContain("script-src 'nonce-nonce'");
    expect(policy).toContain("connect-src 'none'");
    expect(policy).not.toContain("script-src 'unsafe-inline'");
    expect(policy).not.toContain("unsafe-eval");
  });

  it("configures Mermaid for lazy loading without embedding its runtime script", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    await provider.resolveCustomTextEditor(
      vscode.__state.document as never,
      vscode.__state.panel as never,
      {} as never,
    );

    expect(vscode.__state.panel.webview.html).toMatch(
      /data-mermaid-runtime-uri="[^"]*dist\/mermaid\.js"/,
    );
    expect(vscode.__state.panel.webview.html).toContain(
      'data-mermaid-runtime-nonce="',
    );
    expect(vscode.__state.panel.webview.html).not.toMatch(
      /<script[^>]+dist\/mermaid\.js/,
    );
    expect(vscode.__state.panel.webview.html).toMatch(
      /<script[^>]+dist\/webview\.js/,
    );
    provider.dispose();
  });

  it("does not write a file when the HTML export dialog is cancelled", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    document.replaceText("# Unsaved draft");

    await provider.exportHtml();

    expect(vscode.__state.saveDialogCalls).toHaveLength(1);
    expect(vscode.__state.saveDialogCalls[0]).toMatchObject({
      defaultUri: expect.objectContaining({
        fsPath: "/workspace/docs/manual.html",
      }),
      filters: { HTML: ["html"] },
    });
    expect(vscode.__state.exportWrites).toHaveLength(0);
    expect(document.getText()).toBe("# Unsaved draft");
    expect(document.isDirty).toBe(true);
    provider.dispose();
  });

  it("exports the current unsaved TextDocument snapshot to the selected URI", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    document.replaceText("# Current unsaved version");
    vscode.__state.saveDialogResult = vscode.Uri.file(
      "/workspace/docs/custom.html",
    );

    await provider.exportHtml();

    expect(vscode.__state.exportWrites).toHaveLength(1);
    expect(vscode.__state.exportWrites[0]?.uri.fsPath).toBe(
      "/workspace/docs/custom.html",
    );
    const html = new TextDecoder().decode(
      vscode.__state.exportWrites[0]?.contents,
    );
    expect(html).toContain("Current unsaved version");
    expect(html).not.toContain("Original");
    expect(document.getText()).toBe("# Current unsaved version");
    expect(document.isDirty).toBe(true);
    provider.dispose();
  });

  it("exports a PDF from the same HTML pipeline without changing Markdown", async () => {
    vi.clearAllMocks();
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    document.replaceText("# Current unsaved PDF draft");
    vscode.__state.saveDialogResult = vscode.Uri.file(
      "/workspace/docs/custom.pdf",
    );

    await provider.exportPdf();

    expect(vscode.__state.saveDialogCalls[0]).toMatchObject({
      defaultUri: expect.objectContaining({
        fsPath: "/workspace/docs/manual.pdf",
      }),
      filters: { PDF: ["pdf"] },
    });
    expect(pdfMocks.resolvePdfBrowserExecutable).toHaveBeenCalledWith({
      configuredPath: "",
    });
    expect(pdfMocks.renderPdf).toHaveBeenCalledWith(
      expect.stringContaining("Current unsaved PDF draft"),
      { executablePath: "/system/chrome" },
    );
    expect(vscode.__state.exportWrites).toHaveLength(1);
    expect(vscode.__state.exportWrites[0]?.uri.fsPath).toBe(
      "/workspace/docs/custom.pdf",
    );
    expect(Array.from(vscode.__state.exportWrites[0]!.contents)).toEqual([
      37, 80, 68, 70, 45, 49, 46, 55,
    ]);
    expect(document.getText()).toBe("# Current unsaved PDF draft");
    expect(document.isDirty).toBe(true);
    provider.dispose();
  });

  it("reports PDF marker integrity failures without writing a partial PDF or changing Markdown", async () => {
    vi.clearAllMocks();
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    document.replaceText("# Unsaved PDF task draft");
    vscode.__state.saveDialogResult = vscode.Uri.file(
      "/workspace/docs/invalid-markers.pdf",
    );
    pdfMocks.renderPdf.mockRejectedValueOnce(
      new Error("Chrome generated 1 of 2 expected PDF task checkbox markers."),
    );

    await provider.exportPdf();

    expect(vscode.__state.exportWrites).toHaveLength(0);
    expect(vscode.__state.userNotifications).toContainEqual({
      level: "error",
      message:
        "Markdown Mint: Chrome generated 1 of 2 expected PDF task checkbox markers.",
    });
    expect(document.getText()).toBe("# Unsaved PDF task draft");
    expect(document.isDirty).toBe(true);
    expect(
      vscode.__state.commandCalls.some(
        ({ command }) => command === "undo" || command === "redo",
      ),
    ).toBe(false);
    provider.dispose();
  });

  it("releases the document queue while PDF rendering uses its captured snapshot", async () => {
    vi.clearAllMocks();
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    const panel = vscode.__state.panel;
    vscode.__state.saveDialogResult = vscode.Uri.file(
      "/workspace/docs/snapshot.pdf",
    );
    await provider.resolveCustomTextEditor(
      document as never,
      panel as never,
      {} as never,
    );
    panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();

    const renderGate = deferred<Uint8Array<ArrayBuffer>>();
    pdfMocks.renderPdf.mockImplementationOnce(() => renderGate.promise);
    const exportVersion = document.version;
    panel.webview.receive({
      protocolVersion: 1,
      type: "export-pdf",
      baseVersion: exportVersion,
      operationId: "pdf:held-render",
    });
    await waitForCondition(
      () => pdfMocks.renderPdf.mock.calls.length === 1,
      "the held PDF renderer to start",
    );
    const exportHtml = pdfMocks.renderPdf.mock.calls[0]?.[0] ?? "";
    expect(exportHtml).toContain("Original");

    panel.webview.receive({
      protocolVersion: 1,
      type: "edit",
      baseVersion: document.version,
      operationId: "edit:during-pdf-render",
      markdown: "# Edited while PDF is rendering",
    });
    await waitForCondition(
      () =>
        document.getText() === "# Edited while PDF is rendering" &&
        panel.webview.messages.some(
          (message) =>
            isHostMessage(message) &&
            message.type === "document" &&
            message.reason === "ack" &&
            message.operationId === "edit:during-pdf-render",
        ),
      "the edit acknowledgement while PDF rendering is held",
    );

    panel.webview.receive({
      protocolVersion: 1,
      type: "save",
      baseVersion: document.version,
      operationId: "save:during-pdf-render",
    });
    await waitForCondition(
      () =>
        panel.webview.messages.some(
          (message) =>
            isHostMessage(message) &&
            message.type === "save-result" &&
            message.operationId === "save:during-pdf-render" &&
            message.saved === true,
        ),
      "save completion while PDF rendering is held",
    );
    expect(document.isDirty).toBe(false);
    expect(exportHtml).not.toContain("Edited while PDF is rendering");
    expect(vscode.__state.exportWrites).toHaveLength(0);

    renderGate.resolve(new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]));
    await waitForCondition(
      () => vscode.__state.exportWrites.length === 1,
      "the held PDF write to finish",
    );
    expect(Array.from(vscode.__state.exportWrites[0]!.contents)).toEqual([
      37, 80, 68, 70, 45, 49, 46, 55,
    ]);
    expect(document.getText()).toBe("# Edited while PDF is rendering");
    provider.dispose();
  });

  it("does not resolve or launch a browser when the PDF save dialog is cancelled", async () => {
    vi.clearAllMocks();
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);

    await provider.exportPdf();

    expect(vscode.__state.saveDialogCalls[0]).toMatchObject({
      defaultUri: expect.objectContaining({
        fsPath: "/workspace/docs/manual.pdf",
      }),
      filters: { PDF: ["pdf"] },
    });
    expect(pdfMocks.resolvePdfBrowserExecutable).not.toHaveBeenCalled();
    expect(pdfMocks.renderPdf).not.toHaveBeenCalled();
    expect(vscode.__state.exportWrites).toHaveLength(0);
    provider.dispose();
  });

  it("opens the official Chrome page when no system browser is found", async () => {
    vi.clearAllMocks();
    vscode.__state.reset();
    pdfMocks.resolvePdfBrowserExecutable.mockRejectedValueOnce(
      new pdfMocks.PdfBrowserExecutableNotFoundError(),
    );
    vscode.__state.saveDialogResult = vscode.Uri.file(
      "/workspace/docs/guide.pdf",
    );
    vscode.__state.showErrorAction = "Get Chrome";
    const provider = new MarkdownMintEditorProvider(context() as never);

    await provider.exportPdf();

    expect(pdfMocks.resolvePdfBrowserExecutable).toHaveBeenCalledOnce();
    expect(pdfMocks.renderPdf).not.toHaveBeenCalled();
    expect(vscode.__state.exportWrites).toHaveLength(0);
    expect(
      vscode.__state.openExternalCalls.map((uri) => uri.toString()),
    ).toEqual(["https://www.google.com/chrome"]);
    expect(pdfMocks.renderPdf).not.toHaveBeenCalled();
    provider.dispose();
  });

  it("routes Command Palette export through the active webview", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();

    await provider.exportHtml();

    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "export-html-command",
        operationId: expect.any(String),
      }),
    );
    expect(vscode.__state.saveDialogCalls).toHaveLength(0);
    provider.dispose();
  });

  it("routes Command Palette PDF export through the active webview", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    await provider.resolveCustomTextEditor(
      vscode.__state.document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();

    await provider.exportPdf();

    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "export-pdf-command",
        operationId: expect.any(String),
      }),
    );
    expect(vscode.__state.saveDialogCalls).toHaveLength(0);
    provider.dispose();
  });

  it("routes Command Palette export to the active Mint document after tab switches", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const documentA = vscode.__state.createDocument(
      "/workspace/docs/A.md",
      "# A",
    );
    const documentB = vscode.__state.createDocument(
      "/workspace/docs/B.md",
      "# B",
    );
    const panelA = new vscode.WebviewPanel();
    await provider.resolveCustomTextEditor(
      documentA as never,
      panelA as never,
      {} as never,
    );
    panelA.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();
    panelA.setActive(false);

    const panelB = new vscode.WebviewPanel();
    await provider.resolveCustomTextEditor(
      documentB as never,
      panelB as never,
      {} as never,
    );
    panelB.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();
    panelB.setActive(false);
    panelA.setActive(true);

    await provider.exportHtml();

    expect(panelA.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "export-html-command",
        operationId: expect.any(String),
      }),
    );
    expect(
      panelB.webview.messages.filter(
        (message) =>
          (message as { type?: string }).type === "export-html-command",
      ),
    ).toHaveLength(0);
    expect(vscode.__state.saveDialogCalls).toHaveLength(0);
    provider.dispose();
  });

  it("does not retain source-only documents and releases closed editor state", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);

    for (let index = 0; index < 100; index += 1) {
      const document = vscode.__state.createDocument(
        `/workspace/docs/source-only-${index}.md`,
      );
      document.replaceText(`# Source-only ${index}`);
      vscode.__state.emitDocumentChange(document);
      vscode.__state.closeDocument(document);
    }

    expect(stateCount(provider)).toBe(0);

    await provider.resolveCustomTextEditor(
      vscode.__state.document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    expect(stateCount(provider)).toBe(1);

    vscode.__state.closeDocument(vscode.__state.document);
    expect(stateCount(provider)).toBe(1);

    vscode.__state.panel.dispose();
    expect(stateCount(provider)).toBe(0);

    const reopened = vscode.__state.reopenDocument(
      "/workspace/docs/manual.md",
      "# Reopened source",
      7,
    );
    const reopenedPanel = new vscode.WebviewPanel();
    await provider.resolveCustomTextEditor(
      reopened as never,
      reopenedPanel as never,
      {} as never,
    );
    reopenedPanel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();
    expect(reopenedPanel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "document",
        markdown: "# Reopened source",
        version: 7,
      }),
    );
    vscode.__state.emitConfiguration("markdownMint.profile");
    expect(reopenedPanel.webview.messages.at(-1)).toEqual(
      expect.objectContaining({ type: "document", profile: "github" }),
    );

    provider.dispose();
    expect(stateCount(provider)).toBe(0);
    reopenedPanel.dispose();
  });

  it("keeps the shared state for remaining panels when one panel closes", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const firstPanel = vscode.__state.panel;
    const secondPanel = new vscode.WebviewPanel();
    const document = vscode.__state.document;

    await provider.resolveCustomTextEditor(
      document as never,
      firstPanel as never,
      {} as never,
    );
    await provider.resolveCustomTextEditor(
      document as never,
      secondPanel as never,
      {} as never,
    );
    firstPanel.webview.receive({ protocolVersion: 1, type: "ready" });
    secondPanel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();

    vscode.__state.emitExternal("# Shared update");
    expect(secondPanel.webview.messages.at(-1)).toEqual(
      expect.objectContaining({
        type: "document",
        reason: "external",
        markdown: "# Shared update",
      }),
    );

    firstPanel.dispose();
    expect(stateCount(provider)).toBe(1);
    vscode.__state.emitExternal("# Remaining panel");
    expect(secondPanel.webview.messages.at(-1)).toEqual(
      expect.objectContaining({
        type: "document",
        reason: "external",
        markdown: "# Remaining panel",
      }),
    );

    secondPanel.dispose();
    expect(stateCount(provider)).toBe(0);
    provider.dispose();
  });

  it("retains a pending edit until the queue finishes after the final panel closes", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();

    vscode.__state.blockApplyEdit();
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "edit",
      baseVersion: document.version,
      operationId: "edit:pending-close",
      markdown: "# Pending edit",
    });
    await flush();
    expect(stateCount(provider)).toBe(1);

    vscode.__state.panel.dispose();
    vscode.__state.closeDocument(document);
    expect(stateCount(provider)).toBe(1);

    vscode.__state.releaseApplyEdit();
    await flush();
    await flush();
    expect(document.getText()).toBe("# Pending edit");
    expect(stateCount(provider)).toBe(0);
    provider.dispose();
  });

  it("releases state when a pending undo fails after the panel closes", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();

    vscode.__state.blockHistoryCommand();
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "undo",
      baseVersion: document.version,
      operationId: "undo:closed-panel",
    });
    await flush();
    expect(stateCount(provider)).toBe(1);

    vscode.__state.panel.dispose();
    vscode.__state.openTextDocumentError = new Error("injected reopen failure");
    vscode.__state.releaseHistoryCommand();
    await flush();
    await flush();

    expect(stateCount(provider)).toBe(0);
    provider.dispose();
  });

  it("applies a validated edit and acknowledges the resulting TextDocument version", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "edit",
      baseVersion: document.version,
      operationId: "edit:test",
      markdown: "# Changed",
    });
    await flush();
    expect(document.getText()).toBe("# Changed");
    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "document",
        reason: "ack",
        operationId: "edit:test",
        version: document.version,
      }),
    );
    provider.dispose();
  });

  it.each(["false", "reject"] as const)(
    "terminates an edit when applyEdit returns %s and keeps the queue usable",
    async (mode) => {
      vscode.__state.reset();
      const provider = new MarkdownMintEditorProvider(context() as never);
      const document = vscode.__state.document;
      await provider.resolveCustomTextEditor(
        document as never,
        vscode.__state.panel as never,
        {} as never,
      );
      vscode.__state.panel.webview.receive({
        protocolVersion: 1,
        type: "ready",
      });
      await flush();

      vscode.__state.applyEditMode = mode;
      const rejectedBaseVersion = document.version;
      vscode.__state.panel.webview.receive({
        protocolVersion: 1,
        type: "edit",
        baseVersion: rejectedBaseVersion,
        operationId: `edit:apply-${mode}`,
        markdown: "# Rejected",
      });
      await flush();

      expect(document.getText()).toBe("# Original");
      expect(vscode.__state.panel.webview.messages).toContainEqual(
        expect.objectContaining({
          type: "edit-rejected",
          operationId: `edit:apply-${mode}`,
          reason: "apply-failed",
          draftMarkdown: "# Rejected",
        }),
      );

      vscode.__state.applyEditMode = "success";
      vscode.__state.panel.webview.receive({
        protocolVersion: 1,
        type: "edit",
        baseVersion: document.version,
        operationId: "edit:after-apply-failure",
        markdown: "# Recovered",
      });
      await flush();

      expect(document.getText()).toBe("# Recovered");
      expect(vscode.__state.panel.webview.messages).toContainEqual(
        expect.objectContaining({
          type: "document",
          reason: "ack",
          operationId: "edit:after-apply-failure",
        }),
      );
      provider.dispose();
    },
  );

  it("does not reply twice when applyEdit rejects after the document change arrives", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();

    vscode.__state.applyEditMode = "reject-after-change";
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "edit",
      baseVersion: document.version,
      operationId: "edit:reject-after-change",
      markdown: "# Changed before rejection",
    });
    await flush();

    const replies = vscode.__state.panel.webview.messages.filter(
      (message): message is { operationId?: string; type?: string } =>
        typeof message === "object" &&
        message !== null &&
        (message as { operationId?: unknown }).operationId ===
          "edit:reject-after-change",
    );
    expect(document.getText()).toBe("# Changed before rejection");
    expect(replies).toEqual([
      expect.objectContaining({ type: "document", reason: "ack" }),
    ]);
    expect(replies.some((message) => message.type === "edit-rejected")).toBe(
      false,
    );

    vscode.__state.applyEditMode = "success";
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "edit",
      baseVersion: document.version,
      operationId: "edit:after-rejection",
      markdown: "# Queue remains live",
    });
    await flush();
    expect(document.getText()).toBe("# Queue remains live");
    provider.dispose();
  });

  it("returns an edit failure when openTextDocument rejects and can recover on the next edit", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();

    vscode.__state.openTextDocumentError = new Error("injected open failure");
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "edit",
      baseVersion: document.version,
      operationId: "edit:open-failed",
      markdown: "# Preserved draft",
    });
    await flush();

    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "edit-rejected",
        operationId: "edit:open-failed",
        reason: "apply-failed",
        draftMarkdown: "# Preserved draft",
      }),
    );

    vscode.__state.openTextDocumentError = undefined;
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "edit",
      baseVersion: document.version,
      operationId: "edit:open-recovered",
      markdown: "# Reopened",
    });
    await flush();
    expect(document.getText()).toBe("# Reopened");
    provider.dispose();
  });

  it("terminates a save request when openTextDocument rejects", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();

    vscode.__state.openTextDocumentError = new Error(
      "injected save open failure",
    );
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "save",
      baseVersion: document.version,
      operationId: "save:open-failed",
    });
    await flush();

    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "save-result",
        operationId: "save:open-failed",
        saved: false,
        message: "injected save open failure",
      }),
    );
    expect(
      vscode.__state.userNotifications.some(
        (entry: { level: string; message: string }) =>
          entry.level === "error" &&
          entry.message.includes("injected save open failure"),
      ),
    ).toBe(true);
    provider.dispose();
  });

  it("opens the standard source editor in the custom editor's group", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();

    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "source",
    });
    await flush();

    const openWithCall = [...vscode.__state.commandCalls]
      .reverse()
      .find((call) => call.command === "vscode.openWith");
    expect(openWithCall).toEqual({
      command: "vscode.openWith",
      args: [
        expect.objectContaining({ fsPath: "/workspace/docs/manual.md" }),
        "default",
        expect.objectContaining({
          viewColumn: 2,
          preview: false,
          preserveFocus: false,
        }),
      ],
    });
    provider.dispose();
  });

  it.each([
    "https://example.com/docs?q=1#section",
    "mailto:user@example.com",
    "tel:+1-555-0100",
  ])("opens an allowed external link through VS Code: %s", async (href) => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "open-link",
      href,
    });
    await flush();

    expect(
      vscode.__state.openExternalCalls.map((uri: { toString(): string }) =>
        uri.toString(),
      ),
    ).toEqual([href]);
    expect(
      vscode.__state.commandCalls.some(
        (call: { command: string }) => call.command === "vscode.open",
      ),
    ).toBe(false);
    expect(document.getText()).toBe("# Original");
    expect(vscode.__state.userNotifications).toHaveLength(0);
    provider.dispose();
  });

  it.each([
    ["./guide.md", "/workspace/docs/guide.md"],
    ["./hoge%20manual.pdf", "/workspace/docs/hoge manual.pdf"],
    ["../docs/design%20spec.pdf", "/workspace/docs/design spec.pdf"],
    ["./c%23-guide.md", "/workspace/docs/c#-guide.md"],
    ["./question%3Fguide.md", "/workspace/docs/question?guide.md"],
    ["../README.md", "/workspace/README.md"],
    ["/root.md", "/workspace/root.md"],
  ])(
    "opens a local link with the correct URI base: %s",
    async (href, fsPath) => {
      vscode.__state.reset();
      vscode.__state.workspaceFolder = {
        uri: vscode.Uri.file("/workspace"),
        name: "workspace",
        index: 0,
      };
      const provider = new MarkdownMintEditorProvider(context() as never);
      const document = vscode.__state.document;
      await provider.resolveCustomTextEditor(
        document as never,
        vscode.__state.panel as never,
        {} as never,
      );
      vscode.__state.panel.webview.receive({
        protocolVersion: 1,
        type: "ready",
      });
      vscode.__state.panel.webview.receive({
        protocolVersion: 1,
        type: "open-link",
        href,
      });
      await flush();

      const openCall = [...vscode.__state.commandCalls]
        .reverse()
        .find((call: { command: string }) => call.command === "vscode.open");
      expect(openCall?.args[0]).toMatchObject({ fsPath });
      expect(vscode.__state.openExternalCalls).toHaveLength(0);
      expect(vscode.__state.userNotifications).toHaveLength(0);
      expect(document.getText()).toBe("# Original");
      provider.dispose();
    },
  );

  it("reveals directory links in Explorer regardless of the trailing slash", async () => {
    vscode.__state.reset();
    vscode.__state.workspaceFolder = {
      uri: vscode.Uri.file("/workspace"),
      name: "workspace",
      index: 0,
    };
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "open-link",
      href: "./folder?view=compact#section",
    });
    await flush();

    const revealCall = [...vscode.__state.commandCalls]
      .reverse()
      .find((call) => call.command === "revealInExplorer");
    expect(revealCall?.args[0]).toMatchObject({
      fsPath: "/workspace/docs/folder",
      query: "",
      fragment: "",
    });
    expect(
      vscode.__state.commandCalls.some(
        (call) => call.command === "vscode.open",
      ),
    ).toBe(false);
    expect(vscode.__state.userNotifications).toHaveLength(0);
    provider.dispose();
  });

  it("preserves remote URI identity when revealing a directory", async () => {
    vscode.__state.reset();
    const documentUri = vscode.Uri.parse(
      "vscode-remote://ssh-remote+dev/remote/workspace/docs/manual.md",
    );
    const workspaceUri = vscode.Uri.parse(
      "vscode-remote://ssh-remote+dev/remote/workspace",
    );
    Object.defineProperty(vscode.__state.document, "uri", {
      value: documentUri,
    });
    vscode.__state.workspaceFolder = {
      uri: workspaceUri,
      name: "remote",
      index: 0,
    };
    const provider = new MarkdownMintEditorProvider(context() as never);
    await provider.resolveCustomTextEditor(
      vscode.__state.document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "open-link",
      href: "./folder",
    });
    await flush();

    const revealCall = [...vscode.__state.commandCalls]
      .reverse()
      .find((call) => call.command === "revealInExplorer");
    expect(revealCall?.args[0]).toMatchObject({
      scheme: "vscode-remote",
      authority: "ssh-remote+dev",
      path: "/remote/workspace/docs/folder",
    });
    expect(vscode.__state.userNotifications).toHaveLength(0);
    provider.dispose();
  });

  it("reports access failures separately from missing link targets", async () => {
    vscode.__state.reset();
    vscode.__state.statErrors.set("/workspace/docs/guide.md", "NoPermissions");
    const provider = new MarkdownMintEditorProvider(context() as never);
    await provider.resolveCustomTextEditor(
      vscode.__state.document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "open-link",
      href: "./guide.md",
    });
    await flush();

    expect(vscode.__state.userNotifications.at(-1)).toEqual({
      level: "warning",
      message: "The link target could not be accessed: ./guide.md",
    });
    expect(vscode.__state.commandCalls).not.toContainEqual(
      expect.objectContaining({ command: "vscode.open" }),
    );
    provider.dispose();
  });

  it("uses the selected workspace folder for a root-relative link in a multi-root workspace", async () => {
    vscode.__state.reset();
    vscode.__state.workspaceFolder = {
      uri: vscode.Uri.file("/workspace/second"),
      name: "second",
      index: 1,
    };
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "open-link",
      href: "/root.md",
    });
    await flush();

    const openCall = [...vscode.__state.commandCalls]
      .reverse()
      .find((call: { command: string }) => call.command === "vscode.open");
    expect(openCall?.args[0]).toMatchObject({
      fsPath: "/workspace/second/root.md",
    });
    provider.dispose();
  });

  it("does not resolve a root-relative link against the filesystem root outside a workspace", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "open-link",
      href: "/docs/guide.md",
    });
    await flush();

    expect(vscode.__state.openExternalCalls).toHaveLength(0);
    expect(vscode.__state.commandCalls).not.toContainEqual(
      expect.objectContaining({ command: "vscode.open" }),
    );
    expect(vscode.__state.userNotifications.at(-1)).toMatchObject({
      level: "warning",
      message: expect.stringContaining("outside a workspace"),
    });
    provider.dispose();
  });

  it("preserves remote URI scheme and authority during relative resolution", async () => {
    const documentUri = vscode.Uri.parse(
      "vscode-remote://ssh-remote+dev/workspace/docs/manual.md",
    );
    const workspaceFolder = {
      uri: vscode.Uri.parse("vscode-remote://ssh-remote+dev/workspace"),
      name: "remote",
      index: 0,
    };
    const { classifyLinkNavigation } =
      await import("../../src/extension/linkNavigation");
    const target = classifyLinkNavigation(
      "./design%20spec.pdf",
      documentUri as never,
      workspaceFolder as never,
    );

    expect(target).toMatchObject({
      kind: "internal",
      uri: {
        scheme: "vscode-remote",
        authority: "ssh-remote+dev",
        path: "/workspace/docs/design spec.pdf",
      },
    });
  });

  it("resolves a ./ directory link to the Markdown file's parent directory", async () => {
    const { classifyLinkNavigation } =
      await import("../../src/extension/linkNavigation");
    const target = classifyLinkNavigation(
      "./",
      vscode.Uri.file("/workspace/docs/manual.md") as never,
      {
        uri: vscode.Uri.file("/workspace"),
        name: "workspace",
        index: 0,
      } as never,
    );

    expect(target).toMatchObject({
      kind: "internal",
      uri: { fsPath: "/workspace/docs" },
    });
  });

  it("rejects malformed percent escapes before opening a local link", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "open-link",
      href: "./broken%2",
    });
    await flush();

    expect(vscode.__state.commandCalls).not.toContainEqual(
      expect.objectContaining({ command: "vscode.open" }),
    );
    expect(vscode.__state.openExternalCalls).toHaveLength(0);
    expect(vscode.__state.userNotifications.at(-1)).toMatchObject({
      level: "warning",
      message: "The link target could not be opened: ./broken%2",
    });
    provider.dispose();
  });

  it("warms the URI-scoped index and shares concurrent warm-ups", async () => {
    vscode.__state.reset();
    const workspaceFolder = {
      uri: vscode.Uri.file("/workspace"),
      name: "workspace",
      index: 0,
    };
    vscode.__state.workspaceFolder = workspaceFolder;
    const { WorkspaceFileSearchHost } =
      await import("../../src/extension/workspaceFileSearch");
    const documentUri = vscode.__state.document.uri;
    const search = new WorkspaceFileSearchHost();
    const firstWarmup = search.warmup(
      documentUri as never,
      workspaceFolder as never,
    );
    const secondWarmup = search.warmup(
      documentUri as never,
      workspaceFolder as never,
    );

    expect(secondWarmup).toBe(firstWarmup);
    await firstWarmup;
    expect(vscode.__state.readDirectoryCalls).toHaveLength(0);
    const candidates = await search.searchFiles(
      documentUri as never,
      workspaceFolder as never,
      "hoge",
      "all",
    );

    expect(candidates[0]?.relativePath).toBe("./hoge%20manual.pdf");
    expect(vscode.__state.findFilesCalls).toHaveLength(1);
    expect(vscode.__state.readDirectoryCalls.length).toBeGreaterThan(0);
    search.dispose();
  });

  it("searches only the active workspace folder and returns encoded relative paths", async () => {
    vscode.__state.reset();
    vscode.__state.workspaceFolder = {
      uri: vscode.Uri.file("/workspace"),
      name: "workspace",
      index: 0,
    };
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "workspace-file-search-warmup",
    });
    await flush();
    expect(vscode.__state.findFilesCalls).toHaveLength(1);
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "workspace-file-search",
      requestId: "file-search:1",
      query: "hoge",
      filter: "all",
    });
    await flush();

    expect(vscode.__state.findFilesCalls).toEqual([
      {
        include: expect.objectContaining({
          base: expect.objectContaining({
            uri: expect.objectContaining({ fsPath: "/workspace" }),
          }),
          pattern: "**/*",
        }),
        exclude: undefined,
      },
    ]);
    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "workspace-file-search-result",
        requestId: "file-search:1",
        candidates: [
          expect.objectContaining({
            fileName: "hoge manual.pdf",
            directory: "docs/",
            relativePath: "./hoge%20manual.pdf",
          }),
        ],
      }),
    );

    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "workspace-file-search",
      requestId: "file-search:excluded",
      query: "ignored",
      filter: "all",
    });
    await flush();
    expect(
      [...vscode.__state.panel.webview.messages]
        .reverse()
        .find(
          (message) =>
            typeof message === "object" &&
            message !== null &&
            (message as { type?: unknown }).type ===
              "workspace-file-search-result",
        ),
    ).toMatchObject({
      requestId: "file-search:excluded",
      candidates: [],
    });
    provider.dispose();
  });

  it("indexes empty directories, respects files.exclude, and reuses directory discovery", async () => {
    vscode.__state.reset();
    vscode.__state.workspaceFolder = {
      uri: vscode.Uri.file("/workspace"),
      name: "workspace",
      index: 0,
    };
    vscode.__state.fileExcludes["**/hidden-empty/**"] = true;
    const { WorkspaceFileSearchHost } =
      await import("../../src/extension/workspaceFileSearch");
    const workspaceFolder = vscode.__state.workspaceFolder;
    const documentUri = vscode.__state.document.uri;
    const search = new WorkspaceFileSearchHost();

    const emptyDirectories = await search.searchFiles(
      documentUri as never,
      workspaceFolder as never,
      "empty",
      "all",
    );
    expect(emptyDirectories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "directory",
          fileName: "empty",
          relativePath: "../empty/",
        }),
        expect.objectContaining({
          kind: "directory",
          fileName: "empty",
          directory: "docs/",
          relativePath: "./empty/",
        }),
      ]),
    );
    const readCount = vscode.__state.readDirectoryCalls.length;
    expect(readCount).toBeGreaterThan(0);

    const hiddenDirectories = await search.searchFiles(
      documentUri as never,
      workspaceFolder as never,
      "hidden-empty",
      "all",
    );
    expect(hiddenDirectories).toEqual([]);
    expect(vscode.__state.readDirectoryCalls).toHaveLength(readCount);
    search.dispose();
  });

  it("matches files.exclude braces and character classes and prunes descendants", async () => {
    vscode.__state.reset();
    vscode.__state.workspaceFolder = {
      uri: vscode.Uri.file("/workspace"),
      name: "workspace",
      index: 0,
    };
    vscode.__state.fileExcludes["**/{build,dist}"] = true;
    vscode.__state.fileExcludes["**/Generated"] = true;
    vscode.__state.fileExcludes["**/draft-[!0-9]"] = true;
    vscode.__state.fileExcludes["**/FolderCase"] = true;
    for (const path of [
      "/workspace/feature",
      "/workspace/feature/build",
      "/workspace/feature/build/child",
      "/workspace/feature/dist",
      "/workspace/feature/Generated",
      "/workspace/feature/Generated/nested",
      "/workspace/draft-a",
      "/workspace/draft-1",
      "/workspace/FolderCase",
      "/workspace/foldercase",
      "/workspace/ordinary",
    ])
      vscode.__state.existingDirectories.add(path);
    vscode.__state.existingFiles.add(
      "/workspace/feature/build/child/visible.md",
    );

    const { WorkspaceFileSearchHost, isWorkspaceGlobCaseInsensitive } =
      await import("../../src/extension/workspaceFileSearch");
    expect(isWorkspaceGlobCaseInsensitive("win32")).toBe(true);
    expect(isWorkspaceGlobCaseInsensitive("darwin")).toBe(true);
    expect(isWorkspaceGlobCaseInsensitive("linux")).toBe(false);
    const search = new WorkspaceFileSearchHost();
    const documentUri = vscode.__state.document.uri;
    const workspaceFolder = vscode.__state.workspaceFolder;

    expect(
      await search.searchFiles(
        documentUri as never,
        workspaceFolder as never,
        "build",
        "all",
      ),
    ).toEqual([]);
    expect(
      await search.searchFiles(
        documentUri as never,
        workspaceFolder as never,
        "dist",
        "all",
      ),
    ).toEqual([]);
    expect(
      await search.searchFiles(
        documentUri as never,
        workspaceFolder as never,
        "Generated",
        "all",
      ),
    ).toEqual([]);
    expect(
      await search.searchFiles(
        documentUri as never,
        workspaceFolder as never,
        "draft-a",
        "all",
      ),
    ).toEqual([]);
    expect(
      await search.searchFiles(
        documentUri as never,
        workspaceFolder as never,
        "draft-1",
        "all",
      ),
    ).toEqual([
      expect.objectContaining({
        kind: "directory",
        fileName: "draft-1",
        relativePath: "../draft-1/",
      }),
    ]);
    expect(
      await search.searchFiles(
        documentUri as never,
        workspaceFolder as never,
        "ordinary",
        "all",
      ),
    ).toEqual([
      expect.objectContaining({
        kind: "directory",
        fileName: "ordinary",
      }),
    ]);
    const caseCandidates = await search.searchFiles(
      documentUri as never,
      workspaceFolder as never,
      "foldercase",
      "all",
    );
    expect(
      caseCandidates.some((candidate) => candidate.fileName === "foldercase"),
    ).toBe(!isWorkspaceGlobCaseInsensitive(process.platform));

    const childCandidates = await search.searchFiles(
      documentUri as never,
      workspaceFolder as never,
      "child",
      "all",
    );
    expect(childCandidates).toEqual([]);
    search.dispose();
  });

  it("evaluates conditional files.exclude sibling rules only when the sibling exists", async () => {
    vscode.__state.reset();
    vscode.__state.workspaceFolder = {
      uri: vscode.Uri.file("/workspace"),
      name: "workspace",
      index: 0,
    };
    vscode.__state.fileExcludes["**/{Derived,Loose}"] = {
      when: "$(basename).ts",
    };
    vscode.__state.existingDirectories.add("/workspace/Derived");
    vscode.__state.existingDirectories.add("/workspace/Loose");
    vscode.__state.existingFiles.add("/workspace/Derived.ts");

    const { WorkspaceFileSearchHost } =
      await import("../../src/extension/workspaceFileSearch");
    const search = new WorkspaceFileSearchHost();
    const documentUri = vscode.__state.document.uri;
    const workspaceFolder = vscode.__state.workspaceFolder;

    const derivedCandidates = await search.searchFiles(
      documentUri as never,
      workspaceFolder as never,
      "Derived",
      "all",
    );
    expect(
      derivedCandidates.some(
        (candidate) =>
          candidate.kind === "directory" && candidate.fileName === "Derived",
      ),
    ).toBe(false);
    expect(
      await search.searchFiles(
        documentUri as never,
        workspaceFolder as never,
        "Loose",
        "all",
      ),
    ).toEqual([
      expect.objectContaining({
        kind: "directory",
        fileName: "Loose",
        relativePath: "../Loose/",
      }),
    ]);
    search.dispose();
  });

  it("keeps Image search file-only and shares cached discovery with Link search", async () => {
    vscode.__state.reset();
    vscode.__state.workspaceFolder = {
      uri: vscode.Uri.file("/workspace"),
      name: "workspace",
      index: 0,
    };
    vscode.__state.existingFiles.add("/workspace/docs/logo.png");
    const { WorkspaceFileSearchHost } =
      await import("../../src/extension/workspaceFileSearch");
    const workspaceFolder = vscode.__state.workspaceFolder;
    const documentUri = vscode.__state.document.uri;
    const search = new WorkspaceFileSearchHost();

    expect(
      await search.searchFiles(
        documentUri as never,
        workspaceFolder as never,
        "logo",
        "image",
      ),
    ).toEqual([
      expect.objectContaining({
        kind: "file",
        fileName: "logo.png",
        relativePath: "./logo.png",
      }),
    ]);
    expect(vscode.__state.findFilesCalls).toHaveLength(1);
    expect(vscode.__state.readDirectoryCalls).toHaveLength(0);

    await search.searchFiles(
      documentUri as never,
      workspaceFolder as never,
      "empty",
      "all",
    );
    const directoryReadCount = vscode.__state.readDirectoryCalls.length;
    expect(directoryReadCount).toBeGreaterThan(0);
    await search.searchFiles(
      documentUri as never,
      workspaceFolder as never,
      "logo",
      "image",
    );
    await search.searchFiles(
      documentUri as never,
      workspaceFolder as never,
      "empty",
      "all",
    );
    expect(vscode.__state.findFilesCalls).toHaveLength(1);
    expect(vscode.__state.readDirectoryCalls).toHaveLength(directoryReadCount);

    vscode.__state.fileExcludes["**/docs"] = true;
    vscode.__state.emitConfiguration("files.exclude");
    await search.searchFiles(
      documentUri as never,
      workspaceFolder as never,
      "logo",
      "image",
    );
    expect(vscode.__state.findFilesCalls).toHaveLength(2);
    expect(vscode.__state.readDirectoryCalls).toHaveLength(directoryReadCount);
    expect(
      await search.searchFiles(
        documentUri as never,
        workspaceFolder as never,
        "empty",
        "all",
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "directory",
          fileName: "empty",
          relativePath: "../empty/",
        }),
      ]),
    );
    expect(vscode.__state.readDirectoryCalls.length).toBeGreaterThan(
      directoryReadCount,
    );
    search.dispose();
  });

  it("limits directory candidates to depth 12 with the workspace root at depth zero", async () => {
    vscode.__state.reset();
    vscode.__state.workspaceFolder = {
      uri: vscode.Uri.file("/workspace"),
      name: "workspace",
      index: 0,
    };
    for (let depth = 1; depth <= 13; depth += 1) {
      const path = Array.from(
        { length: depth },
        (_, index) => `level-${String(index + 1).padStart(2, "0")}`,
      ).join("/");
      vscode.__state.existingDirectories.add(`/workspace/${path}`);
    }
    const { MAX_WORKSPACE_DIRECTORY_SCAN_DEPTH, WorkspaceFileSearchHost } =
      await import("../../src/extension/workspaceFileSearch");
    expect(MAX_WORKSPACE_DIRECTORY_SCAN_DEPTH).toBe(12);
    const workspaceFolder = vscode.__state.workspaceFolder;
    const search = new WorkspaceFileSearchHost();

    const depth11 = await search.searchFiles(
      vscode.__state.document.uri as never,
      workspaceFolder as never,
      "level-11",
      "all",
    );
    const depth12 = await search.searchFiles(
      vscode.__state.document.uri as never,
      workspaceFolder as never,
      "level-12",
      "all",
    );
    const depth13 = await search.searchFiles(
      vscode.__state.document.uri as never,
      workspaceFolder as never,
      "level-13",
      "all",
    );
    expect(depth11).toEqual([
      expect.objectContaining({ kind: "directory", fileName: "level-11" }),
    ]);
    expect(depth12).toEqual([
      expect.objectContaining({ kind: "directory", fileName: "level-12" }),
    ]);
    expect(depth13).toEqual([]);
    expect(
      vscode.__state.readDirectoryCalls.some((path) =>
        path.endsWith("/level-13"),
      ),
    ).toBe(false);
    search.dispose();
  });

  it("stops a delayed directory scan at the 150 ms time budget", async () => {
    vscode.__state.reset();
    vscode.__state.workspaceFolder = {
      uri: vscode.Uri.file("/workspace"),
      name: "workspace",
      index: 0,
    };
    for (let index = 0; index < 100; index += 1)
      vscode.__state.existingDirectories.add(
        `/workspace/time-budget-${String(index).padStart(3, "0")}`,
      );
    vscode.__state.setReadDirectoryDelay(30);
    const { MAX_WORKSPACE_DIRECTORY_SCAN_MS, WorkspaceFileSearchHost } =
      await import("../../src/extension/workspaceFileSearch");
    const search = new WorkspaceFileSearchHost();
    const workspaceFolder = vscode.__state.workspaceFolder;
    vi.useFakeTimers();
    const startedAt = Date.now();
    try {
      const pendingSearch = search.searchFiles(
        vscode.__state.document.uri as never,
        workspaceFolder as never,
        "time-budget-",
        "all",
      );
      await vi.advanceTimersByTimeAsync(MAX_WORKSPACE_DIRECTORY_SCAN_MS);
      const candidates = await pendingSearch;
      expect(Date.now() - startedAt).toBeLessThanOrEqual(
        MAX_WORKSPACE_DIRECTORY_SCAN_MS,
      );
      expect(candidates).toHaveLength(10);
      expect(vscode.__state.readDirectoryCalls.length).toBeGreaterThan(1);
    } finally {
      search.dispose();
      vi.useRealTimers();
    }
  });

  it("searches remote workspace file and directory URIs without losing authority", async () => {
    vscode.__state.reset();
    const workspaceUri = vscode.Uri.parse(
      "vscode-remote://ssh-remote+dev/remote/workspace",
    );
    const documentUri = vscode.Uri.parse(
      "vscode-remote://ssh-remote+dev/remote/workspace/docs/manual.md",
    );
    const workspaceFolder = {
      uri: workspaceUri,
      name: "remote",
      index: 0,
    };
    vscode.__state.workspaceFolder = workspaceFolder;
    vscode.__state.existingFiles.add("/remote/workspace/docs/remote guide.md");
    vscode.__state.existingDirectories.add("/remote/workspace/docs");
    vscode.__state.existingDirectories.add(
      "/remote/workspace/docs/remote-empty",
    );
    const { WorkspaceFileSearchHost } =
      await import("../../src/extension/workspaceFileSearch");
    const search = new WorkspaceFileSearchHost();

    const candidates = await search.searchFiles(
      documentUri as never,
      workspaceFolder as never,
      "remote",
      "all",
    );
    expect(candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "file",
          fileName: "remote guide.md",
          relativePath: "./remote%20guide.md",
        }),
        expect.objectContaining({
          kind: "directory",
          fileName: "remote-empty",
          relativePath: "./remote-empty/",
        }),
      ]),
    );
    search.dispose();
  });

  it("limits empty-directory discovery in a large workspace", async () => {
    vscode.__state.reset();
    vscode.__state.workspaceFolder = {
      uri: vscode.Uri.file("/workspace"),
      name: "workspace",
      index: 0,
    };
    for (let index = 0; index < 600; index += 1)
      vscode.__state.existingDirectories.add(
        `/workspace/bulk-${String(index).padStart(3, "0")}`,
      );
    const { MAX_WORKSPACE_DIRECTORY_SCAN_COUNT, WorkspaceFileSearchHost } =
      await import("../../src/extension/workspaceFileSearch");
    const workspaceFolder = vscode.__state.workspaceFolder;
    const search = new WorkspaceFileSearchHost();

    await search.searchFiles(
      vscode.__state.document.uri as never,
      workspaceFolder as never,
      "bulk-",
      "all",
    );

    expect(vscode.__state.readDirectoryCalls.length).toBeLessThanOrEqual(
      MAX_WORKSPACE_DIRECTORY_SCAN_COUNT,
    );
    search.dispose();
  });

  it("invalidates file and directory caches after create, delete, and rename events", async () => {
    vscode.__state.reset();
    vscode.__state.workspaceFolder = {
      uri: vscode.Uri.file("/workspace"),
      name: "workspace",
      index: 0,
    };
    const { WorkspaceFileSearchHost } =
      await import("../../src/extension/workspaceFileSearch");
    const workspaceFolder = vscode.__state.workspaceFolder;
    const documentUri = vscode.__state.document.uri;
    const search = new WorkspaceFileSearchHost();

    await search.searchFiles(
      documentUri as never,
      workspaceFolder as never,
      "created-empty",
      "all",
    );
    vscode.__state.existingDirectories.add("/workspace/created-empty");
    vscode.__state.emitCreateFiles();
    expect(
      await search.searchFiles(
        documentUri as never,
        workspaceFolder as never,
        "created-empty",
        "all",
      ),
    ).toEqual([
      expect.objectContaining({
        kind: "directory",
        fileName: "created-empty",
        relativePath: "../created-empty/",
      }),
    ]);

    vscode.__state.existingDirectories.delete("/workspace/created-empty");
    vscode.__state.emitDeleteFiles();
    expect(
      await search.searchFiles(
        documentUri as never,
        workspaceFolder as never,
        "created-empty",
        "all",
      ),
    ).toEqual([]);

    vscode.__state.existingDirectories.delete("/workspace/docs/empty");
    vscode.__state.existingDirectories.add("/workspace/docs/renamed-empty");
    vscode.__state.emitRenameFiles();
    expect(
      await search.searchFiles(
        documentUri as never,
        workspaceFolder as never,
        "renamed-empty",
        "all",
      ),
    ).toEqual([
      expect.objectContaining({
        kind: "directory",
        fileName: "renamed-empty",
        relativePath: "./renamed-empty/",
      }),
    ]);
    search.dispose();
  });

  it("refreshes cached file and directory candidates after external changes", async () => {
    vscode.__state.reset();
    vscode.__state.workspaceFolder = {
      uri: vscode.Uri.file("/workspace"),
      name: "workspace",
      index: 0,
    };
    const { WORKSPACE_FILE_SEARCH_CACHE_TTL_MS, WorkspaceFileSearchHost } =
      await import("../../src/extension/workspaceFileSearch");
    const workspaceFolder = vscode.__state.workspaceFolder;
    const documentUri = vscode.__state.document.uri;
    const search = new WorkspaceFileSearchHost();
    const searchExternal = (): Promise<unknown[]> =>
      search.searchFiles(
        documentUri as never,
        workspaceFolder as never,
        "external",
        "all",
      );
    vi.useFakeTimers();
    const cacheStart = Date.now();

    try {
      expect(await searchExternal()).toEqual([]);
      const initialReadCount = vscode.__state.readDirectoryCalls.length;
      vscode.__state.existingFiles.add("/workspace/docs/external-note.md");
      vscode.__state.existingDirectories.add("/workspace/docs/external-folder");

      // Changes made outside VS Code remain on the cached results until the
      // short cache lifetime expires; additional keystrokes do not rescan.
      expect(await searchExternal()).toEqual([]);
      expect(vscode.__state.findFilesCalls).toHaveLength(1);
      expect(vscode.__state.readDirectoryCalls).toHaveLength(initialReadCount);

      vi.setSystemTime(cacheStart + WORKSPACE_FILE_SEARCH_CACHE_TTL_MS);
      expect(await searchExternal()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: "file",
            fileName: "external-note.md",
          }),
          expect.objectContaining({
            kind: "directory",
            fileName: "external-folder",
          }),
        ]),
      );
      expect(vscode.__state.findFilesCalls).toHaveLength(2);
      expect(vscode.__state.readDirectoryCalls.length).toBeGreaterThan(
        initialReadCount,
      );

      vscode.__state.existingFiles.delete("/workspace/docs/external-note.md");
      vscode.__state.existingFiles.add("/workspace/docs/external-renamed.md");
      vscode.__state.existingDirectories.delete(
        "/workspace/docs/external-folder",
      );
      vscode.__state.existingDirectories.add(
        "/workspace/docs/external-renamed",
      );
      expect(
        await search.searchFiles(
          documentUri as never,
          workspaceFolder as never,
          "external-renamed",
          "all",
        ),
      ).toEqual([]);

      vi.setSystemTime(Date.now() + WORKSPACE_FILE_SEARCH_CACHE_TTL_MS);
      expect(
        await search.searchFiles(
          documentUri as never,
          workspaceFolder as never,
          "external-renamed",
          "all",
        ),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: "file",
            fileName: "external-renamed.md",
          }),
          expect.objectContaining({
            kind: "directory",
            fileName: "external-renamed",
          }),
        ]),
      );

      vscode.__state.existingFiles.delete(
        "/workspace/docs/external-renamed.md",
      );
      vscode.__state.existingDirectories.delete(
        "/workspace/docs/external-renamed",
      );
      expect(
        await search.searchFiles(
          documentUri as never,
          workspaceFolder as never,
          "external-renamed",
          "all",
        ),
      ).toHaveLength(2);

      vi.setSystemTime(Date.now() + WORKSPACE_FILE_SEARCH_CACHE_TTL_MS);
      expect(
        await search.searchFiles(
          documentUri as never,
          workspaceFolder as never,
          "external-renamed",
          "all",
        ),
      ).toEqual([]);
    } finally {
      search.dispose();
      vi.useRealTimers();
    }
  });

  it("returns no file candidates when the document is outside a workspace", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "workspace-file-search",
      requestId: "file-search:outside",
      query: "hoge",
      filter: "all",
    });
    await flush();

    expect(vscode.__state.findFilesCalls).toHaveLength(0);
    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "workspace-file-search-result",
        requestId: "file-search:outside",
        candidates: [],
      }),
    );
    provider.dispose();
  });

  it("opens a separate file and ignores its fragment", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "open-link",
      href: "./guide.md?mode=read#missing-heading",
    });
    await flush();

    const openCall = [...vscode.__state.commandCalls]
      .reverse()
      .find((call: { command: string }) => call.command === "vscode.open");
    expect(openCall?.args[0]).toMatchObject({
      fsPath: "/workspace/docs/guide.md",
      query: "",
      fragment: "",
    });
    expect(vscode.__state.userNotifications).toHaveLength(0);
    provider.dispose();
  });

  it("reports a missing local link without opening or editing anything", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "open-link",
      href: "./missing.md",
    });
    await flush();

    expect(vscode.__state.commandCalls).not.toContainEqual(
      expect.objectContaining({ command: "vscode.open" }),
    );
    expect(vscode.__state.userNotifications).toContainEqual({
      level: "warning",
      message: "Link target was not found: ./missing.md",
    });
    expect(document.getText()).toBe("# Original");
    provider.dispose();
  });

  it.each([
    "javascript:alert(1)",
    "command:workbench.action.files.openFile",
    "vscode://file/workspace/README.md",
    "vscode-insiders://file/workspace/README.md",
    "data:text/plain,unsafe",
    "//example.com/unsafe",
  ])("rejects an unsafe link without invoking an opener: %s", async (href) => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "open-link",
      href,
    });
    await flush();

    expect(vscode.__state.openExternalCalls).toHaveLength(0);
    expect(vscode.__state.commandCalls).not.toContainEqual(
      expect.objectContaining({ command: "vscode.open" }),
    );
    expect(vscode.__state.userNotifications.at(-1)).toMatchObject({
      level: "warning",
    });
    expect(document.getText()).toBe("# Original");
    provider.dispose();
  });

  it("reports a standard source editor failure with its operation id", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();

    vscode.__state.openWithError = new Error("openWith failed");
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "source",
      operationId: "source:failed",
    });
    await flush();

    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "error",
        operationId: "source:failed",
        message: "openWith failed",
      }),
    );
    provider.dispose();
  });

  it.each(["gitlab", "commonmark"] as const)(
    "persists a %s profile and acknowledges its authoritative snapshot",
    async (profile) => {
      vscode.__state.reset();
      const provider = new MarkdownMintEditorProvider(context() as never);
      const document = vscode.__state.document;
      await provider.resolveCustomTextEditor(
        document as never,
        vscode.__state.panel as never,
        {} as never,
      );
      vscode.__state.panel.webview.receive({
        protocolVersion: 1,
        type: "ready",
      });
      await flush();
      const baseVersion = document.version;
      const operationId = `profile:${profile}`;
      vscode.__state.panel.webview.receive({
        protocolVersion: 1,
        type: "set-profile",
        profile,
        baseVersion,
        operationId,
      });
      await flush();

      expect(vscode.__state.workspaceState.profile).toBe(profile);
      expect(vscode.__state.configurationUpdates).toContainEqual({
        section: "markdownMint",
        key: "profile",
        value: profile,
        target: vscode.ConfigurationTarget.Global,
      });
      expect(vscode.__state.panel.webview.messages).toContainEqual(
        expect.objectContaining({
          type: "document",
          reason: "ack",
          operationId,
          profile,
          version: document.version,
        }),
      );
      provider.dispose();
    },
  );

  it("rejects a stale profile request without changing configuration", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();
    const staleVersion = document.version;
    vscode.__state.emitExternal("# External");
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "set-profile",
      profile: "gitlab",
      baseVersion: staleVersion,
      operationId: "profile:stale",
    });
    await flush();

    expect(vscode.__state.workspaceState.profile).toBe("github");
    expect(vscode.__state.configurationUpdates).toHaveLength(0);
    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "error",
        operationId: "profile:stale",
      }),
    );
    provider.dispose();
  });

  it("suppresses unchanged dirty-only events but broadcasts real text and EOL changes", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();

    const beforeDirtyOnly = vscode.__state.panel.webview.messages.length;
    vscode.__state.emitDirtyState();
    expect(vscode.__state.panel.webview.messages.length).toBe(beforeDirtyOnly);

    vscode.__state.emitExternal("# Changed");
    const afterTextChange = vscode.__state.panel.webview.messages.length;
    expect(vscode.__state.panel.webview.messages.at(-1)).toEqual(
      expect.objectContaining({
        type: "document",
        reason: "external",
        markdown: "# Changed",
      }),
    );
    vscode.__state.emitDirtyState();
    expect(vscode.__state.panel.webview.messages.length).toBe(afterTextChange);

    vscode.__state.emitEolChange();
    expect(vscode.__state.panel.webview.messages.length).toBeGreaterThan(
      afterTextChange,
    );
    expect(vscode.__state.panel.webview.messages.at(-1)).toEqual(
      expect.objectContaining({
        type: "document",
        reason: "external",
      }),
    );
    const afterEolChange = vscode.__state.panel.webview.messages.length;
    vscode.__state.emitTextChangeWithoutChanges(
      "# Text changed without payload",
    );
    expect(vscode.__state.panel.webview.messages.length).toBeGreaterThan(
      afterEolChange,
    );
    expect(vscode.__state.panel.webview.messages.at(-1)).toEqual(
      expect.objectContaining({
        type: "document",
        reason: "external",
        markdown: "# Text changed without payload",
      }),
    );
    provider.dispose();
  });

  it("preserves untagged native Undo and Redo reasons in document snapshots", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();

    vscode.__state.emitNativeHistory(
      vscode.TextDocumentChangeReason.Undo,
      "# Native undo",
    );
    expect(vscode.__state.panel.webview.messages.at(-1)).toEqual(
      expect.objectContaining({
        type: "document",
        reason: "undo",
        markdown: "# Native undo",
      }),
    );
    vscode.__state.emitNativeHistory(
      vscode.TextDocumentChangeReason.Redo,
      "# Native redo",
    );
    expect(vscode.__state.panel.webview.messages.at(-1)).toEqual(
      expect.objectContaining({
        type: "document",
        reason: "redo",
        markdown: "# Native redo",
      }),
    );
    provider.dispose();
  });

  it("rejects a stale edit without overwriting the external source", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    const staleVersion = document.version;
    vscode.__state.emitExternal("# External");
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "edit",
      baseVersion: staleVersion,
      operationId: "edit:stale",
      markdown: "# Lost",
    });
    await flush();
    expect(document.getText()).toBe("# External");
    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "edit-rejected",
        reason: "stale",
        draftMarkdown: "# Lost",
      }),
    );
    provider.dispose();
  });

  it("opens recovery drafts as separate untitled documents", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    const original = document.getText();
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "recoverDraft",
      baseVersion: document.version,
      operationId: "recover:test",
      markdown: "# Separate draft",
    });
    await flush();
    expect(document.getText()).toBe(original);
    expect(vscode.window.activeTextEditor?.document.uri.toString()).toBe(
      "untitled:recovery.md",
    );
    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "recovery-opened",
        operationId: "recover:test",
      }),
    );
    provider.dispose();
  });

  it("uses the VS Code undo service for host undo and redo requests", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    const baseVersion = document.version;
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "edit",
      baseVersion,
      operationId: "edit:undo",
      markdown: "# Undo me",
    });
    await flush();
    const undoBaseVersion = document.version;
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "undo",
      baseVersion: undoBaseVersion,
      operationId: "undo:test",
    });
    await flush();
    expect(document.getText()).toBe("# Original");
    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "document",
        reason: "undo",
        operationId: "undo:test",
      }),
    );
    const redoBaseVersion = document.version;
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "redo",
      baseVersion: redoBaseVersion,
      operationId: "redo:test",
    });
    await flush();
    expect(document.getText()).toBe("# Undo me");
    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "document",
        reason: "redo",
        operationId: "redo:test",
      }),
    );
    provider.dispose();
  });

  it("serializes a save request and reports the authoritative dirty state", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    const baseVersion = document.version;
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "edit",
      baseVersion,
      operationId: "edit:save",
      markdown: "# Save me",
    });
    await flush();
    expect(document.isDirty).toBe(true);
    const saveVersion = document.version;
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "save",
      baseVersion: saveVersion,
      operationId: "save:test",
    });
    await flush();
    expect(document.isDirty).toBe(false);
    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "save-result",
        operationId: "save:test",
        saved: true,
        version: document.version,
        isDirty: false,
      }),
    );
    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "document",
        reason: "save",
        operationId: "save:test",
      }),
    );
    provider.dispose();
  });

  it("keeps a successful save distinct from input that lands while it is running", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();

    let markStarted!: () => void;
    let releaseSave!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const saveGate = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    document.save = async (): Promise<boolean> => {
      document.isDirty = false;
      markStarted();
      await saveGate;
      return true;
    };
    const requestedVersion = document.version;
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "save",
      baseVersion: requestedVersion,
      operationId: "save:during-edit",
    });
    await started;

    vscode.__state.emitTextChangeWithoutChanges("# Typed during save");
    releaseSave();
    await flush();
    await flush();

    const result = vscode.__state.panel.webview.messages.find(
      (message): message is Extract<HostMessage, { type: "save-result" }> =>
        isHostMessage(message) &&
        message.type === "save-result" &&
        message.operationId === "save:during-edit",
    );
    if (!result) throw new Error("Expected the save result message.");
    expect(document.getText()).toBe("# Typed during save");
    expect(result).toMatchObject({
      type: "save-result",
      operationId: "save:during-edit",
      saved: true,
      requestedVersion,
      version: document.version,
      isDirty: true,
    });
    expect(result.savedVersion).toBeUndefined();
    expect(vscode.__state.userNotifications).toHaveLength(0);
    provider.dispose();
  });

  it("waits for the save VS Code is already running instead of reporting a failure", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    const webview = vscode.__state.panel.webview;
    webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();
    document.replaceText("# Saved by VS Code");
    const requestedVersion = document.version;
    // VS Code refuses a second save while the first runs its participants.
    document.save = async (): Promise<boolean> => false;
    webview.receive({
      protocolVersion: 1,
      type: "save",
      baseVersion: requestedVersion,
      operationId: "save:running",
    });
    await flush();
    const saveResult = (): unknown =>
      webview.messages.find(
        (message) => isHostMessage(message) && message.type === "save-result",
      );
    expect(saveResult()).toBeUndefined();

    // Waiting must not hold up edits or settle on another document's save.
    webview.receive({
      protocolVersion: 1,
      type: "edit",
      baseVersion: document.version,
      operationId: "edit:while-saving",
      markdown: "# Saved by VS Code!",
    });
    await flush();
    expect(document.getText()).toBe("# Saved by VS Code!");
    vscode.__state.emitDidSave(
      vscode.__state.createDocument("/workspace/docs/other.md", "# Other"),
    );
    await flush();
    expect(saveResult()).toBeUndefined();

    vscode.__state.emitDidSave();
    await flush();
    expect(saveResult()).toMatchObject({
      operationId: "save:running",
      saved: true,
      requestedVersion,
      savedVersion: document.version,
      isDirty: false,
    });
    expect(vscode.__state.userNotifications).toHaveLength(0);
    provider.dispose();
  });

  it("reports a real save failure without claiming that the source was saved", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    await flush();
    document.replaceText("# Still unsaved");
    const requestedVersion = document.version;
    document.save = async (): Promise<boolean> => false;
    vi.useFakeTimers();
    vscode.__state.panel.webview.receive({
      protocolVersion: 1,
      type: "save",
      baseVersion: requestedVersion,
      operationId: "save:failed",
    });
    await vi.advanceTimersByTimeAsync(10_000);
    vi.useRealTimers();

    expect(document.getText()).toBe("# Still unsaved");
    expect(vscode.__state.panel.webview.messages).toContainEqual(
      expect.objectContaining({
        type: "save-result",
        operationId: "save:failed",
        saved: false,
        requestedVersion,
        isDirty: true,
      }),
    );
    expect(
      vscode.__state.userNotifications.some(
        (entry: { level: string; message: string }) =>
          entry.level === "error" && entry.message.includes("did not save"),
      ),
    ).toBe(true);
    expect(
      vscode.__state.outputLines.some((line: string) =>
        line.startsWith("[save]"),
      ),
    ).toBe(true);
    provider.dispose();
  });

  it("returns safe save formatting edits only when format-on-save is enabled", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    vscode.__state.workspaceState.formatOnSave = true;
    document.replaceText("# Unfinished");
    const edits = await vscode.__state.runSave();
    expect(Array.isArray(edits)).toBe(true);
    expect(stateCount(provider)).toBe(0);
    provider.dispose();
  });

  it("rebroadcasts typography changes without changing the Markdown profile", async () => {
    vscode.__state.reset();
    const provider = new MarkdownMintEditorProvider(context() as never);
    const document = vscode.__state.document;
    await provider.resolveCustomTextEditor(
      document as never,
      vscode.__state.panel as never,
      {} as never,
    );
    vscode.__state.panel.webview.receive({ protocolVersion: 1, type: "ready" });
    const before = vscode.__state.panel.webview.messages.length;
    vscode.__state.emitConfiguration("markdown.preview.fontSize");
    expect(vscode.__state.panel.webview.messages.length).toBeGreaterThan(
      before,
    );
    expect(vscode.__state.panel.webview.messages.at(-1)).toEqual(
      expect.objectContaining({
        type: "document",
        reason: "external",
        profile: "github",
      }),
    );
    provider.dispose();
  });

  it("resolves nested local image paths in the native MarkdownIt adapter", () => {
    const markdownIt = extendMarkdownIt(new MarkdownIt());
    const env = {
      currentDocument: vscode.__state.document.uri,
      resourceProvider: {
        asWebviewUri(uri: unknown): unknown {
          return vscode.Uri.parse(
            `vscode-resource:${(uri as { fsPath: string }).fsPath}`,
          );
        },
      },
    };
    const tokens = markdownIt.parse("![alt](assets/images/icon.png)", env);
    const html = markdownIt.renderer.render(tokens, markdownIt.options, env);
    expect(html).toContain(
      'src="vscode-resource:/workspace/docs/assets/images/icon.png"',
    );
  });

  it("uses the shared heading anchor order in the native Markdown preview", () => {
    const markdownIt = extendMarkdownIt(new MarkdownIt());
    const source = ["# A", "> [!NOTE]\n> # A", "# A"].join("\n\n");
    const tokens = markdownIt.parse(source, {
      currentDocument: vscode.__state.document.uri,
    });
    const html = markdownIt.renderer.render(tokens, markdownIt.options, {
      currentDocument: vscode.__state.document.uri,
    });
    const ids = Array.from(
      html.matchAll(/<h[1-6][^>]*\bid="([^"]+)"/g),
      (match) => match[1],
    );
    expect(ids).toEqual(["a", "a-1", "a-2"]);
  });
});
