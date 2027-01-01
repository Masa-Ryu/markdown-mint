import { afterEach, describe, expect, it, vi } from "vitest";
import { parseMarkdown, schema } from "../../src/core";
import { locateSourceChanges } from "../../src/core/sourceChanges";
import { isHostMessage } from "../../src/shared/protocol";
import { createCoreBridge } from "../../src/webview/main";
import { createEditorApp } from "../../src/webview/editor";
import { markPositions } from "../../src/webview/gitChanges";

function startEditor(markdown: string) {
  const root = document.createElement("div");
  document.body.replaceChildren(root);
  const messages: Array<{ type?: string }> = [];
  const app = createEditorApp({
    root,
    core: createCoreBridge(),
    vscode: {
      postMessage: (message) => messages.push(message as { type?: string }),
    },
    initialDocument: { markdown, version: 1, profile: "github" },
  });
  const send = (message: object): void => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { protocolVersion: 1, ...message },
      }),
    );
  };
  const marks = (): string[] => {
    const { state } = app.view;
    const plugin = state.plugins.find((candidate) =>
      String((candidate as unknown as { key: string }).key).startsWith(
        "markdownMintGitChanges",
      ),
    )!;
    return (
      plugin.getState(state) as Array<{ position: number; kind: string }>
    ).map(
      ({ position, kind }) =>
        `${kind}: ${state.doc.nodeAt(position)!.textContent}`,
    );
  };
  return { app, messages, send, marks };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("Git changes in the editor", () => {
  it("validates the baseline message", () => {
    const message = { protocolVersion: 1, type: "git-baseline" };
    expect(isHostMessage(message)).toBe(true);
    expect(isHostMessage({ ...message, markdown: "# A" })).toBe(true);
    expect(isHostMessage({ ...message, markdown: 1 })).toBe(false);
  });

  it("marks changes without editing the document", () => {
    const { app, messages, send, marks } = startEditor("A\n\nB2\n\nC\n");
    const before = app.view.state.doc;
    const html = app.view.dom.innerHTML;
    messages.length = 0;
    send({ type: "git-baseline", markdown: "A\n\nB\n" });
    expect(marks()).toEqual(["modified: B2", "modified: C"]);
    expect(app.view.state.doc).toBe(before);
    expect(app.view.dom.innerHTML).toBe(html);
    expect(messages).toEqual([]);

    send({ type: "git-baseline", markdown: "A\n\nB2\n\nC\n" });
    expect(marks()).toEqual([]);
    send({ type: "git-baseline", markdown: "A\n" });
    expect(marks()).toEqual(["added: B2", "added: C"]);
    send({ type: "git-baseline" });
    expect(marks()).toEqual([]);
    app.destroy();
  });

  it("keeps markers on their blocks while typing and then compares again", () => {
    vi.useFakeTimers();
    const { app, send, marks } = startEditor("A\n\nB\n\nC\n");
    send({ type: "git-baseline", markdown: "A\n\nB\n" });
    expect(marks()).toEqual(["added: C"]);
    const { view } = app;
    view.dispatch(view.state.tr.insertText("x", 1));
    expect(marks()).toEqual(["added: C"]);
    vi.advanceTimersByTime(300);
    expect(marks()).toEqual(["modified: xA", "added: C"]);
    view.dispatch(view.state.tr.delete(1, 2));
    vi.advanceTimersByTime(300);
    expect(marks()).toEqual(["added: C"]);
    app.destroy();
  });

  it("compares again when only the hidden source changed", () => {
    vi.useFakeTimers();
    const { app, send, marks } = startEditor("* A\n\nB\n");
    send({ type: "git-baseline", markdown: "* A\n\nB\n" });
    expect(marks()).toEqual([]);
    send({
      type: "document",
      markdown: "- A\n\nB\n",
      version: 2,
      profile: "github",
      reason: "external",
    });
    vi.advanceTimersByTime(300);
    expect(marks()).toEqual(["modified: A"]);
    app.destroy();
  });

  it("waits for an IME composition to finish", () => {
    vi.useFakeTimers();
    const { app, send, marks } = startEditor("A\n\nB\n");
    const composing = vi
      .spyOn(app.view, "composing", "get")
      .mockReturnValue(true);
    send({ type: "git-baseline", markdown: "A\n" });
    vi.advanceTimersByTime(1000);
    expect(marks()).toEqual([]);
    composing.mockReturnValue(false);
    vi.advanceTimersByTime(300);
    expect(marks()).toEqual(["added: B"]);
    app.destroy();
  });

  it("matches blocks around empty paragraphs that are not in the source", () => {
    const parsed = parseMarkdown("A\n\nB2\n\nC2\n", "github");
    const empty = schema.nodes.paragraph!.create();
    const live = schema.topNodeType.create(null, [
      parsed.doc.child(0),
      empty,
      parsed.doc.child(1),
      parsed.doc.child(2),
      empty,
    ]);
    const changes = locateSourceChanges("A\n\nB\n\nC\n", parsed, "github");
    expect(
      markPositions(live, parsed.doc, changes).map(
        ({ position }) => live.nodeAt(position)!.textContent,
      ),
    ).toEqual(["B2", "C2"]);
  });
});
