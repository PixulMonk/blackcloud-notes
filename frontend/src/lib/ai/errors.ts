export type LlmErrorCode =
  | "invalid_endpoint"
  | "unreachable"
  | "forbidden"
  | "model_not_found"
  | "server_error"
  | "bad_response"
  | "empty_reply"
  | "timeout"
  | "aborted";

// Messages here are fixed strings on purpose. They must never include request
// or response bodies, because those contain the user's note text.
const MESSAGES: Record<LlmErrorCode, string> = {
  invalid_endpoint: "The Ollama address isn't valid.",
  unreachable:
    "Couldn't reach Ollama. Check Settings > Advanced and run Test connection.",
  forbidden:
    "Ollama refused the request. It may not allow this site (OLLAMA_ORIGINS).",
  model_not_found: "Ollama doesn't have that model. Pick another in Settings.",
  server_error: "Ollama returned an error.",
  bad_response: "Ollama sent a reply BlackCloud couldn't read.",
  empty_reply: "The model didn't write an answer. Try asking again.",
  timeout: "Ollama took too long to respond.",
  aborted: "Cancelled.",
};

export class LlmError extends Error {
  code: LlmErrorCode;
  status?: number;

  constructor(code: LlmErrorCode, status?: number) {
    super(MESSAGES[code]);
    this.name = "LlmError";
    this.code = code;
    this.status = status;
  }
}

export const isAbort = (error: unknown): boolean =>
  error instanceof LlmError && error.code === "aborted";
