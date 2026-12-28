// The ONLY file in the app allowed to call fetch() for language-model traffic
// (enforced by an ESLint rule). Requests go straight from the browser to the
// user's Ollama; nothing here touches BlackCloud's backend.
//
// Rules for this file:
//  - Never log. Request and response bodies contain the user's note text.
//  - Never put a body, or text derived from one, into an error message.
import { checkEndpoint } from "@/lib/ai/endpoint";
import { LlmError } from "@/lib/ai/errors";
import type {
  ChatChunk,
  ChatMessage,
  ChatRequest,
  DiagnoseResult,
  LlmProvider,
  ModelInfo,
  ModelSummary,
  ToolCall,
} from "@/lib/ai/provider/types";

const META_TIMEOUT_MS = 5_000;
const PROBE_TIMEOUT_MS = 5_000;
// Time allowed to receive response headers for a chat request. Loading a large
// model into memory can be slow, so this is generous. Streaming has no limit;
// the user cancels with the abort signal.
const CHAT_CONNECT_TIMEOUT_MS = 120_000;

const EMBED_TIMEOUT_MS = 120_000;

// Oldest Ollama we've tested against (capabilities in /api/show, `think`).
const MIN_TESTED_VERSION: [number, number] = [0, 9];

function anySignal(...signals: Array<AbortSignal | undefined>): AbortSignal {
  return AbortSignal.any(signals.filter((s): s is AbortSignal => !!s));
}

function resolveBase(endpoint: string): string {
  const check = checkEndpoint(endpoint);
  if (!check.ok) throw new LlmError("invalid_endpoint");
  return check.origin;
}

function toLlmError(error: unknown, userSignal?: AbortSignal): LlmError {
  if (error instanceof LlmError) return error;
  if (userSignal?.aborted) return new LlmError("aborted");
  if (error instanceof DOMException) {
    if (error.name === "TimeoutError") return new LlmError("timeout");
    if (error.name === "AbortError") return new LlmError("aborted");
  }
  // fetch() rejects with a bare TypeError for network, CORS, and CSP failures.
  return new LlmError("unreachable");
}

function throwForStatus(status: number): never {
  if (status === 403) throw new LlmError("forbidden", status);
  if (status === 404) throw new LlmError("model_not_found", status);
  throw new LlmError("server_error", status);
}

