// The central promise of the local AI feature: note text goes to the user's
// own Ollama and nowhere else. These tests run the real code path (editor,
// prompt, provider, sanitizer, apply, encrypt, save) with the network mocked
// and assert on every request that leaves the app.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Editor } from "@tiptap/core";
import type { InternalAxiosRequestConfig } from "axios";

import { axiosInstance } from "@/lib/axios";
import { decryptAESGCM } from "@/lib/crypto/aes";
import { editorExtensions } from "@/lib/editor/extensions";
import { saveNoteContent } from "@/lib/editor/saveNote";
import { runAction } from "@/lib/ai/actions";
import { applyReplace, takeSnapshot } from "@/lib/ai/apply";
import {
  parseModelMarkdown,
  resolveScope,
  scopeToMarkdown,
} from "@/lib/ai/markdown";
import { createOllamaProvider } from "@/lib/ai/provider/ollama";
import { getDataActions } from "@/store/useDataStore";
import { sendChatMessage } from "@/lib/ai/chatRunner";
import { DEFAULT_AI_SETTINGS } from "@/store/useAiSettingsStore";
import { getAiActions, useAiStore } from "@/store/useAiStore";
import { mockFetch, streamResponse } from "./helpers";

const ENDPOINT = "http://localhost:11434";
const DEK = new Uint8Array(32).fill(7);
const NOTE_MARKER = "PLAINTEXT-NOTE-MARKER-31337";
const MODEL_MARKER = "MODEL-REPLY-MARKER-8842";
const NOTE_TEXT = `${NOTE_MARKER} discusses the quarterly budget shortfall`;
const MODEL_TEXT = `${MODEL_MARKER} describes an improved budget forecast`;

type Recorded = {
  url: string;
  method: string;
  dump: string;
  body: unknown;
};

let backend: Recorded[];
let editor: Editor;

function recordBackend() {
  backend = [];
  axiosInstance.defaults.adapter = async (
    config: InternalAxiosRequestConfig,
  ) => {
    backend.push({
      url: String(config.url),
      method: String(config.method),
      // Everything that would go over the wire, as one searchable string.
      dump: JSON.stringify({
        url: config.url,
        baseURL: config.baseURL,
        params: config.params,
        data: config.data,
        headers: config.headers,
      }),
      body: config.data ? JSON.parse(config.data) : undefined,
    });
    return {
      data: { success: true, note: {} },
      status: 200,
      statusText: "OK",
      headers: {},
      config,
    };
  };
}

// Words long enough that a random match inside base64 ciphertext is not a
// realistic worry.
const distinctiveWords = (text: string) =>
  text.split(/[^A-Za-z0-9-]+/).filter((w) => w.length >= 6);

beforeEach(() => {
  recordBackend();
  editor = new Editor({
    extensions: editorExtensions,
    content: {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: NOTE_TEXT }] },
      ],
    },
  });
});

afterEach(() => {
  editor.destroy();
  vi.unstubAllGlobals();
});

async function rewriteAndSave(fetchMock: ReturnType<typeof mockFetch>) {
  const scope = resolveScope(editor);
  const markdown = scopeToMarkdown(editor, scope);
  const snapshot = takeSnapshot(editor, scope, "file-1");

  const result = await runAction({
    provider: createOllamaProvider(ENDPOINT),
    model: "llama3.2",
    numCtx: 8192,
    supportsThinking: false,
    input: { preset: "improve", markdown },
    signal: new AbortController().signal,
    onProgress: () => undefined,
  });

  const parsed = parseModelMarkdown(result.content);
  expect(applyReplace(editor, snapshot, parsed.blocks)).toBe(true);

  // The same call the editor's autosave makes, with the real store action.
  const actions = getDataActions();
  await saveNoteContent(editor.getJSON(), "file-1", DEK, {
    setSyncing: actions.setSyncing,
    updateNote: actions.updateNote,
  });
  return { fetchMock };
}

function ollamaReply() {
  return mockFetch(() =>
    streamResponse([
      JSON.stringify({ message: { content: MODEL_TEXT }, done: true }) + "\n",
    ]),
  );
}

