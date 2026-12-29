import { StrictMode } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Editor } from "@tiptap/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import AiChatPanel from "@/components/ai/AiChatPanel";
import RichText from "@/components/ai/RichText";
import { editorExtensions } from "@/lib/editor/extensions";
import { getAiActions, useAiStore } from "@/store/useAiStore";
import {
  DEFAULT_AI_SETTINGS,
  getAiSettings,
  useAiSettingsStore,
} from "@/store/useAiSettingsStore";
import { useEditorRefStore } from "@/store/useEditorRefStore";
import { getVaultActions } from "@/store/useVaultStore";
import { clearCapabilityCache } from "@/lib/ai/capabilities";
import { jsonResponse, mockFetch, streamResponse } from "./helpers";

const ENDPOINT = "http://localhost:11434";
const line = (content: string, done = false) =>
  JSON.stringify({ message: { role: "assistant", content }, done }) + "\n";

const setSettings = (patch: Partial<typeof DEFAULT_AI_SETTINGS> = {}) =>
  useAiSettingsStore.setState({
    currentUserId: null,
    settingsByUser: {
      guest: {
        ...DEFAULT_AI_SETTINGS,
        enabled: true,
        endpoint: ENDPOINT,
        model: "llama3.2",
        ...patch,
      },
    },
  });

const reply = (text: string) => () =>
  streamResponse([line(text), line("", true)]);

// Stays open until aborted, after sending one piece.
const hang = (init?: RequestInit, text = "half an ans") =>
  new Response(
    new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(line(text)));
        init?.signal?.addEventListener("abort", () =>
          controller.error(new DOMException("aborted", "AbortError")),
        );
      },
    }),
  );

const open = () =>
  render(
    <StrictMode>
      <AiChatPanel />
    </StrictMode>,
  );

const type = (text: string) =>
  fireEvent.change(screen.getByLabelText("Message"), {
    target: { value: text },
  });
const send = () =>
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
const chatCalls = (m: ReturnType<typeof mockFetch>) =>
  m.mock.calls.filter(([url]) => String(url).endsWith("/api/chat"));

