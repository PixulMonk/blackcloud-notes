import { cleanReply } from "@/lib/ai/reply";
import type {
  ChatRequest,
  LlmProvider,
  ToolCall,
} from "@/lib/ai/provider/types";

export interface PartialReply {
  content: string;
  thinking: string;
}

export interface CollectedReply extends PartialReply {
  toolCalls: ToolCall[];
}

// Reads a streamed reply to the end. `content` has thinking blocks and a
// wrapping code fence removed. `onDelta` is called as text arrives. Throws if
// the request fails or is aborted; it does not decide what an empty reply
// means, since a reply that only asks for a tool is legitimately empty.
export async function collectReply(
  provider: LlmProvider,
  request: ChatRequest,
  onDelta?: (partial: PartialReply) => void,
): Promise<CollectedReply> {
  let raw = "";
  let thinkingField = "";
  const toolCalls: ToolCall[] = [];

  for await (const chunk of provider.chat(request)) {
    if (chunk.content) raw += chunk.content;
    if (chunk.thinking) thinkingField += chunk.thinking;
    if (chunk.toolCalls) toolCalls.push(...chunk.toolCalls);
    if (onDelta && (chunk.content || chunk.thinking)) {
      const { content, thinking } = cleanReply(raw, thinkingField);
      onDelta({ content, thinking });
    }
  }

  const { content, thinking } = cleanReply(raw, thinkingField, true);
  return { content, thinking, toolCalls };
}

// Like collectReply, for a reply the user is waiting on. A thinking model can
// put its whole answer in the reasoning and end with nothing to show, so that
// one case is asked again with thinking turned off.
export async function collectAnswer(
  provider: LlmProvider,
  request: ChatRequest,
  onDelta?: (partial: PartialReply) => void,
): Promise<CollectedReply> {
  const first = await collectReply(provider, request, onDelta);
  if (first.content || first.toolCalls.length || !first.thinking) return first;

  // The first attempt's reasoning stays on screen while the second one runs.
  const second = await collectReply(
    provider,
    { ...request, think: false },
    onDelta &&
      (({ content }) => onDelta({ content, thinking: first.thinking })),
  );
  return { ...second, thinking: first.thinking };
}