describe("note text never reaches BlackCloud's backend", () => {
  it("rewrite -> accept -> autosave sends only ciphertext", async () => {
    const fetchMock = ollamaReply();
    await rewriteAndSave(fetchMock);

    // The save really happened (so the assertions below aren't vacuous).
    expect(backend).toHaveLength(1);
    expect(backend[0]).toMatchObject({ method: "patch", url: "notes/file-1" });

    const secrets = [
      NOTE_MARKER,
      MODEL_MARKER,
      ...distinctiveWords(NOTE_TEXT),
      ...distinctiveWords(MODEL_TEXT),
    ];
    for (const request of backend) {
      for (const secret of secrets) {
        expect(request.dump).not.toContain(secret);
      }
    }
  });

  it("the saved ciphertext decrypts to the AI-edited note", async () => {
    await rewriteAndSave(ollamaReply());

    const { encryptedContent } = backend[0].body as {
      encryptedContent: string;
    };
    expect(encryptedContent).toMatch(/^[A-Za-z0-9+/]+=*$/);

    const saved = await decryptAESGCM(encryptedContent, DEK);
    expect(saved).toContain(MODEL_MARKER);
    expect(saved).not.toContain(NOTE_MARKER);
  });

  it("the whole AI step contacts the backend zero times before saving", async () => {
    const fetchMock = ollamaReply();
    const scope = resolveScope(editor);
    await runAction({
      provider: createOllamaProvider(ENDPOINT),
      model: "m",
      numCtx: 8192,
      supportsThinking: true,
      input: { preset: "summarize", markdown: scopeToMarkdown(editor, scope) },
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });
    expect(fetchMock).toHaveBeenCalled();
    expect(backend).toHaveLength(0);
  });

  it("is not vacuous: the prompt does carry the note, to Ollama only", async () => {
    const fetchMock = ollamaReply();
    await rewriteAndSave(fetchMock);

    expect(fetchMock.mock.calls.length).toBeGreaterThan(0);
    const bodies = fetchMock.mock.calls.map(([, init]) => String(init?.body));
    expect(bodies.some((b) => b.includes(NOTE_MARKER))).toBe(true);
  });

  it("every model request goes to the configured endpoint, with no credentials", async () => {
    const fetchMock = ollamaReply();
    await rewriteAndSave(fetchMock);

    for (const [url, init] of fetchMock.mock.calls) {
      expect(String(url).startsWith(`${ENDPOINT}/`)).toBe(true);
      expect(init?.credentials).toBe("omit");
      expect(init?.referrerPolicy).toBe("no-referrer");
    }
  });

  it("control: the recorder does catch a request that leaks plaintext", async () => {
    await axiosInstance.post("/support/submit", { message: NOTE_TEXT });
    expect(backend[0].dump).toContain(NOTE_MARKER);
  });
});

describe("chat never reaches BlackCloud's backend either", () => {
  const settings = {
    ...DEFAULT_AI_SETTINGS,
    enabled: true,
    endpoint: ENDPOINT,
    model: "llama3.2",
  };

  it("a conversation about the open note sends nothing to the backend or to storage", async () => {
    getAiActions().clear();
    const fetchMock = ollamaReply();

    await sendChatMessage({
      text: "What does my note say about CHAT-QUESTION-MARKER-5521?",
      settings,
      editor,
      includeNote: true,
    });

    // The note and question did go to Ollama (so this isn't vacuous)...
    const bodies = fetchMock.mock.calls.map(([, init]) => String(init?.body));
    expect(bodies.some((b) => b.includes(NOTE_MARKER))).toBe(true);
    expect(bodies.some((b) => b.includes("CHAT-QUESTION-MARKER-5521"))).toBe(
      true,
    );
    for (const [url] of fetchMock.mock.calls) {
      expect(String(url).startsWith(`${ENDPOINT}/`)).toBe(true);
    }

    // ...and nowhere else.
    expect(backend).toHaveLength(0);
    const stored =
      JSON.stringify({ ...localStorage }) +
      JSON.stringify({ ...sessionStorage });
    for (const secret of [
      NOTE_MARKER,
      MODEL_MARKER,
      "CHAT-QUESTION-MARKER-5521",
    ]) {
      expect(stored).not.toContain(secret);
    }
    // It is held in memory, to be wiped on lock.
    expect(useAiStore.getState().messages).toHaveLength(2);
    getAiActions().clear();
  });
});

