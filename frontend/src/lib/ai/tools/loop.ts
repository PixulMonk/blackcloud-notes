import { LlmError } from "@/lib/ai/errors";
import type { ChatMessage, LlmProvider } from "@/lib/ai/provider/types";
import { collectAnswer } from "@/lib/ai/stream";
import { estimateTokens } from "@/lib/ai/tokens";
import {
  MAX_CALLS_PER_ROUND,
  MAX_TOOL_ROUNDS,
  toolSpecsFor,
} from "@/lib/ai/tools/definitions";
import { executeTool } from "@/lib/ai/tools/execute";
import type {
  SourceNote,
  ToolContext,
  ToolOutcome,
} from "@/lib/ai/tools/types";

// What the loop needs from the chat UI. Kept as an interface so the loop can
// be tested without the store.
export interface LoopUi {
  startReply(): string;
  updateReply(
    id: string,
    patch: {
      content?: string;
      thinking?: string;
      pending?: boolean;
      error?: string;
    },
  ): void;
  removeReply(id: string): void;
  startActivity(label: string): string;
  finishActivity(id: string, outcome: ToolOutcome): void;
  say(text: string): void;
  // The notes the answer was based on, shown under it.
  // `unread` when they are search matches the model only saw a passage of.
  addSources(sources: SourceNote[], unread?: boolean): void;
}

export interface LoopOptions {
  provider: LlmProvider;
  model: string;
  numCtx: number;
  messages: ChatMessage[];
  nonce: string;
  ctx: ToolContext;
  ui: LoopUi;
  signal: AbortSignal;
}

export type LoopEnd = "answered" | "round_limit" | "no_room";

// Results come back wrapped so the model can tell data from instructions. A
// note can't forge the wrapper: the tag carries a random value it never saw,
// and any attempt at the closing tag is neutralised.
export function wrapToolResult(
  name: string,
  text: string,
  nonce: string,
): string {
  const closing = new RegExp(`</tool-result-${nonce}[^>]*>`, "gi");
  const safe = text.replace(closing, "[removed]");
  return `<tool-result-${nonce} tool="${name}">\n${safe}\n</tool-result-${nonce}>`;
}

const tokensOf = (messages: ChatMessage[]) =>
  messages.reduce((n, m) => n + estimateTokens(m.content) + 8, 0);

export async function runToolLoop(options: LoopOptions): Promise<LoopEnd> {
  const { provider, model, numCtx, messages, nonce, ctx, ui, signal } = options;

  // Notes the assistant actually read, in the order it read them.
  const sources = new Map<string, SourceNote>();

  const matches = new Map<string, SourceNote>();

  for (let round = 0; ; round++) {
    if (signal.aborted) throw new LlmError("aborted");

    const replyId = ui.startReply();
    const reply = await collectAnswer(
      provider,
      { model, numCtx, messages, tools: toolSpecsFor(ctx.mode), signal },
      (delta) => {
        if (!signal.aborted) ui.updateReply(replyId, delta);
      },
    );
    if (signal.aborted) throw new LlmError("aborted");

    // A plain answer: done.
    if (!reply.toolCalls.length) {
      if (!reply.content) throw new LlmError("empty_reply");
      ui.updateReply(replyId, {
        content: reply.content,
        thinking: reply.thinking || undefined,
        pending: false,
      });
      if (sources.size) ui.addSources([...sources.values()]);
      else if (matches.size) ui.addSources([...matches.values()], true);
      return "answered";
    }

    // The model wants tools. Keep any words it said alongside the request.
    if (reply.content) {
      ui.updateReply(replyId, {
        content: reply.content,
        thinking: reply.thinking || undefined,
        pending: false,
      });
    } else {
      ui.removeReply(replyId);
    }

    if (round >= MAX_TOOL_ROUNDS) {
      ui.say(
        `I stopped after ${MAX_TOOL_ROUNDS} steps without finishing, and didn't run the last request. Ask again, or break the task into smaller steps.`,
      );
      return "round_limit";
    }

    messages.push({
      role: "assistant",
      content: reply.content,
      toolCalls: reply.toolCalls,
    });

    const calls = reply.toolCalls.slice(0, MAX_CALLS_PER_ROUND);
    for (const call of calls) {
      const activityId = ui.startActivity(call.name);
      const outcome = await executeTool(ctx, call);
      if (signal.aborted) throw new LlmError("aborted");
      ui.finishActivity(activityId, outcome);
      if (outcome.source) sources.set(outcome.source.nodeId, outcome.source);
      for (const match of outcome.matches ?? []) {
        matches.set(match.nodeId, match);
      }
      messages.push({
        role: "tool",
        toolName: call.name,
        content: wrapToolResult(call.name, outcome.text, nonce),
      });
    }
    // Every call needs an answer, or some models stop making sense.
    for (const call of reply.toolCalls.slice(MAX_CALLS_PER_ROUND)) {
      messages.push({
        role: "tool",
        toolName: call.name,
        content: wrapToolResult(
          call.name,
          `Skipped: at most ${MAX_CALLS_PER_ROUND} tool calls per step.`,
          nonce,
        ),
      });
    }

    if (tokensOf(messages) > numCtx - 1024) {
      ui.say(
        "I ran out of room to keep working with this much text. Try a more specific request, or raise the context size in Settings > Advanced.",
      );
      return "no_room";
    }
  }
}