beforeEach(() => {
  clearCapabilityCache();
  getAiActions().clear();
  useEditorRefStore.getState().setEditor(null);
  getVaultActions().setKeys(new Uint8Array(32), new Uint8Array(32).fill(1));
  setSettings();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AiChatPanel", () => {
  it("explains where messages go and that nothing is saved", () => {
    mockFetch(reply("x"));
    open();
    expect(screen.getByText(/not to BlackCloud's servers/)).toBeTruthy();
    expect(screen.getByText(/Nothing is saved/)).toBeTruthy();
    expect(screen.getByText(/on this computer/)).toBeTruthy();
  });

  it("sends a message and shows a formatted reply", async () => {
    const fetchMock = mockFetch(
      reply("Here is **bold** and a [link](https://example.com)."),
    );
    open();
    type("hello there");
    send();

    expect(await screen.findByText("hello there")).toBeTruthy();
    await waitFor(() =>
      expect(document.querySelector("strong")?.textContent).toBe("bold"),
    );
    const a = document.querySelector("a");
    expect(a?.getAttribute("href")).toBe("https://example.com/");
    expect(a?.getAttribute("rel")).toContain("noopener");
    expect(chatCalls(fetchMock)).toHaveLength(1);
    // Input is cleared once the message is accepted.
    expect(
      (screen.getByLabelText("Message") as HTMLTextAreaElement).value,
    ).toBe("");
  });

  it("Enter sends and Shift+Enter doesn't", async () => {
    const fetchMock = mockFetch(reply("ok"));
    open();
    const box = screen.getByLabelText("Message");

    type("line one");
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(chatCalls(fetchMock)).toHaveLength(0);

    fireEvent.keyDown(box, { key: "Enter" });
    await screen.findByText("ok");
    expect(chatCalls(fetchMock)).toHaveLength(1);
  });

  it("never renders images, scripts, or unsafe links from a reply", async () => {
    mockFetch(
      reply(
        "Hi\n\n![x](https://evil.example/p.png?d=SECRET)\n\n[bad](javascript:alert(1))\n\n<script>alert(1)</script>",
      ),
    );
    open();
    type("q");
    send();
    await waitFor(() => expect(screen.queryByText("Working…")).toBeNull());
    await screen.findByText("Copy");

    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector("script")).toBeNull();
    expect(document.body.innerHTML).not.toContain("evil.example");
    expect(document.body.innerHTML).not.toContain("javascript:");
  });

  it("formats a reply while it is still streaming, with the same limits", async () => {
    mockFetch((_url, init) =>
      hang(init, "**bold** ![x](https://evil.example/p.png) and mor"),
    );
    open();
    type("q");
    send();

    await waitFor(() =>
      expect(document.querySelector("strong")?.textContent).toBe("bold"),
    );
    // Not finished yet.
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    expect(document.querySelector("img")).toBeNull();
    expect(document.body.innerHTML).not.toContain("evil.example");
  });

  it("Stop aborts the request and keeps the partial reply", async () => {
    const fetchMock = mockFetch((_url, init) => hang(init));
    open();
    type("q");
    send();

    await screen.findByText(/half an ans/);
    const signal = chatCalls(fetchMock)[0][1]?.signal as AbortSignal;
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));

    await screen.findByText("Stopped.");
    expect(signal.aborted).toBe(true);
    expect(screen.getByText(/half an ans/)).toBeTruthy();
    // Back to a usable state.
    expect(screen.getByRole("button", { name: "Send" })).toBeTruthy();
  });

  it("locking the vault mid-reply aborts it and removes the conversation from view", async () => {
    const fetchMock = mockFetch((_url, init) => hang(init));
    open();
    type("my secret question");
    send();
    await screen.findByText(/half an ans/);
    const signal = chatCalls(fetchMock)[0][1]?.signal as AbortSignal;

    act(() => getVaultActions().clearKeys());

    expect(signal.aborted).toBe(true);
    await waitFor(() =>
      expect(screen.queryByText("my secret question")).toBeNull(),
    );
    expect(screen.queryByText(/half an ans/)).toBeNull();
    expect(useAiStore.getState().messages).toEqual([]);
  });

  it("closing the panel aborts what is still being written", async () => {
    const fetchMock = mockFetch((_url, init) => hang(init));
    const { unmount } = open();
    type("q");
    send();
    await screen.findByText(/half an ans/);
    const signal = chatCalls(fetchMock)[0][1]?.signal as AbortSignal;
    unmount();
    expect(signal.aborted).toBe(true);
  });

  it("Clear chat empties the conversation", async () => {
    mockFetch(reply("answer"));
    open();
    type("question");
    send();
    await screen.findByText("answer");
    fireEvent.click(screen.getByRole("button", { name: "Clear chat" }));
    expect(screen.queryByText("question")).toBeNull();
    expect(screen.queryByText("answer")).toBeNull();
  });

  it("shows an error from a failed request without any server text", async () => {
    mockFetch(
      () =>
        new Response(JSON.stringify({ error: "echo: my secret question" }), {
          status: 500,
        }),
    );
    open();
    type("my secret question");
    send();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("Ollama returned an error.");
    expect(document.body.textContent).not.toContain("echo:");
  });

  it("needs a model before it will send", () => {
    setSettings({ model: "" });
    const fetchMock = mockFetch(reply("x"));
    open();
    expect(screen.getByText("Choose a model to start.")).toBeTruthy();
    expect(
      (screen.getByLabelText("Message") as HTMLTextAreaElement).disabled,
    ).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("warns when the model server isn't on this computer", () => {
    setSettings({ endpoint: "http://192.168.1.20:11434" });
    mockFetch(reply("x"));
    open();
    expect(screen.getByText(/isn't on this computer/)).toBeTruthy();
  });

  describe("including the open note", () => {
    let editor: Editor;
    beforeEach(() => {
      editor = new Editor({
        extensions: editorExtensions,
        content: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "PRIVATE NOTE BODY" }],
            },
          ],
        },
      });
    });
    afterEach(() => editor.destroy());

    it("is unavailable when no note is open", () => {
      mockFetch(reply("x"));
      open();
      const toggle = screen.getByRole("switch");
      expect((toggle as HTMLButtonElement).disabled).toBe(true);
    });

    it("sends the note only after the switch is turned on", async () => {
      act(() => useEditorRefStore.getState().setEditor(editor));
      const fetchMock = mockFetch(reply("ok"));
      open();

      type("first");
      send();
      await screen.findByText("ok");
      expect(String(chatCalls(fetchMock)[0][1]?.body)).not.toContain(
        "PRIVATE NOTE BODY",
      );

      fireEvent.click(screen.getByRole("switch"));
      type("second");
      send();
      await waitFor(() => expect(chatCalls(fetchMock)).toHaveLength(2));
      expect(String(chatCalls(fetchMock)[1][1]?.body)).toContain(
        "PRIVATE NOTE BODY",
      );
      // The note text is not shown in the conversation.
      expect(screen.queryByText(/PRIVATE NOTE BODY/)).toBeNull();
    });
  });
});

