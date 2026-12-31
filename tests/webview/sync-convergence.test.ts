import { describe, expect, it } from "vitest";
import type { SyncMessage } from "../../src/webview/editor";
import { SyncController } from "../../src/webview/editor";

/** Deterministic generator so that a failing seed can be replayed. */
function randomSource(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((state / 2_147_483_648) * limit);
  };
}

/**
 * Model of one Webview editing a document that another program also changes.
 * Messages wait in `outbox`, so acknowledgements and external changes arrive
 * in every order that the asynchronous host transport allows.
 */
class SyncModel {
  public host: string;
  public local: string;
  public version = 1;
  public readonly sync: SyncController;
  private readonly outbox: SyncMessage[] = [];

  public constructor(initial: string) {
    this.host = initial;
    this.local = initial;
    this.sync = new SyncController(
      1,
      { postMessage: (message) => this.outbox.push(message as SyncMessage) },
      initial,
    );
  }

  public get hasMessages(): boolean {
    return this.outbox.length > 0;
  }

  public typeLocally(line: number, token: string): void {
    this.local = appendToLine(this.local, line, token);
    this.sync.enqueue(this.local);
  }

  public changeExternally(line: number, token: string): void {
    this.host = appendToLine(this.host, line, token);
    this.version += 1;
  }

  /** Let the host process the oldest edit and deliver its answer. */
  public deliver(): void {
    const edit = this.outbox.shift();
    if (!edit) return;
    if (edit.baseVersion === this.version) {
      this.host = edit.markdown;
      this.version += 1;
      this.sync.acknowledge(edit.operationId, this.version, this.host);
      return;
    }
    const result = this.sync.rebaseRejected(
      edit.operationId,
      this.version,
      this.host,
      this.local,
    );
    if (result.kind === "ignored") return;
    this.local = result.markdown;
    if (result.kind === "merged") this.sync.enqueue(this.local);
  }

  /** The host also broadcasts external changes that no edit collided with. */
  private receiveExternalSnapshot(): void {
    if (this.sync.hasBlockedConflict || this.sync.version === this.version)
      return;
    const result = this.sync.reconcileExternal(
      this.version,
      this.host,
      this.local,
    );
    this.local = result.markdown;
    if (result.kind === "merged") this.sync.enqueue(this.local);
  }

  public settle(): void {
    for (let turn = 0; ; turn += 1) {
      if (turn > 50) throw new Error("Synchronization did not settle");
      if (!this.hasMessages) this.receiveExternalSnapshot();
      if (!this.hasMessages) return;
      this.deliver();
    }
  }
}

function appendToLine(source: string, line: number, token: string): string {
  const lines = source.split("\n");
  lines[line] = `${lines[line]} ${token}`;
  return lines.join("\n");
}

const lineCount = 12;
const initial = Array.from(
  { length: lineCount },
  (_, line) => `line ${line}`,
).join("\n");

describe("synchronization with interleaved external changes", () => {
  it("never loses local or external input", () => {
    let converged = 0;
    let conflicted = 0;
    for (let seed = 1; seed <= 400; seed += 1) {
      const random = randomSource(seed);
      const model = new SyncModel(initial);
      const localTokens: string[] = [];
      const externalTokens: string[] = [];
      for (let step = 0; step < 14; step += 1) {
        const action = random(4);
        if (action <= 1) {
          const token = `L${step}`;
          localTokens.push(token);
          model.typeLocally(random(lineCount), token);
        } else if (action === 2) {
          const token = `E${step}`;
          externalTokens.push(token);
          model.changeExternally(random(lineCount), token);
        } else model.deliver();
      }
      model.settle();

      const words = (source: string): string[] => source.split(/\s+/u);
      const label = `seed ${seed}`;
      // External input always stays in the host document.
      expect(words(model.host), label).toEqual(
        expect.arrayContaining(externalTokens),
      );
      if (model.sync.hasBlockedConflict) {
        // An overlap stops sending and keeps the complete local draft.
        conflicted += 1;
        expect(words(model.sync.blockedDraft ?? ""), label).toEqual(
          expect.arrayContaining(localTokens),
        );
        expect(model.sync.hasPending, label).toBe(false);
      } else {
        converged += 1;
        expect(words(model.host), label).toEqual(
          expect.arrayContaining(localTokens),
        );
        expect(model.host, label).toBe(model.local);
      }
    }
    // Both outcomes must be exercised for the assertions above to mean much.
    expect(converged).toBeGreaterThan(50);
    expect(conflicted).toBeGreaterThan(50);
  });
});
