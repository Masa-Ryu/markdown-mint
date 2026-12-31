import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const vscode = vi.hoisted(() => {
  class Uri {
    public readonly query = "";
    public readonly fragment = "";
    public constructor(
      public readonly scheme: string,
      public readonly authority: string,
      public readonly path: string,
    ) {}
    public static file(path: string): Uri {
      return new Uri("file", "", path);
    }
    public static joinPath(base: Uri, ...parts: string[]): Uri {
      const segments: string[] = [];
      for (const part of [base.path, ...parts].join("/").split("/")) {
        if (part === "..") segments.pop();
        else if (part && part !== ".") segments.push(part);
      }
      return new Uri(base.scheme, base.authority, `/${segments.join("/")}`);
    }
    public with(): Uri {
      return this;
    }
    public toString(): string {
      return `${this.scheme}://${this.authority}${this.path}`;
    }
  }
  class RelativePattern {
    public constructor(
      public readonly base: { uri: Uri },
      public readonly pattern: string,
    ) {}
  }
  interface Watcher {
    readonly root: string;
    readonly ignoreChange: boolean;
    disposed: boolean;
    create?: (uri: Uri) => void;
    remove?: (uri: Uri) => void;
  }
  const state = {
    files: new Set<string>(),
    excludes: {} as Record<string, boolean>,
    watchers: [] as Watcher[],
    findFilesRoots: [] as string[],
    folderListeners: [] as Array<() => void>,
    findFiles: undefined as ((root: string) => Promise<Uri[]>) | undefined,
  };
  const listFiles = (root: string): Uri[] =>
    [...state.files]
      .filter((path) => path.startsWith(`${root}/`))
      .map((path) => Uri.file(path));
  const disposable = { dispose: (): void => undefined };
  return {
    Uri,
    RelativePattern,
    FileType: { File: 1, Directory: 2 },
    workspace: {
      createFileSystemWatcher(
        pattern: RelativePattern,
        _ignoreCreate: boolean,
        ignoreChange: boolean,
      ) {
        const watcher: Watcher = {
          root: pattern.base.uri.path,
          ignoreChange,
          disposed: false,
        };
        state.watchers.push(watcher);
        return {
          onDidCreate(listener: (uri: Uri) => void) {
            watcher.create = listener;
            return disposable;
          },
          onDidDelete(listener: (uri: Uri) => void) {
            watcher.remove = listener;
            return disposable;
          },
          dispose() {
            watcher.disposed = true;
          },
        };
      },
      onDidChangeWorkspaceFolders(listener: () => void) {
        state.folderListeners.push(listener);
        return disposable;
      },
      getConfiguration: () => ({ get: () => state.excludes }),
      findFiles(pattern: RelativePattern): Promise<Uri[]> {
        const root = pattern.base.uri.path;
        state.findFilesRoots.push(root);
        return state.findFiles?.(root) ?? Promise.resolve(listFiles(root));
      },
      fs: { readDirectory: async () => [] },
    },
    __state: state,
    __listFiles: listFiles,
  };
});

vi.mock("vscode", () => vscode);

import {
  WORKSPACE_FILE_SEARCH_CACHE_TTL_MS,
  WorkspaceFileSearchHost,
} from "../../src/extension/workspaceFileSearch";

const { __state: state, Uri } = vscode;
const folderA = { uri: Uri.file("/a"), name: "a", index: 0 };
const folderB = { uri: Uri.file("/b"), name: "b", index: 1 };