describe("failure paths don't leak either", () => {
  it("a failed or cancelled request leaves no trace in errors or backend calls", async () => {
    mockFetch(
      () => new Response(JSON.stringify({ error: NOTE_TEXT }), { status: 500 }),
    );

    const error = await runAction({
      provider: createOllamaProvider(ENDPOINT),
      model: "m",
      numCtx: 8192,
      supportsThinking: false,
      input: { preset: "improve", markdown: NOTE_TEXT },
      signal: new AbortController().signal,
      onProgress: () => undefined,
    }).catch((e) => e);

    expect(String(error.message)).not.toContain(NOTE_MARKER);
    expect(JSON.stringify({ ...error, stack: error.stack })).not.toContain(
      NOTE_MARKER,
    );
    expect(backend).toHaveLength(0);
  });

  it("never logs prompts or replies", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map(
      (m) => vi.spyOn(console, m).mockImplementation(() => undefined),
    );
    await rewriteAndSave(ollamaReply());
    for (const spy of spies) {
      const logged = JSON.stringify(spy.mock.calls);
      expect(logged).not.toContain(NOTE_MARKER);
      expect(logged).not.toContain(MODEL_MARKER);
    }
    spies.forEach((s) => s.mockRestore());
  });
});

describe("structural guarantees", () => {
  const src = (p: string) =>
    readFileSync(resolve(__dirname, "../../src", p), "utf8");

  it("autosave goes through the same encrypt-and-save function", () => {
    expect(src("hooks/useEditorSync.ts")).toContain("saveNoteContent(");
  });

  it("the chat store never persists anything", () => {
    // Code only: the file's comments say what it doesn't do.
    const code = src("store/useAiStore.ts")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(code).not.toMatch(/persist|localStorage|sessionStorage|indexedDB/i);
  });

  it("AI code has no way to reach the backend HTTP client", () => {
    const files = [
      "lib/ai/actions.ts",
      "lib/ai/apply.ts",
      "lib/ai/markdown.ts",
      "lib/ai/sanitize.ts",
      "lib/ai/provider/ollama.ts",
      "lib/ai/stream.ts",
      "lib/ai/chat.ts",
      "lib/ai/chatRunner.ts",
      "store/useAiStore.ts",
      "store/useAiSettingsStore.ts",
      "components/ai/AiResultDialog.tsx",
      "components/ai/AiToolbarButton.tsx",
      "components/ai/AiChatPanel.tsx",
      "components/ai/AiChatDock.tsx",
      "components/ai/AiChatButton.tsx",
      "components/ai/RichText.tsx",
    ];
    for (const file of files) {
      const text = src(file);
      expect(text, file).not.toMatch(/from ["'](axios|@\/lib\/axios)["']/);
      expect(text, file).not.toMatch(/console\./);
      expect(text, file).not.toMatch(
        /sendBeacon|XMLHttpRequest|WebSocket|EventSource/,
      );
    }
  });

  it("only the provider module calls fetch", () => {
    const others = [
      "lib/ai/actions.ts",
      "lib/ai/apply.ts",
      "lib/ai/markdown.ts",
      "lib/ai/sanitize.ts",
      "lib/ai/reply.ts",
      "lib/ai/tokens.ts",
      "lib/ai/stream.ts",
      "lib/ai/chat.ts",
      "lib/ai/chatRunner.ts",
      "store/useAiStore.ts",
      "components/ai/AiResultDialog.tsx",
      "components/ai/AiToolbarButton.tsx",
      "components/ai/AiChatPanel.tsx",
      "components/ai/RichText.tsx",
    ];
    for (const file of others)
      expect(src(file), file).not.toMatch(/\bfetch\s*\(/);
    expect(src("lib/ai/provider/ollama.ts")).toMatch(/\bfetch\s*\(/);
  });
});
