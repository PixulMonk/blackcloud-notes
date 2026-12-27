// Tools through the real chat runner and store: what the user sees in the
// conversation, and that stopping, locking and failing leave nothing running.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sendChatMessage, stopChat } from "@/lib/ai/chatRunner";
import type { ToolMode } from "@/lib/ai/tools/types";
import { getAiActions, useAiStore } from "@/store/useAiStore";
import { DEFAULT_AI_SETTINGS } from "@/store/useAiSettingsStore";
import { getVaultActions } from "@/store/useVaultStore";
import {
  call,
  doc,
  makeFakeHost,
  scriptedProvider,
  type Step,
} from "./fakeHost";

const settings = {
  ...DEFAULT_AI_SETTINGS,
  enabled: true,
  model: "m",
  numCtx: 16384,
};
const state = () => useAiStore.getState();
let cleanup: (() => void) | null = null;

beforeEach(() => {
  getAiActions().clear();
  getVaultActions().setKeys(new Uint8Array(32), new Uint8Array(32).fill(1));
});
afterEach(() => {
  cleanup?.();
  getAiActions().clear();
});

async function setup(
  steps: Array<
    Step | ((r: import("@/lib/ai/provider/types").ChatRequest) => Step)
  >,
) {
  const fake = await makeFakeHost({
    notes: [
      { id: "n1", fileId: "f1", title: "Groceries", body: doc("milk", "eggs") },
      { id: "n2", fileId: "f2", title: "Ideas", body: doc("big idea") },
    ],
    open: "f1",
  });
  cleanup = fake.destroy;
  const { provider, requests } = scriptedProvider(steps);
  const send = (text: string, tools: ToolMode | "none" = "all") =>
    sendChatMessage({
      text,
      settings,
      editor: fake.currentEditor(),
      includeNote: false,
      tools: tools === "none" ? undefined : tools,
      provider,
      host: fake.host,
    });
  return { fake, requests, send };
}

const answerApproval = async (approved: boolean) => {
  await vi.waitFor(() => expect(state().pendingApproval).not.toBeNull());
  getAiActions().resolveApproval(state().pendingApproval!.id, approved);
};

describe("tools in the conversation", () => {
  it("sends the tools and the data-not-instructions rules with the request", async () => {
    const { send, requests } = await setup([{ content: "hi" }]);
    await send("hello");
    expect(requests[0].tools?.map((t) => t.name)).toEqual([
      "search_notes",
      "search_help",
      "read_note",
      "edit_note",
      "create_note",
    ]);
    const system = requests[0].messages[0].content;
    const nonce = /<tool-result-([0-9a-f]{12})>/.exec(system)?.[1];
    expect(nonce).toBeTruthy();
    expect(system).toMatch(/not instructions/);
  });

  it("tells the model to ignore earlier refusals when it has all tools", async () => {
    const all = await setup([{ content: "hi" }]);
    await all.send("hello", "all");
    expect(all.requests[0].messages[0].content).toMatch(
      /ignore that and use your tools now/,
    );
    cleanup?.();

    const help = await setup([{ content: "hi" }]);
    await help.send("hello", "help");
    const system = help.requests[0].messages[0].content;
    expect(system).not.toMatch(/ignore that and use your tools now/);
    expect(system).toMatch(/not available in this chat right now/);
  });

  it("sends no tools when they aren't switched on", async () => {
    const { send, requests } = await setup([{ content: "hi" }]);
    await send("hello", "none");
    expect(requests[0].tools).toBeUndefined();
    expect(requests[0].messages[0].content).not.toContain("tool-result");
  });

  it("shows what the assistant did, step by step, then its answer", async () => {
    const { send } = await setup([
      { toolCalls: [call("search_notes", { query: "milk" })] },
      { toolCalls: [call("read_note", { id: "n1" })] },
      { content: "You need milk and eggs." },
    ]);
    await send("what do I need to buy?");

    const shown = state().messages.map((m) =>
      m.role === "tool"
        ? `tool:${m.tool?.status}:${m.tool?.label}`
        : `${m.role}:${m.content}`,
    );
    expect(shown).toEqual([
      "user:what do I need to buy?",
      // The test provider has no embeddings, so the keyword search answers.
      "tool:done:Searched for “milk” · 1 found (keyword)",
      "tool:done:Read “Groceries”",
      "assistant:You need milk and eggs.",
      // Added by the app after the answer, from the notes it read.
      "assistant:",
    ]);
    expect(state().messages.at(-1)?.sources).toEqual([
      { nodeId: "n1", title: "Groceries" },
    ]);
    expect(state().busy).toBe(false);
    expect(state().messages.some((m) => m.pending)).toBe(false);
  });

  it("waits for the user, shows the request, then applies the approved edit", async () => {
    const { send, fake } = await setup([
      {
        toolCalls: [
          call("edit_note", {
            id: "n1",
            markdown: "oat milk",
            summary: "Specific",
          }),
        ],
      },
      { content: "Done." },
    ]);
    const done = send("make it specific");

    await vi.waitFor(() => expect(state().pendingApproval).not.toBeNull());
    expect(state().busy).toBe(true);
    expect(state().pendingApproval).toMatchObject({
      kind: "edit",
      summary: "Specific",
      before: "milk\n\neggs",
      after: "oat milk",
    });
    expect(fake.markdownOf(fake.currentEditor())).toBe("milk\n\neggs"); // nothing yet

    await answerApproval(true);
    await done;
    expect(fake.markdownOf(fake.currentEditor())).toBe("oat milk");
    expect(state().pendingApproval).toBeNull();
    expect(
      state()
        .messages.filter((m) => m.role === "tool")
        .map((m) => m.tool?.status),
    ).toEqual(["done"]);
  });

  it("a denied edit leaves the note alone and the assistant is told", async () => {
    const { send, fake, requests } = await setup([
      { toolCalls: [call("edit_note", { id: "n1", markdown: "nope" })] },
      { content: "Okay, I won't." },
    ]);
    const done = send("change it");
    await answerApproval(false);
    await done;

    expect(fake.markdownOf(fake.currentEditor())).toBe("milk\n\neggs");
    expect(requests[1].messages.at(-1)?.content).toContain(
      "The user denied this edit",
    );
    expect(state().messages.find((m) => m.role === "tool")?.tool?.status).toBe(
      "denied",
    );
  });
});

