export interface ToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  // Assistant messages that asked for tools.
  toolCalls?: ToolCall[];
  // Tool result messages.
  toolName?: string;
}

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ChatRequest {
  model: string;
  messages: ChatMessage[];
  numCtx: number;
  tools?: ToolSpec[];
  // Only send for models that report the "thinking" capability.
  think?: boolean;
  signal?: AbortSignal;
}

export interface ChatChunk {
  content?: string;
  thinking?: string;
  toolCalls?: ToolCall[];
  done: boolean;
}

export interface ModelSummary {
  name: string;
  sizeBytes?: number;
}

export interface ModelInfo {
  capabilities: string[];
  contextLength?: number;
}

export type DiagnoseStatus =
  | "ok"
  | "invalid_url"
  | "blocked_by_csp"
  | "mixed_content"
  | "cors"
  | "blocked_by_browser"
  | "unreachable"
  | "not_ollama";

export interface DiagnoseResult {
  status: DiagnoseStatus;
  // Set when status is "ok".
  version?: string;
  // Set when status is "ok" and the server is older than we've tested.
  outdated?: boolean;
  // The page origin the user needs in OLLAMA_ORIGINS (status "cors").
  pageOrigin?: string;
}

// The only surface the rest of the app uses to reach a language model.
export interface LlmProvider {
  listModels(signal?: AbortSignal): Promise<ModelSummary[]>;
  showModel(name: string, signal?: AbortSignal): Promise<ModelInfo>;
  chat(request: ChatRequest): AsyncIterable<ChatChunk>;
  embed(
    model: string,
    texts: string[],
    signal?: AbortSignal,
  ): Promise<number[][]>;
}