async function requestJson(
  base: string,
  path: string,
  init: { method: "GET" | "POST"; body?: unknown },
  userSignal: AbortSignal | undefined,
  timeoutMs: number,
): Promise<unknown> {
  try {
    const response = await fetch(`${base}${path}`, {
      method: init.method,
      headers: init.body ? { "Content-Type": "application/json" } : undefined,
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: anySignal(userSignal, AbortSignal.timeout(timeoutMs)),
      // Never send cookies or credentials to the model server.
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) throwForStatus(response.status);
    return await response.json();
  } catch (error) {
    throw toLlmError(error, userSignal);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseToolCalls(raw: unknown): ToolCall[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const calls: ToolCall[] = [];
  for (const item of raw) {
    const fn = isRecord(item) && isRecord(item.function) ? item.function : null;
    if (!fn || typeof fn.name !== "string") continue;
    calls.push({
      name: fn.name,
      arguments: isRecord(fn.arguments) ? fn.arguments : {},
    });
  }
  return calls.length ? calls : undefined;
}

function toWireMessage(message: ChatMessage): Record<string, unknown> {
  const wire: Record<string, unknown> = {
    role: message.role,
    content: message.content,
  };
  if (message.toolCalls?.length) {
    wire.tool_calls = message.toolCalls.map((call) => ({
      function: { name: call.name, arguments: call.arguments },
    }));
  }
  if (message.role === "tool" && message.toolName) {
    wire.tool_name = message.toolName;
  }
  return wire;
}

function parseLine(line: string): ChatChunk {
  let data: unknown;
  try {
    data = JSON.parse(line);
  } catch {
    throw new LlmError("bad_response");
  }
  if (!isRecord(data)) throw new LlmError("bad_response");
  // Ollama reports mid-stream failures as {"error": "..."}. The text can echo
  // prompt content, so it is deliberately dropped.
  if ("error" in data) throw new LlmError("server_error");

  const message = isRecord(data.message) ? data.message : {};
  return {
    content: typeof message.content === "string" ? message.content : undefined,
    thinking:
      typeof message.thinking === "string" ? message.thinking : undefined,
    toolCalls: parseToolCalls(message.tool_calls),
    done: data.done === true,
  };
}

export function createOllamaProvider(endpoint: string): LlmProvider {
  const base = resolveBase(endpoint);

  return {
    async listModels(signal) {
      const data = await requestJson(
        base,
        "/api/tags",
        { method: "GET" },
        signal,
        META_TIMEOUT_MS,
      );
      const models =
        isRecord(data) && Array.isArray(data.models) ? data.models : null;
      if (!models) throw new LlmError("bad_response");

      const result: ModelSummary[] = [];
      for (const model of models) {
        if (isRecord(model) && typeof model.name === "string") {
          result.push({
            name: model.name,
            sizeBytes: typeof model.size === "number" ? model.size : undefined,
          });
        }
      }
      return result;
    },

    async showModel(name, signal) {
      const data = await requestJson(
        base,
        "/api/show",
        { method: "POST", body: { model: name } },
        signal,
        META_TIMEOUT_MS,
      );
      if (!isRecord(data)) throw new LlmError("bad_response");

      const capabilities = Array.isArray(data.capabilities)
        ? data.capabilities.filter((c): c is string => typeof c === "string")
        : [];

      // The context length key is prefixed by the architecture,
      // e.g. "llama.context_length".
      let contextLength: number | undefined;
      if (isRecord(data.model_info)) {
        const arch = data.model_info["general.architecture"];
        const value =
          typeof arch === "string"
            ? data.model_info[`${arch}.context_length`]
            : undefined;
        if (typeof value === "number" && value > 0) contextLength = value;
      }

      return { capabilities, contextLength } satisfies ModelInfo;
    },

    async *chat(request: ChatRequest): AsyncGenerator<ChatChunk> {
      const body: Record<string, unknown> = {
        model: request.model,
        messages: request.messages.map(toWireMessage),
        stream: true,
        options: { num_ctx: request.numCtx },
      };
      if (request.tools?.length) {
        body.tools = request.tools.map((tool) => ({
          type: "function",
          function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters,
          },
        }));
      }
      if (request.think !== undefined) body.think = request.think;

      // The connect timeout only covers waiting for response headers; it is
      // cleared once streaming starts so long generations aren't cut off.
      const connectAbort = new AbortController();
      const connectTimer = setTimeout(
        () => connectAbort.abort(new DOMException("", "TimeoutError")),
        CHAT_CONNECT_TIMEOUT_MS,
      );
      const signal = anySignal(request.signal, connectAbort.signal);

      let response: Response;
      try {
        response = await fetch(`${base}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal,
          credentials: "omit",
          cache: "no-store",
          referrerPolicy: "no-referrer",
        });
      } catch (error) {
        throw toLlmError(error, request.signal);
      } finally {
        clearTimeout(connectTimer);
      }

      if (!response.ok) throwForStatus(response.status);
      if (!response.body) throw new LlmError("bad_response");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let newline = buffer.indexOf("\n");
          while (newline !== -1) {
            const line = buffer.slice(0, newline).trim();
            buffer = buffer.slice(newline + 1);
            if (line) yield parseLine(line);
            newline = buffer.indexOf("\n");
          }
        }
        buffer += decoder.decode();
        const tail = buffer.trim();
        if (tail) yield parseLine(tail);
      } catch (error) {
        throw toLlmError(error, request.signal);
      } finally {
        // Releases the connection if the consumer stops early or cancels.
        reader.cancel().catch(() => undefined);
      }
    },

    async embed(model, texts, signal) {
      if (texts.length === 0) return [];

      const data = await requestJson(
        base,
        "/api/embed",
        { method: "POST", body: { model, input: texts } },
        signal,
        EMBED_TIMEOUT_MS,
      );

      const embeddings = isRecord(data) ? data.embeddings : null;

      if (
        !Array.isArray(embeddings) ||
        embeddings.length !== texts.length ||
        !embeddings.every(
          (vector) =>
            Array.isArray(vector) && vector.every((n) => typeof n === "number"),
        )
      ) {
        throw new LlmError("bad_response");
      }
      return embeddings as number[][];
    },
  };
}

// ---------------------------------------------------------------------------
// Connection diagnostics
// ---------------------------------------------------------------------------

export interface DiagnoseEnvironment {
  // Origin of the BlackCloud page, e.g. https://app.blackcloudhq.com.
  pageOrigin: string;
  // True when this page ships a CSP that limits connect-src to loopback.
  cspEnforced: boolean;
}

export function readEnvironment(): DiagnoseEnvironment {
  const hasCspTag =
    typeof document !== "undefined" &&
    !!document.querySelector('meta[http-equiv="Content-Security-Policy"]');
  return { pageOrigin: window.location.origin, cspEnforced: hasCspTag };
}

function isOutdated(version: string): boolean {
  const match = /^(\d+)\.(\d+)/.exec(version);
  if (!match) return false;
  const [major, minor] = [Number(match[1]), Number(match[2])];
  const [minMajor, minMinor] = MIN_TESTED_VERSION;
  return major < minMajor || (major === minMajor && minor < minMinor);
}

// Browsers expose "may this site reach devices on my network" as a permission
// whose name has changed between versions, so ask for each known name.
async function isNetworkAccessDenied(): Promise<boolean> {
  const names = ["loopback-network", "local-network-access", "local-network"];
  for (const name of names) {
    try {
      const status = await navigator.permissions.query({
        name: name as PermissionName,
      });
      if (status.state === "denied") return true;
    } catch {
      // Unknown permission name in this browser; try the next one.
    }
  }
  return false;
}

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export async function diagnoseConnection(
  endpoint: string,
  env: DiagnoseEnvironment = readEnvironment(),
): Promise<DiagnoseResult> {
  const check = checkEndpoint(endpoint);
  if (!check.ok) return { status: "invalid_url" };

  const { origin, loopback } = check;

  // This page's own security policy only lets it talk to loopback addresses,
  // so there is no point probing anything else.
  if (env.cspEnforced && !loopback) return { status: "blocked_by_csp" };

  // An https page can't call plain-http servers other than loopback ones.
  if (
    !loopback &&
    env.pageOrigin.startsWith("https:") &&
    origin.startsWith("http:")
  ) {
    return { status: "mixed_content" };
  }

  // Backstop for a policy we didn't recognise: the browser tells us when it
  // blocks a request, so note any violation that names this endpoint.
  let violated = false;
  const onViolation = (event: SecurityPolicyViolationEvent) => {
    if (event.blockedURI.startsWith(origin)) violated = true;
  };
  document.addEventListener("securitypolicyviolation", onViolation);

  try {
    // 1. A normal cross-origin request. Succeeds only if Ollama allows us.
    try {
      const response = await fetch(`${origin}/api/version`, {
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      if (!response.ok) return { status: "not_ollama" };
      const data: unknown = await response.json().catch(() => null);
      const version =
        isRecord(data) && typeof data.version === "string"
          ? data.version
          : null;
      if (!version) return { status: "not_ollama" };
      return { status: "ok", version, outdated: isOutdated(version) };
    } catch {
      // Fall through to work out why.
    }

    await nextTask(); // let a pending securitypolicyviolation event fire
    if (violated) return { status: "blocked_by_csp" };

    // 2. The same request without reading the answer. If this gets through
    // while the first didn't, something is listening but CORS refused us.
    let reachable = false;
    try {
      await fetch(`${origin}/api/version`, {
        mode: "no-cors",
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
        credentials: "omit",
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      reachable = true;
    } catch {
      reachable = false;
    }

    if (reachable) return { status: "cors", pageOrigin: env.pageOrigin };
    if (await isNetworkAccessDenied()) return { status: "blocked_by_browser" };
    return { status: "unreachable" };
  } finally {
    document.removeEventListener("securitypolicyviolation", onViolation);
  }
}