describe("WorkspaceFileSearchHost invalidation", () => {
  let host: WorkspaceFileSearchHost;
  const names = async (
    query: string,
    folder = folderA,
    filter: "all" | "image" = "all",
  ): Promise<string[]> =>
    (
      await host.searchFiles(
        Uri.joinPath(folder.uri, "doc.md") as never,
        folder as never,
        query,
        filter,
      )
    ).map((candidate) => candidate.fileName);
  const watcherFor = (root: string) => {
    const watcher = state.watchers.find(
      (candidate) => candidate.root === root && !candidate.disposed,
    );
    if (!watcher) throw new Error(`no active watcher for ${root}`);
    return watcher;
  };

  beforeEach(() => {
    // Freeze the clock so that only invalidation, not the TTL, can refresh.
    vi.useFakeTimers({ toFake: ["Date"] });
    state.files = new Set(["/a/doc.md", "/a/old.png", "/b/doc.md"]);
    state.excludes = {};
    state.watchers = [];
    state.findFilesRoots = [];
    state.folderListeners = [];
    state.findFiles = undefined;
    host = new WorkspaceFileSearchHost();
  });

  afterEach(() => {
    host.dispose();
    vi.useRealTimers();
  });

  it("reflects an external rename reported as delete and create", async () => {
    expect(await names("old", folderA, "image")).toEqual(["old.png"]);
    expect(await names("old")).toEqual(["old.png"]);
    state.files.delete("/a/old.png");
    state.files.add("/a/new.png");
    watcherFor("/a").remove?.(Uri.file("/a/old.png"));
    watcherFor("/a").create?.(Uri.file("/a/new.png"));

    for (const filter of ["image", "all"] as const) {
      expect(await names("old", folderA, filter)).toEqual([]);
      expect(await names("new", folderA, filter)).toEqual(["new.png"]);
    }
    expect(state.findFilesRoots).toEqual(["/a", "/a"]);
    expect(watcherFor("/a").ignoreChange).toBe(true);
  });

  it("drops children when only their deleted folder is reported", async () => {
    state.files.add("/a/assets/logo.png");
    expect(await names("logo")).toEqual(["logo.png"]);
    state.files.delete("/a/assets/logo.png");
    watcherFor("/a").remove?.(Uri.file("/a/assets"));
    expect(await names("logo")).toEqual([]);
  });

  it("coalesces event bursts and leaves other roots cached", async () => {
    await names("doc");
    await names("doc", folderB);
    for (let index = 0; index < 1_000; index += 1)
      watcherFor("/a").create?.(Uri.file(`/a/file-${index}.md`));
    expect(state.findFilesRoots).toEqual(["/a", "/b"]);

    await Promise.all([names("doc"), names("do"), names("doc", folderB)]);
    await names("doc");
    expect(state.findFilesRoots).toEqual(["/a", "/b", "/a"]);
    expect(state.watchers).toHaveLength(2);
  });

  it("ignores events for paths that never become candidates", async () => {
    state.excludes = { "**/dist": true };
    await names("doc");
    for (const path of [
      "/a/.git/index.lock",
      "/a/node_modules/pkg/index.js",
      "/a/dist/out.js",
    ])
      watcherFor("/a").create?.(Uri.file(path));
    await names("doc");
    expect(state.findFilesRoots).toEqual(["/a"]);
  });

  it("invalidates only the roots containing an explicit resource", async () => {
    await names("doc");
    await names("doc", folderB);
    state.files.add("/a/images/drop.png");
    host.invalidate(Uri.file("/a/images") as never);
    expect(await names("drop", folderA, "image")).toEqual(["drop.png"]);
    await names("doc", folderB);
    expect(state.findFilesRoots).toEqual(["/a", "/b", "/a"]);
  });

  it.each(["resolve", "reject"] as const)(
    "keeps the newer cache when an invalidated discovery settles late (%s)",
    async (outcome) => {
      let settle: () => void = () => undefined;
      state.findFiles = () =>
        new Promise((resolve, reject) => {
          settle =
            outcome === "resolve"
              ? () => resolve([Uri.file("/a/stale.md")])
              : () => reject(new Error("provider disconnected"));
        });
      const stale = names("stale");
      const staleWarmup = host.warmup(
        Uri.file("/a/doc.md") as never,
        folderA as never,
      );
      state.findFiles = undefined;
      state.files.add("/a/fresh.md");
      watcherFor("/a").create?.(Uri.file("/a/fresh.md"));
      expect(await names("fresh")).toEqual(["fresh.md"]);

      settle();
      await Promise.all([stale, staleWarmup]);
      expect(await names("fresh")).toEqual(["fresh.md"]);
      expect(await names("stale")).toEqual([]);
      expect(state.findFilesRoots).toEqual(["/a", "/a"]);
    },
  );

  it("retries after a failed discovery", async () => {
    state.findFiles = () => Promise.reject(new Error("offline"));
    expect(await names("doc")).toEqual([]);
    state.findFiles = undefined;
    expect(await names("doc")).toEqual(["doc.md"]);
  });

  it("keeps the timed refresh when no event arrives", async () => {
    await names("doc");
    state.files.add("/a/unwatched.md");
    expect(await names("unwatched")).toEqual([]);
    vi.setSystemTime(Date.now() + WORKSPACE_FILE_SEARCH_CACHE_TTL_MS);
    expect(await names("unwatched")).toEqual(["unwatched.md"]);
  });

  it("releases watchers with their folders and on dispose", async () => {
    await names("doc");
    for (const listener of state.folderListeners) listener();
    expect(state.watchers.map((watcher) => watcher.disposed)).toEqual([true]);
    await names("doc");
    expect(state.watchers).toHaveLength(2);

    host.dispose();
    expect(state.watchers.every((watcher) => watcher.disposed)).toBe(true);
    const scans = state.findFilesRoots.length;
    expect(await names("doc")).toEqual([]);
    await host.warmup(Uri.file("/a/doc.md") as never, folderA as never);
    expect(state.findFilesRoots).toHaveLength(scans);
    expect(state.watchers).toHaveLength(2);
  });
});
