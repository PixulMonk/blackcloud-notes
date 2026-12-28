// Drives the real dialog (React StrictMode, a real TipTap editor, the real
// provider with a mocked fetch) through the flows a person would use.
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Editor, type JSONContent } from "@tiptap/core";

import AiResultDialog from "@/components/ai/AiResultDialog";
import { editorExtensions } from "@/lib/editor/extensions";
import {
  DEFAULT_AI_SETTINGS,
  useAiSettingsStore,
} from "@/store/useAiSettingsStore";
import type { PresetId } from "@/lib/ai/presets";
import { jsonResponse, mockFetch, streamResponse } from "./helpers";

const ENDPOINT = "http://localhost:11434";
const NOTE = "the quick brown fox";

let editor: Editor;
let onClose: ReturnType<typeof vi.fn>;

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

const makeEditor = (text = NOTE) =>
  new Editor({
    extensions: editorExtensions,
    content: {
      type: "doc",
      content: text
        ? [{ type: "paragraph", content: [{ type: "text", text }] }]
        : [{ type: "paragraph" }],
    },
  });

const noteText = () =>
  (editor.getJSON().content ?? [])
    .map((n) =>
      ((n.content ?? []) as JSONContent[]).map((c) => c.text ?? "").join(""),
    )
    .join("\n");

const line = (content: string, done = false) =>
  JSON.stringify({ message: { role: "assistant", content }, done }) + "\n";

// Routes /api/show and /api/chat like Ollama would.
function ollama(chat: (init?: RequestInit) => Response) {
  return mockFetch((url, init) =>
    url.endsWith("/api/show")
      ? jsonResponse({ capabilities: ["completion"] })
      : chat(init),
  );
}

const reply = (text: string) => () =>
  streamResponse([line(text, false), line("", true)]);

const open = (preset: PresetId = "improve") =>
  render(
    <StrictMode>
      <AiResultDialog
        editor={editor}
        preset={preset}
        onClose={onClose as () => void}
      />
    </StrictMode>,
  );

beforeEach(() => {
  editor = makeEditor();
  onClose = vi.fn();
  setSettings();
});

afterEach(() => {
  cleanup();
  editor.destroy();
  vi.unstubAllGlobals();
});

const chatCalls = (fetchMock: ReturnType<typeof mockFetch>) =>
  fetchMock.mock.calls.filter(([url]) => String(url).endsWith("/api/chat"));

describe("rewrite flow", () => {
  it("starts exactly once under StrictMode and shows the proposed change", async () => {
    const fetchMock = ollama(reply("the quick red fox"));
    open();

    expect(
      await screen.findByRole("button", { name: "Accept" }),
    ).toHaveProperty("disabled", false);
    expect(chatCalls(fetchMock)).toHaveLength(1);
    // Nothing is touched until the user accepts.
    expect(noteText()).toBe(NOTE);
    // The diff shows what was removed and what was added.
    await waitFor(() =>
      expect(document.querySelector("del")?.textContent).toContain("brown"),
    );
    expect(document.querySelector("ins")?.textContent).toContain("red");
  });

  it("Reject closes without changing the note", async () => {
    ollama(reply("something else entirely"));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Reject" }));
    expect(onClose).toHaveBeenCalled();
    expect(noteText()).toBe(NOTE);
  });

  it("Accept applies the text and closes", async () => {
    ollama(reply("the quick red fox"));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect(noteText()).toBe("the quick red fox");
    expect(onClose).toHaveBeenCalled();

    editor.commands.undo();
    expect(noteText()).toBe(NOTE);
  });

  it("refuses to apply to a note that changed while the dialog was open", async () => {
    ollama(reply("the quick red fox"));
    open();
    const accept = await screen.findByRole("button", { name: "Accept" });

    editor.commands.insertContentAt(1, "EDITED ");
    fireEvent.click(accept);

    expect(noteText()).toBe(`EDITED ${NOTE}`);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("works on just the selection when there is one", async () => {
    editor.commands.setTextSelection({ from: 11, to: 16 }); // "brown"
    const fetchMock = ollama(reply("red"));
    open();

    expect(await screen.findByText(/Selected text/)).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect(noteText()).toBe("the quick red fox");

    const prompt = JSON.parse(String(chatCalls(fetchMock)[0][1]?.body));
    expect(prompt.messages[1].content).toContain("brown");
    expect(prompt.messages[1].content).not.toContain("quick");
  });
});

describe("cancel and close", () => {
  // A response that stays open until the request is aborted.
  const hang = (init?: RequestInit) =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(line("partial ")));
          init?.signal?.addEventListener("abort", () =>
            controller.error(new DOMException("aborted", "AbortError")),
          );
        },
      }),
    );

  it("Cancel aborts the request and leaves the note alone", async () => {
    const fetchMock = ollama(hang);
    open();

    expect(await screen.findByText("partial")).toBeTruthy();
    const signal = chatCalls(fetchMock)[0][1]?.signal as AbortSignal;
    expect(signal.aborted).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await screen.findByText(/Cancelled/);
    expect(signal.aborted).toBe(true);
    expect(noteText()).toBe(NOTE);
    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
  });

  it("closing the dialog mid-stream aborts the request", async () => {
    const fetchMock = ollama(hang);
    const { unmount } = open();
    await screen.findByText(/partial/);
    const signal = chatCalls(fetchMock)[0][1]?.signal as AbortSignal;

    unmount();
    expect(signal.aborted).toBe(true);
  });

  it("Try again after cancelling runs a fresh request", async () => {
    let n = 0;
    const fetchMock = ollama((init) =>
      ++n === 1 ? hang(init) : reply("second try")(),
    );
    open();
    await screen.findByText(/partial/);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));

    expect(
      await screen.findByRole("button", { name: "Accept" }),
    ).toHaveProperty("disabled", false);
    expect(chatCalls(fetchMock)).toHaveLength(2);
  });
});

