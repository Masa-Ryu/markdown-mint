import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const host = vi.hoisted(() => {
  class Emitter<T> {
    readonly listeners = new Set<(value: T) => void>();
    readonly event = (listener: (value: T) => void) => {
      this.listeners.add(listener);
      return { dispose: () => void this.listeners.delete(listener) };
    };
    fire(value: T): void {
      for (const listener of [...this.listeners]) listener(value);
    }
  }
  return {
    Emitter,
    configuration: new Emitter<{
      affectsConfiguration(section: string): boolean;
    }>(),
    decorations: "all",
    extension: undefined as unknown,
  };
});
vi.mock("vscode", () => ({
  Disposable: class {
    constructor(readonly dispose: () => void) {}
  },
  workspace: {
    onDidChangeConfiguration: host.configuration.event,
    getConfiguration: () => ({ get: () => host.decorations }),
  },
  extensions: { getExtension: () => host.extension },
}));
const { GitBaselineHost } = await import("../../src/extension/gitBaseline");

function file(path: string, scheme = "file") {
  return { scheme, fsPath: path, toString: () => `${scheme}://${path}` };
}

class Repository {
  readonly changed = new host.Emitter<void>();
  readonly state = { onDidChange: this.changed.event };
  readonly index = new Map<string, string>();
  reads = 0;
  gate: Promise<void> | undefined;
  constructor(readonly root: string) {}
  async show(ref: string, path: string): Promise<string> {
    this.reads += 1;
    const text = this.index.get(path);
    await this.gate;
    if (ref !== "" || text === undefined) throw new Error("not in the index");
    return text;
  }
}

/** The real API returns a new wrapper object for every repository access. */
function wrap(repository: Repository) {
  return {
    rootUri: file(repository.root),
    state: repository.state,
    show: (ref: string, path: string) => repository.show(ref, path),
  };
}

class Git {
  enabled = true;
  readonly enablement = new host.Emitter<boolean>();
  readonly onDidChangeEnablement = this.enablement.event;
  readonly opened = new host.Emitter<ReturnType<typeof wrap>>();
  readonly closed = new host.Emitter<ReturnType<typeof wrap>>();
  repositories: Repository[] = [];
  getAPI() {
    return {
      repositories: this.repositories.map(wrap),
      onDidOpenRepository: this.opened.event,
      onDidCloseRepository: this.closed.event,
      getRepository: (uri: { fsPath: string }) => {
        const found = this.repositories.find(({ root }) =>
          uri.fsPath.startsWith(root),
        );
        return found ? wrap(found) : null;
      },
    };
  }
}

const settle = () => new Promise((done) => setTimeout(done, 0));

describe("GitBaselineHost", () => {
  let git: Git;
  let repository: Repository;
  let changes: string[];
  let baselines: InstanceType<typeof GitBaselineHost>;
  const note = file("/repo/note.md");

  beforeEach(() => {
    git = new Git();
    repository = new Repository("/repo");
    repository.index.set("/repo/note.md", "staged\n");
    git.repositories = [repository];
    host.decorations = "all";
    host.extension = { activate: async () => git };
    changes = [];
    baselines = new GitBaselineHost((uri) => changes.push(uri.toString()));
  });

  afterEach(() => baselines.dispose());

  it("reads the staged content and follows repository changes", async () => {
    baselines.track(note as never);
    await settle();
    expect(baselines.baseline(note as never)).toBe("staged\n");
    expect(changes).toEqual(["file:///repo/note.md"]);

    repository.changed.fire();
    await settle();
    expect(changes).toHaveLength(1);

    repository.index.set("/repo/note.md", "staged again\n");
    repository.changed.fire();
    await settle();
    expect(baselines.baseline(note as never)).toBe("staged again\n");
    expect(changes).toHaveLength(2);

    repository.index.delete("/repo/note.md");
    repository.changed.fire();
    await settle();
    expect(baselines.baseline(note as never)).toBeUndefined();
  });

  it("has no baseline for untracked, outside, or virtual files", async () => {
    const files = [
      file("/repo/new.md"),
      file("/elsewhere/note.md"),
      file("/repo/note.md", "git"),
    ];
    for (const uri of files) baselines.track(uri as never);
    await settle();
    for (const uri of files)
      expect(baselines.baseline(uri as never)).toBeUndefined();
    expect(changes).toEqual([]);
  });

  it("works without the Git extension and when it fails to start", async () => {
    host.extension = undefined;
    baselines.track(note as never);
    await settle();
    expect(baselines.baseline(note as never)).toBeUndefined();

    host.extension = { activate: () => Promise.reject(new Error("no git")) };
    const failing = new GitBaselineHost(() => undefined);
    failing.track(note as never);
    await settle();
    expect(failing.baseline(note as never)).toBeUndefined();
    failing.dispose();
  });

  it("follows repositories that open or close later and enablement", async () => {
    git.repositories = [];
    baselines.track(note as never);
    await settle();
    expect(baselines.baseline(note as never)).toBeUndefined();

    git.repositories = [repository];
    git.opened.fire(wrap(repository));
    await settle();
    expect(baselines.baseline(note as never)).toBe("staged\n");

    git.enabled = false;
    git.enablement.fire(false);
    await settle();
    expect(baselines.baseline(note as never)).toBeUndefined();
    expect(repository.changed.listeners.size).toBe(0);

    git.enabled = true;
    git.enablement.fire(true);
    await settle();
    expect(baselines.baseline(note as never)).toBe("staged\n");

    git.repositories = [];
    git.closed.fire(wrap(repository));
    await settle();
    expect(baselines.baseline(note as never)).toBeUndefined();
  });

  it("reads once more when the repository changes during a read", async () => {
    let open = (): void => undefined;
    repository.gate = new Promise((done) => (open = done));
    baselines.track(note as never);
    await settle();
    repository.index.set("/repo/note.md", "newer\n");
    repository.changed.fire();
    repository.changed.fire();
    open();
    await settle();
    expect(repository.reads).toBe(2);
    expect(baselines.baseline(note as never)).toBe("newer\n");
    expect(changes).toHaveLength(1);
  });

  it("stops following a file once every owner has released it", async () => {
    const first = baselines.track(note as never);
    const second = baselines.track(note as never);
    await settle();
    first.dispose();
    first.dispose();
    expect(baselines.baseline(note as never)).toBe("staged\n");
    second.dispose();
    expect(baselines.baseline(note as never)).toBeUndefined();
    const { reads } = repository;
    repository.changed.fire();
    await settle();
    expect(repository.reads).toBe(reads);
  });

  it("follows the VS Code setting for change decorations", async () => {
    baselines.track(note as never);
    await settle();
    for (const [value, visible] of [
      ["none", false],
      ["overview", false],
      ["minimap", false],
      ["gutter", true],
    ] as const) {
      host.decorations = value;
      expect(baselines.baseline(note as never) !== undefined).toBe(visible);
    }
    changes.length = 0;
    host.configuration.fire({
      affectsConfiguration: (section) => section === "scm.diffDecorations",
    });
    host.configuration.fire({ affectsConfiguration: () => false });
    expect(changes).toEqual(["file:///repo/note.md"]);
  });

  it("releases every listener when disposed", async () => {
    baselines.track(note as never);
    await settle();
    baselines.dispose();
    expect(repository.changed.listeners.size).toBe(0);
    expect(git.opened.listeners.size + git.closed.listeners.size).toBe(0);
    expect(git.enablement.listeners.size).toBe(0);
  });
});
