import { Editor } from "@tiptap/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LlmError } from "@/lib/ai/errors";
import { sendChatMessage, stopChat } from "@/lib/ai/chatRunner";
import type {
  ChatChunk,
  ChatRequest,
  LlmProvider,
} from "@/lib/ai/provider/types";
import { editorExtensions } from "@/lib/editor/extensions";
import { getAiActions, useAiStore } from "@/store/useAiStore";
import { DEFAULT_AI_SETTINGS } from "@/store/useAiSettingsStore";
import { getVaultActions } from "@/store/useVaultStore";

const settings = {
  ...DEFAULT_AI_SETTINGS,
  enabled: true,
  model: "llama3.2",
  numCtx: 8192,
};

// A provider whose reply is released piece by piece by the test.
function controlledProvider() {
  const calls: ChatRequest[] = [];
  const queue: Array<ChatChunk | Error | null> = [];
  const waiters: Array<() => void> = [];
  const release = (item: ChatChunk | Error | null) => {
    queue.push(item);
    waiters.shift()?.();
  };
  const provider: LlmProvider = {
    async listModels() {
      return [];
    },
    async showModel() {
      return { capabilities: [] };
    },
    async embed() {
      return [];
    },
    async *chat(req) {
      calls.push(req);
      while (true) {
        if (req.signal?.aborted) throw new LlmError("aborted");
        if (!queue.length) {
          await new Promise<void>((resolve) => {
            waiters.push(resolve);
            req.signal?.addEventListener("abort", () => resolve());
          });
          continue;
        }
        const item = queue.shift()!;
        if (item === null) return;
        if (item instanceof Error) throw item;
        yield item;
      }
    },
  };
  return { provider, calls, release };
}

const say = (content: string): ChatChunk => ({ content, done: false });
const tick = () => new Promise((r) => setTimeout(r, 0));
const state = () => useAiStore.getState();

beforeEach(() => getAiActions().clear());
afterEach(() => getAiActions().clear());