describe("unsafe or unusable replies", () => {
  it("strips a remote image from the reply and says so", async () => {
    ollama(reply("fine text\n\n![x](https://evil.example/p.png?d=SECRET)"));
    open();

    expect(await screen.findByText(/Removed 1 image/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));

    expect(JSON.stringify(editor.getJSON())).not.toContain("evil.example");
    expect(editor.getJSON().content?.some((n) => n.type === "image")).toBe(
      false,
    );
  });

  it("shows thinking collapsed and keeps it out of the note", async () => {
    ollama(reply("<think>private reasoning</think>clean answer"));
    open();
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect(noteText()).toBe("clean answer");
  });

  it("reports a server error without showing any text from it", async () => {
    ollama(
      () => new Response(JSON.stringify({ error: NOTE }), { status: 500 }),
    );
    open();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Ollama returned an error");
    expect(document.body.textContent).not.toContain('quick brown fox"');
    expect(noteText()).toBe(NOTE);
  });
});

describe("summarize", () => {
  it("offers Insert below and Copy, never replacing the note", async () => {
    ollama(reply("A short summary."));
    open("summarize");

    expect(screen.queryByRole("button", { name: "Accept" })).toBeNull();
    fireEvent.click(
      await screen.findByRole("button", { name: "Insert below" }),
    );
    expect(noteText()).toBe(`${NOTE}\nA short summary.`);
  });
});

describe("when it can't run", () => {
  it("explains an empty note instead of calling the model", async () => {
    editor.destroy();
    editor = makeEditor("");
    const fetchMock = ollama(reply("x"));
    open();
    expect(await screen.findByText(/nothing to work on/i)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks for a model when none is chosen", async () => {
    setSettings({ model: "" });
    const fetchMock = ollama(reply("x"));
    open();
    expect(await screen.findByText(/Choose a model/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open settings" })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks a rewrite that can't fit, without calling the model", async () => {
    editor.destroy();
    editor = makeEditor("word ".repeat(6000));
    setSettings({ numCtx: 2048 });
    const fetchMock = ollama(reply("x"));
    open();
    expect(await screen.findByText(/too long to rewrite/i)).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toMatch(/too long/i),
    );
    expect(chatCalls(fetchMock)).toHaveLength(0);
  });

  it("warns when the endpoint isn't on this computer", async () => {
    setSettings({ endpoint: "http://192.168.1.20:11434" });
    ollama(reply("x"));
    open();
    expect(await screen.findByText(/isn't on this computer/)).toBeTruthy();
  });
});

describe("custom instruction", () => {
  it("waits for an instruction before running, then sends it", async () => {
    const fetchMock = ollama(reply("Checklist"));
    open("custom");

    const run = screen.getByRole("button", { name: "Run" });
    expect(run).toHaveProperty("disabled", true);
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "turn this into a checklist" },
    });
    expect(run).toHaveProperty("disabled", false);
    fireEvent.click(run);

    await screen.findByRole("button", { name: "Accept" });
    const prompt = JSON.parse(String(chatCalls(fetchMock)[0][1]?.body));
    expect(prompt.messages[1].content).toContain("turn this into a checklist");
  });
});
