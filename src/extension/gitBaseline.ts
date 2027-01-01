import * as vscode from "vscode";
import { isSafeMarkdownSource } from "../shared/protocol";

/** The parts of the built-in Git extension API (version 1) used here. */
interface GitRepository {
  /** Identifies the repository; the API wraps it in a new object every time. */
  readonly rootUri: vscode.Uri;
  readonly state: { readonly onDidChange: vscode.Event<void> };
  show(ref: string, path: string): Promise<string>;
}
interface GitApi {
  readonly repositories: readonly GitRepository[];
  readonly onDidOpenRepository: vscode.Event<GitRepository>;
  readonly onDidCloseRepository: vscode.Event<GitRepository>;
  getRepository(uri: vscode.Uri): GitRepository | null;
}
interface GitExtension {
  readonly enabled: boolean;
  readonly onDidChangeEnablement: vscode.Event<boolean>;
  getAPI(version: 1): GitApi;
}

interface TrackedFile {
  readonly uri: vscode.Uri;
  owners: number;
  markdown: string | undefined;
  reading: boolean;
  /** The repository changed while the content was being read. */
  stale: boolean;
}

/**
 * Keeps the staged content of every open document, which is what VS Code's own
 * change markers compare against. The built-in Git extension does all Git work;
 * without it, or outside a repository, documents simply have no baseline.
 */
export class GitBaselineHost implements vscode.Disposable {
  private readonly files = new Map<string, TrackedFile>();
  private readonly subscriptions: vscode.Disposable[] = [];
  private readonly repositories = new Map<string, vscode.Disposable>();
  private apiSubscriptions: vscode.Disposable[] = [];
  private api: GitApi | undefined;
  private connecting: Promise<void> | undefined;
  private disposed = false;

  public constructor(
    private readonly baselineChanged: (uri: vscode.Uri) => void,
  ) {
    this.subscriptions.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (!event.affectsConfiguration("scm.diffDecorations")) return;
        for (const file of this.files.values()) this.baselineChanged(file.uri);
      }),
    );
  }

  public dispose(): void {
    this.disposed = true;
    this.files.clear();
    this.disconnect();
    for (const subscription of this.subscriptions.splice(0))
      subscription.dispose();
  }

  /** Follow one document until the returned registration is disposed. */
  public track(uri: vscode.Uri): vscode.Disposable {
    const key = uri.toString();
    let file = this.files.get(key);
    if (!file) {
      file = {
        uri,
        owners: 0,
        markdown: undefined,
        reading: false,
        stale: false,
      };
      this.files.set(key, file);
    }
    const tracked = file;
    tracked.owners += 1;
    this.connecting ??= this.connect().catch(() => undefined);
    void this.connecting.then(() => this.refresh(tracked));
    let released = false;
    return new vscode.Disposable(() => {
      if (released) return;
      released = true;
      tracked.owners -= 1;
      if (tracked.owners === 0 && this.files.get(key) === tracked)
        this.files.delete(key);
    });
  }

  public baseline(uri: vscode.Uri): string | undefined {
    // Follow the switch that hides the same markers in VS Code's text editor.
    const decorations = vscode.workspace
      .getConfiguration("scm", uri)
      .get<string>("diffDecorations", "all");
    if (decorations !== "all" && decorations !== "gutter") return undefined;
    return this.files.get(uri.toString())?.markdown;
  }

  private async connect(): Promise<void> {
    const extension =
      vscode.extensions.getExtension<GitExtension>("vscode.git");
    if (!extension) return;
    const git = await extension.activate();
    if (this.disposed) return;
    this.subscriptions.push(
      git.onDidChangeEnablement(() => this.useExtension(git)),
    );
    this.useExtension(git);
  }

  private useExtension(git: GitExtension): void {
    this.disconnect();
    if (git.enabled) {
      const api = git.getAPI(1);
      this.api = api;
      this.apiSubscriptions = [
        api.onDidOpenRepository((repository) => {
          this.follow(repository);
          this.refreshAll();
        }),
        api.onDidCloseRepository((repository) => {
          const root = repository.rootUri.toString();
          this.repositories.get(root)?.dispose();
          this.repositories.delete(root);
          this.refreshAll();
        }),
      ];
      for (const repository of api.repositories) this.follow(repository);
    }
    this.refreshAll();
  }

  private follow(repository: GitRepository): void {
    const root = repository.rootUri.toString();
    if (this.repositories.has(root)) return;
    this.repositories.set(
      root,
      repository.state.onDidChange(() => {
        for (const file of this.files.values())
          if (this.api?.getRepository(file.uri)?.rootUri.toString() === root)
            void this.refresh(file);
      }),
    );
  }

  private disconnect(): void {
    this.api = undefined;
    for (const subscription of this.apiSubscriptions.splice(0))
      subscription.dispose();
    for (const subscription of this.repositories.values())
      subscription.dispose();
    this.repositories.clear();
  }

  private refreshAll(): void {
    for (const file of this.files.values()) void this.refresh(file);
  }

  /** Read the staged content, again if Git changed during the read. */
  private async refresh(file: TrackedFile): Promise<void> {
    if (file.reading) {
      file.stale = true;
      return;
    }
    file.reading = true;
    let markdown: string | undefined;
    do {
      file.stale = false;
      markdown = await this.read(file.uri);
    } while (file.stale);
    file.reading = false;
    if (
      this.files.get(file.uri.toString()) !== file ||
      file.markdown === markdown
    )
      return;
    file.markdown = markdown;
    this.baselineChanged(file.uri);
  }

  private async read(uri: vscode.Uri): Promise<string | undefined> {
    if (uri.scheme !== "file") return undefined;
    const repository = this.api?.getRepository(uri);
    if (!repository) return undefined;
    try {
      // An empty ref names the index. It has no entry for untracked files and
      // no single entry for files in a merge conflict; both reject here.
      const text = await repository.show("", uri.fsPath);
      return isSafeMarkdownSource(text) ? text : undefined;
    } catch {
      return undefined;
    }
  }
}