describe("RichText", () => {
  it("falls back to plain text for an empty or unusable reply", () => {
    const { container } = render(
      <RichText markdown={"![x](https://evil.example/a.png)"} />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("evil.example"); // shown as text, not loaded
  });

  it("renders lists, code, and headings", () => {
    const { container } = render(
      <RichText
        markdown={
          "# Title\n\n- one\n- two\n\n`code` and\n\n```js\nlet a = 1;\n```"
        }
      />,
    );
    expect(container.querySelector("h1")?.textContent).toBe("Title");
    expect(container.querySelectorAll("li")).toHaveLength(2);
    expect(container.querySelector("pre")?.textContent).toContain("let a = 1;");
  });
});

describe("tools in the panel", () => {
  const toolCallLine = (name: string, args: Record<string, unknown>) =>
    JSON.stringify({
      message: {
        role: "assistant",
        content: "",
        tool_calls: [{ function: { name, arguments: args } }],
      },
      done: true,
    }) + "\n";

  // Answers /api/show with the given capabilities and /api/chat with `chat`.
  const ollamaWith = (
    capabilities: string[],
    chat: (init?: RequestInit) => Response,
  ) =>
    mockFetch((url, init) =>
      url.endsWith("/api/show") ? jsonResponse({ capabilities }) : chat(init),
    );

  it("offers the switch only when the model supports tools, and leaves it off", async () => {
    ollamaWith(["completion"], reply("x"));
    const { unmount } = open();
    await waitFor(() =>
      expect(document.querySelector("[id=chat-include-note]")).toBeTruthy(),
    );
    expect(screen.queryByLabelText(/search and edit my notes/)).toBeNull();
    expect(await screen.findByText(/can't look things up/)).toBeTruthy();
    unmount();

    clearCapabilityCache();
    ollamaWith(["completion", "tools"], reply("x"));
    open();
    const toggle = await screen.findByLabelText(/search and edit my notes/);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByText(/can't look things up/)).toBeNull();
  });

  it("remembers the notes switch after the chat is cleared or locked", async () => {
    ollamaWith(["tools"], reply("ok"));
    open();
    fireEvent.click(await screen.findByLabelText(/search and edit my notes/));

    getAiActions().clear();
    getVaultActions().clearKeys();

    expect(getAiSettings().useTools).toBe(true);
  });

  it("lists the notes an answer was based on", async () => {
    open();
    getAiActions().addTurn({
      id: "s1",
      role: "assistant",
      content: "",
      sources: [
        { nodeId: "n1", title: "Groceries" },
        { nodeId: "n2", title: "Ideas" },
      ],
    });

    expect(await screen.findByText("Sources")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Groceries" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ideas" })).toBeTruthy();
  });

  it("only sends the help tool until the user switches notes on", async () => {
    const fetchMock = ollamaWith(["tools"], reply("ok"));
    open();
    await screen.findByLabelText(/search and edit my notes/);

    type("hello");
    send();
    await screen.findByText("ok");
    const helpNames = JSON.parse(
      String(chatCalls(fetchMock)[0][1]?.body),
    ).tools.map((t: { function: { name: string } }) => t.function.name);
    expect(helpNames).toEqual(["search_help"]);

    fireEvent.click(screen.getByLabelText(/search and edit my notes/));
    type("again");
    send();
    await waitFor(() => expect(chatCalls(fetchMock)).toHaveLength(2));
    const names = JSON.parse(
      String(chatCalls(fetchMock)[1][1]?.body),
    ).tools.map((t: { function: { name: string } }) => t.function.name);
    expect(names).toEqual([
      "search_notes",
      "search_help",
      "read_note",
      "edit_note",
      "create_note",
    ]);
  });

  it("shows an approval card for a proposed note, as plain text, and Deny creates nothing", async () => {
    ollamaWith(["tools"], () =>
      streamResponse([
        toolCallLine("create_note", {
          title: "Plan <b>x</b>",
          markdown: "Proposed **body**",
        }),
      ]),
    );
    open();
    fireEvent.click(await screen.findByLabelText(/search and edit my notes/));
    type("make a note");
    send();

    const card = await screen.findByRole("group", { name: "Approval needed" });
    expect(card.textContent).toContain("Create the note “Plan <b>x</b>”?");
    expect(card.textContent).toContain("Proposed **body**"); // shown as text
    expect(card.querySelector("b")).toBeNull();
    expect(card.querySelector("img")).toBeNull();

    // Busy, so the Stop button is available while waiting.
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Deny" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("group", { name: "Approval needed" }),
      ).toBeNull(),
    );
    expect(await screen.findByText(/New note .* declined/)).toBeTruthy();
  });

  it("Stop while an approval is showing dismisses it and frees the chat", async () => {
    ollamaWith(["tools"], () =>
      streamResponse([
        toolCallLine("create_note", {
          title: "T",
          markdown: "body",
        }),
      ]),
    );
    open();
    fireEvent.click(await screen.findByLabelText(/search and edit my notes/));
    type("go");
    send();
    await screen.findByRole("group", { name: "Approval needed" });
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("group", { name: "Approval needed" }),
      ).toBeNull(),
    );
    expect(screen.queryByText("Working…")).toBeNull();
    expect(useAiStore.getState().busy).toBe(false);
  });
});