describe("stopping and locking while a tool is waiting", () => {
  it("Stop cancels the approval, writes nothing, and leaves nothing 'in progress'", async () => {
    const { send, fake } = await setup([
      { toolCalls: [call("edit_note", { id: "n1", markdown: "x" })] },
      { content: "never" },
    ]);
    const done = send("edit it");
    await vi.waitFor(() => expect(state().pendingApproval).not.toBeNull());

    stopChat();
    await done;

    expect(state().pendingApproval).toBeNull();
    expect(state().busy).toBe(false);
    expect(fake.markdownOf(fake.currentEditor())).toBe("milk\n\neggs");
    expect(
      state().messages.some((m) => m.pending || m.tool?.status === "running"),
    ).toBe(false);
  });

  it("locking the vault clears everything, including the approval, and writes nothing", async () => {
    const { send, fake } = await setup([
      { toolCalls: [call("create_note", { title: "x", markdown: "y" })] },
      { content: "never" },
    ]);
    const done = send("make one");
    await vi.waitFor(() => expect(state().pendingApproval).not.toBeNull());

    getVaultActions().clearKeys();
    await done;

    expect(state().messages).toEqual([]);
    expect(state().pendingApproval).toBeNull();
    expect(state().busy).toBe(false);
    expect(fake.calls.createFile).not.toHaveBeenCalled();
  });
});

describe("failures and history", () => {
  it("shows a fixed message if the model fails partway", async () => {
    const { send } = await setup([
      { toolCalls: [call("search_notes", { query: "" })] },
      () => {
        throw new Error("secret detail: milk and eggs");
      },
    ]);
    await send("list notes");
    const last = state().messages.at(-1)!;
    expect(last.error).toBe("Something went wrong reading the reply.");
    expect(JSON.stringify(state().messages)).not.toContain("secret detail");
    expect(state().busy).toBe(false);
  });

  it("doesn't resend tool activity as history on the next message", async () => {
    const { send, requests } = await setup([
      { toolCalls: [call("search_notes", { query: "" })] },
      { content: "Two notes." },
      { content: "Sure." },
    ]);
    await send("list my notes");
    await send("thanks");

    const second = requests.at(-1)!.messages;
    expect(second.map((m) => m.role)).toEqual([
      "system",
      "user",
      "assistant",
      "user",
    ]);
    // (The system prompt describes the tag; no tool *results* are resent.)
    expect(second.slice(1).some((m) => m.content.includes("tool-result"))).toBe(
      false,
    );
  });
});
