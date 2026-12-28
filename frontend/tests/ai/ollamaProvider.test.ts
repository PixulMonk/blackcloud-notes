import { afterEach, describe, expect, it, vi } from "vitest";
import { createOllamaProvider } from "@/lib/ai/provider/ollama";
import { LlmError } from "@/lib/ai/errors";
import { collect, jsonResponse, mockFetch, streamResponse } from "./helpers";

const ENDPOINT = "http://localhost:11434";
const SECRET = "my-secret-diary-entry-4417";

afterEach(() => vi.unstubAllGlobals());

const line = (obj: unknown) => JSON.stringify(obj) + "\n";

describe("createOllamaProvider", () => {
  it("rejects an invalid endpoint up front", () => {
    expect(() => createOllamaProvider("nope")).toThrowError(LlmError);
  });

  describe("chat streaming", () => {
    it("parses NDJSON split across arbitrary chunk boundaries", async () => {
      const full =
        line({ message: { role: "assistant", content: "Hel" }, done: false }) +
        line({ message: { role: "assistant", content: "lo" }, done: false }) +
        line({ message: { role: "assistant", content: "" }, done: true });
      // Cut mid-line and mid-UTF-8-free ASCII at awkward spots.
      const pieces = [full.slice(0, 20), full.slice(20, 75), full.slice(75)];
      mockFetch(() => streamResponse(pieces));

      const chunks = await collect(
        createOllamaProvider(ENDPOINT).chat({
          model: "m",
          numCtx: 4096,
          messages: [{ role: "user", content: "hi" }],
        }),
      );

      expect(chunks.map((c) => c.content ?? "").join("")).toBe("Hello");
      expect(chunks.at(-1)?.done).toBe(true);
    });

    it("handles a multi-byte character split between chunks", async () => {
      const bytes = new TextEncoder().encode(
        line({
          message: { role: "assistant", content: "café ☕" },
          done: true,
        }),
      );
      const cut = bytes.indexOf(0xe2) + 1; // inside the 3-byte "☕"
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(bytes.slice(0, cut));
          c.enqueue(bytes.slice(cut));
          c.close();
        },
      });
      mockFetch(() => new Response(stream));

      const chunks = await collect(
        createOllamaProvider(ENDPOINT).chat({
          model: "m",
          numCtx: 4096,
          messages: [{ role: "user", content: "hi" }],
        }),
      );
      expect(chunks[0].content).toBe("café ☕");
    });

    it("reads a final line that has no trailing newline", async () => {
      mockFetch(() =>
        streamResponse([
          JSON.stringify({ message: { content: "end" }, done: true }),
        ]),
      );
      const chunks = await collect(
        createOllamaProvider(ENDPOINT).chat({
          model: "m",
          numCtx: 1,
          messages: [],
        }),
      );
      expect(chunks).toHaveLength(1);
      expect(chunks[0].done).toBe(true);
    });

    it("surfaces thinking and tool calls", async () => {
      mockFetch(() =>
        streamResponse([
          line({ message: { thinking: "hmm" }, done: false }) +
            line({
              message: {
                tool_calls: [
                  { function: { name: "read_note", arguments: { id: "1" } } },
                  { function: { arguments: {} } }, // malformed, dropped
                ],
              },
              done: true,
            }),
        ]),
      );
      const chunks = await collect(
        createOllamaProvider(ENDPOINT).chat({
          model: "m",
          numCtx: 1,
          messages: [],
        }),
      );
      expect(chunks[0].thinking).toBe("hmm");
      expect(chunks[1].toolCalls).toEqual([
        { name: "read_note", arguments: { id: "1" } },
      ]);
    });

    it("sends the expected request without credentials", async () => {
      const fetchMock = mockFetch(() =>
        streamResponse([line({ message: { content: "" }, done: true })]),
      );
      await collect(
        createOllamaProvider(ENDPOINT).chat({
          model: "llama3.2",
          numCtx: 8192,
          think: false,
          messages: [
            { role: "system", content: "sys" },
            { role: "user", content: "hi" },
            {
              role: "assistant",
              content: "",
              toolCalls: [{ name: "t", arguments: { a: 1 } }],
            },
            { role: "tool", content: "result", toolName: "t" },
          ],
          tools: [
            { name: "t", description: "d", parameters: { type: "object" } },
          ],
        }),
      );

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("http://localhost:11434/api/chat");
      expect(init?.credentials).toBe("omit");
      expect(init?.referrerPolicy).toBe("no-referrer");
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({
        model: "llama3.2",
        stream: true,
        think: false,
        options: { num_ctx: 8192 },
      });
      expect(body.messages[2].tool_calls).toEqual([
        { function: { name: "t", arguments: { a: 1 } } },
      ]);
      expect(body.messages[3]).toMatchObject({ role: "tool", tool_name: "t" });
      expect(body.tools[0]).toMatchObject({
        type: "function",
        function: { name: "t" },
      });
    });

    it("omits think and tools unless asked", async () => {
      const fetchMock = mockFetch(() =>
        streamResponse([line({ message: { content: "" }, done: true })]),
      );
      await collect(
        createOllamaProvider(ENDPOINT).chat({
          model: "m",
          numCtx: 1,
          messages: [],
        }),
      );
      const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
      expect("think" in body).toBe(false);
      expect("tools" in body).toBe(false);
    });
  });

  describe("abort", () => {
    it("stops streaming and reports 'aborted' when the user cancels", async () => {
      const controller = new AbortController();
      mockFetch((_url, init) => {
        const stream = new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(
              new TextEncoder().encode(
                line({ message: { content: "partial" }, done: false }),
              ),
            );
            init?.signal?.addEventListener("abort", () =>
              c.error(new DOMException("aborted", "AbortError")),
            );
          },
        });
        return new Response(stream);
      });

      const stream = createOllamaProvider(ENDPOINT).chat({
        model: "m",
        numCtx: 1,
        messages: [],
        signal: controller.signal,
      });
      const iterator = stream[Symbol.asyncIterator]();

      const first = await iterator.next();
      expect(first.value?.content).toBe("partial");

      controller.abort();
      await expect(iterator.next()).rejects.toMatchObject({ code: "aborted" });
    });

    it("reports 'aborted' when cancelled before the response arrives", async () => {
      const controller = new AbortController();
      mockFetch(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            );
          }),
      );
      const pending = collect(
        createOllamaProvider(ENDPOINT).chat({
          model: "m",
          numCtx: 1,
          messages: [],
          signal: controller.signal,
        }),
      );
      controller.abort();
      await expect(pending).rejects.toMatchObject({ code: "aborted" });
    });
  });

  describe("error mapping", () => {
    const run = () =>
      collect(
        createOllamaProvider(ENDPOINT).chat({
          model: "m",
          numCtx: 1,
          messages: [{ role: "user", content: SECRET }],
        }),
      );

    it.each([
      [403, "forbidden"],
      [404, "model_not_found"],
      [500, "server_error"],
      [400, "server_error"],
    ])("maps HTTP %i to %s", async (status, code) => {
      mockFetch(() => new Response("{}", { status }));
      await expect(run()).rejects.toMatchObject({ code, status });
    });

    it("maps a network failure to unreachable", async () => {
      mockFetch(() => {
        throw new TypeError("Failed to fetch");
      });
      await expect(run()).rejects.toMatchObject({ code: "unreachable" });
    });

    it("maps garbage in the stream to bad_response", async () => {
      mockFetch(() => streamResponse(["not json\n"]));
      await expect(run()).rejects.toMatchObject({ code: "bad_response" });
    });

    it("maps a mid-stream {error} to server_error", async () => {
      mockFetch(() => streamResponse([line({ error: "boom " + SECRET })]));
      await expect(run()).rejects.toMatchObject({ code: "server_error" });
    });

    it("never puts the request or response body into an error", async () => {
      const echoed = `model failed on: ${SECRET}`;
      const cases: Array<() => Response> = [
        () => new Response(JSON.stringify({ error: echoed }), { status: 500 }),
        () => new Response(JSON.stringify({ error: echoed }), { status: 404 }),
        () => streamResponse([line({ error: echoed })]),
        () => streamResponse([echoed + "\n"]),
      ];
      for (const make of cases) {
        mockFetch(make);
        const error = await run().catch((e) => e);
        expect(error).toBeInstanceOf(LlmError);
        const dump = JSON.stringify({
          message: error.message,
          name: error.name,
          stack: error.stack,
          ...error,
        });
        expect(dump).not.toContain(SECRET);
      }
    });
  });

  describe("listModels / showModel", () => {
    it("lists installed models", async () => {
      mockFetch(() =>
        jsonResponse({
          models: [
            { name: "llama3.2:latest", size: 123 },
            { name: "qwen3:8b" },
            { nope: true },
          ],
        }),
      );
      const models = await createOllamaProvider(ENDPOINT).listModels();
      expect(models).toEqual([
        { name: "llama3.2:latest", sizeBytes: 123 },
        { name: "qwen3:8b", sizeBytes: undefined },
      ]);
    });

    it("rejects an unexpected tags payload", async () => {
      mockFetch(() => jsonResponse({ something: "else" }));
      await expect(
        createOllamaProvider(ENDPOINT).listModels(),
      ).rejects.toMatchObject({ code: "bad_response" });
    });

    it("reads capabilities and the architecture-specific context length", async () => {
      const fetchMock = mockFetch(() =>
        jsonResponse({
          capabilities: ["completion", "tools", "thinking"],
          model_info: {
            "general.architecture": "qwen3",
            "qwen3.context_length": 40960,
          },
        }),
      );
      const info = await createOllamaProvider(ENDPOINT).showModel("qwen3:8b");
      expect(info).toEqual({
        capabilities: ["completion", "tools", "thinking"],
        contextLength: 40960,
      });
      expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
        model: "qwen3:8b",
      });
    });

    it("tolerates older servers with no capabilities or model_info", async () => {
      mockFetch(() => jsonResponse({}));
      const info = await createOllamaProvider(ENDPOINT).showModel("x");
      expect(info).toEqual({ capabilities: [], contextLength: undefined });
    });
  });

  describe("embed", () => {
    it("sends the texts and returns one vector per text, in order", async () => {
      const fetchMock = mockFetch(() =>
        jsonResponse({
          embeddings: [
            [0.1, 0.2],
            [0.3, 0.4],
          ],
        }),
      );

      const vectors = await createOllamaProvider(ENDPOINT).embed(
        "nomic-embed-text",
        ["first", "second"],
      );

      expect(vectors).toEqual([
        [0.1, 0.2],
        [0.3, 0.4],
      ]);

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("http://localhost:11434/api/embed");
      expect(init?.credentials).toBe("omit");
      expect(JSON.parse(String(init?.body))).toEqual({
        model: "nomic-embed-text",
        input: ["first", "second"],
      });
    });

    it("rejects a response with the wrong number of vectors", async () => {
      mockFetch(() => jsonResponse({ embeddings: [[0.1, 0.2]] }));
      await expect(
        createOllamaProvider(ENDPOINT).embed("m", ["a", "b"]),
      ).rejects.toMatchObject({ code: "bad_response" });
    });
  });
});