describe("sendChatMessage", () => {
  it("streams the reply into the conversation", async () => {
    const { provider, release } = controlledProvider();
    const done = sendChatMessage({
      text: "  hello  ",
      settings,
      editor: null,
      includeNote: false,
      provider,
    });

    await tick();
    expect(state().messages.map((m) => [m.role, m.content])).toEqual([
      ["user", "hello"],
      ["assistant", ""],
    ]);
    expect(state().busy).toBe(true);

    release(say("Hi "));
    await tick();
    expect(state().messages[1]).toMatchObject({
      content: "Hi ",
      pending: true,
    });
    release(say("there"));
    release(null);
    expect(await done).toBe(true);

    expect(state().messages[1]).toMatchObject({
      content: "Hi there",
      pending: false,
    });
    expect(state().busy).toBe(false);
  });

  it("Stop keeps what has arrived and leaves the chat usable", async () => {
    const { provider, release } = controlledProvider();
    const done = sendChatMessage({
      text: "q",
      settings,
      editor: null,
      includeNote: false,
      provider,
    });
    release(say("partial answer"));
    await tick();

    stopChat();
    await done;

    expect(state().messages[1]).toMatchObject({
      content: "partial answer",
      pending: false,
      stopped: true,
    });
    expect(state().messages[1].error).toBeUndefined();
    // Not stuck: another message can be sent.
    expect(state().busy).toBe(false);
    const second = controlledProvider();
    const again = sendChatMessage({
      text: "next",
      settings,
      editor: null,
      includeNote: false,
      provider: second.provider,
    });
    second.release(say("ok"));
    second.release(null);
    expect(await again).toBe(true);
  });

  it("Stop at the instant the reply finishes counts as stopped, not stuck", async () => {
    const provider: LlmProvider = {
      async listModels() {
        return [];
      },
      async showModel() {
        return { capabilities: [] };
      },
      async embed() {
        return [];
      },
      async *chat() {
        yield say("complete answer");
        stopChat(); // the user clicks Stop just as the stream ends
      },
    };
    await sendChatMessage({
      text: "q",
      settings,
      editor: null,
      includeNote: false,
      provider,
    });

    expect(state().messages[1]).toMatchObject({
      content: "complete answer",
      pending: false,
      stopped: true,
    });
    expect(state().busy).toBe(false);
  });

  it("Stop before the model code has even loaded sends nothing and isn't stuck", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    try {
      // No provider passed: it is created after a lazy import. The synchronous
      // part has already added the turns when the call returns its promise.
      const done = sendChatMessage({
        text: "q",
        settings,
        editor: null,
        includeNote: false,
      });
      expect(state().busy).toBe(true);
      stopChat();
      await done;

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(state().messages[1]).toMatchObject({
        pending: false,
        stopped: true,
      });
      expect(state().busy).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("aborts the request and drops everything when the vault locks mid-reply", async () => {
    getVaultActions().setKeys(new Uint8Array(32), new Uint8Array(32).fill(1));
    const { provider, calls, release } = controlledProvider();
    const done = sendChatMessage({
      text: "secret question",
      settings,
      editor: null,
      includeNote: false,
      provider,
    });
    release(say("secret answer"));
    await tick();
    expect(calls[0].signal?.aborted).toBe(false);

    getVaultActions().clearKeys();
    expect(calls[0].signal?.aborted).toBe(true);
    release(say(" more text that arrives too late"));
    await done;

    expect(state().messages).toEqual([]);
    expect(state().busy).toBe(false);
  });

  it("shows a fixed error message, never anything from the server", async () => {
    const { provider, release } = controlledProvider();
    const done = sendChatMessage({
      text: "q",
      settings,
      editor: null,
      includeNote: false,
      provider,
    });
    release(new LlmError("server_error", 500));
    await done;

    expect(state().messages[1]).toMatchObject({
      pending: false,
      error: "Ollama returned an error.",
    });
    expect(state().busy).toBe(false);
  });

  it("an unexpected failure gives a generic message", async () => {
    const { provider, release } = controlledProvider();
    const done = sendChatMessage({
      text: "q",
      settings,
      editor: null,
      includeNote: false,
      provider,
    });
    release(new Error("includes the note text: HIDDEN"));
    await done;
    expect(JSON.stringify(state().messages)).not.toContain("HIDDEN");
    expect(state().messages[1].error).toBeTruthy();
  });

  it("ignores empty input and a second send while busy", async () => {
    const { provider, calls, release } = controlledProvider();
    expect(
      await sendChatMessage({
        text: "   ",
        settings,
        editor: null,
        includeNote: false,
        provider,
      }),
    ).toBe(false);

    const first = sendChatMessage({
      text: "one",
      settings,
      editor: null,
      includeNote: false,
      provider,
    });
    await tick();
    expect(
      await sendChatMessage({
        text: "two",
        settings,
        editor: null,
        includeNote: false,
        provider,
      }),
    ).toBe(false);
    expect(calls).toHaveLength(1);
    release(null);
    release(say("x"));
    await first;
  });

  it("leaves the conversation untouched when a message can't be sent", async () => {
    const { provider, calls } = controlledProvider();
    const ok = await sendChatMessage({
      text: "x ".repeat(20_000),
      settings: { ...settings, numCtx: 2048 },
      editor: null,
      includeNote: false,
      provider,
    });
    expect(ok).toBe(false);
    expect(state().messages).toEqual([]);
    expect(state().notice).toMatch(/too long/);
    expect(calls).toHaveLength(0);
  });

  it("sends the history and the model settings", async () => {
    const { provider, calls, release } = controlledProvider();
    const a = sendChatMessage({
      text: "first",
      settings,
      editor: null,
      includeNote: false,
      provider,
    });
    release(say("reply one"));
    release(null);
    await a;
    const b = sendChatMessage({
      text: "second",
      settings,
      editor: null,
      includeNote: false,
      provider,
    });
    release(say("reply two"));
    release(null);
    await b;

    expect(calls[1].messages.map((m) => m.content).slice(1)).toEqual([
      "first",
      "reply one",
      "second",
    ]);
    expect(calls[1]).toMatchObject({ model: "llama3.2", numCtx: 8192 });
    expect(calls[1].think).toBeUndefined();
  });

  describe("sharing the open note", () => {
    let editor: Editor;
    beforeEach(() => {
      editor = new Editor({
        extensions: editorExtensions,
        content: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "NOTE BODY TEXT" }],
            },
          ],
        },
      });
    });
    afterEach(() => editor.destroy());

    it("includes it only when asked", async () => {
      const a = controlledProvider();
      const first = sendChatMessage({
        text: "q",
        settings,
        editor,
        includeNote: false,
        provider: a.provider,
      });
      a.release(say("x"));
      a.release(null);
      await first;
      expect(JSON.stringify(a.calls[0].messages)).not.toContain(
        "NOTE BODY TEXT",
      );

      getAiActions().clear();
      const b = controlledProvider();
      const second = sendChatMessage({
        text: "q",
        settings,
        editor,
        includeNote: true,
        provider: b.provider,
      });
      b.release(say("x"));
      b.release(null);
      await second;
      expect(b.calls[0].messages[0].content).toContain("NOTE BODY TEXT");
    });

    it("never stores the note in the conversation itself", async () => {
      const { provider, release } = controlledProvider();
      const done = sendChatMessage({
        text: "q",
        settings,
        editor,
        includeNote: true,
        provider,
      });
      release(say("x"));
      release(null);
      await done;
      expect(JSON.stringify(state().messages)).not.toContain("NOTE BODY TEXT");
    });

    it("uses the selection when there is one", async () => {
      editor.commands.setTextSelection({ from: 1, to: 5 }); // "NOTE"
      const { provider, calls, release } = controlledProvider();
      const done = sendChatMessage({
        text: "q",
        settings,
        editor,
        includeNote: true,
        provider,
      });
      release(say("x"));
      release(null);
      await done;
      expect(calls[0].messages[0].content).toContain("a passage from a note");
      expect(calls[0].messages[0].content).not.toContain("BODY TEXT");
    });
  });
});
