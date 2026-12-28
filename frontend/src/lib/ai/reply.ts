// Cleans up the raw text of a model's reply: separates "thinking" from the
// answer and removes a code fence some models wrap the whole answer in.

export interface SplitReply {
  content: string;
  thinking: string;
  // True while the reply is still inside an unfinished thinking block.
  inThinking: boolean;
}

const OPEN = /<think(?:ing)?>/i;
const CLOSE = /<\/think(?:ing)?>/i;
// A tag that has only partly arrived, e.g. "<thi" at the end of the stream.
const PARTIAL_TAG = /<\/?(?:t(?:h(?:i(?:n(?:k(?:i(?:n(?:g)?)?)?)?)?)?)?)?$/i;

function tagLength(text: string, pattern: RegExp, at: number): number {
  const match = pattern.exec(text.slice(at));
  return match ? match[0].length : 0;
}

// Pass final=true once the stream has ended, so a trailing "<" is kept.
export function splitThinking(raw: string, final = false): SplitReply {
  let content = raw;
  let thinking = "";
  let inThinking = false;

  for (let guard = 0; guard < 1000; guard++) {
    const open = content.search(OPEN);
    const close = content.search(CLOSE);

    // A closing tag with no opener before it: some models start the reply
    // already "inside" thinking, so everything before the tag is reasoning.
    if (close !== -1 && (open === -1 || close < open)) {
      thinking += content.slice(0, close);
      content = content.slice(close + tagLength(content, CLOSE, close));
      continue;
    }

    if (open !== -1) {
      const afterOpen = content.slice(open + tagLength(content, OPEN, open));
      const end = afterOpen.search(CLOSE);
      if (end === -1) {
        thinking += afterOpen;
        content = content.slice(0, open);
        inThinking = true;
        break;
      }
      thinking += afterOpen.slice(0, end);
      content =
        content.slice(0, open) +
        afterOpen.slice(end + tagLength(afterOpen, CLOSE, end));
      continue;
    }
    break;
  }

  if (!final && !inThinking) content = content.replace(PARTIAL_TAG, "");

  return {
    content: content.replace(/^\s+/, ""),
    thinking: thinking.trim(),
    inThinking,
  };
}

// Models often answer with ```markdown ... ``` around the whole reply.
export function unwrapFence(text: string): string {
  const match =
    /^```(?:markdown|md)?[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/i.exec(
      text.trim(),
    );
  if (!match || match[1].includes("```")) return text;
  return match[1];
}

export function cleanReply(
  rawContent: string,
  thinkingField = "",
  final = false,
): SplitReply {
  const split = splitThinking(rawContent, final);
  const thinking = [thinkingField.trim(), split.thinking]
    .filter(Boolean)
    .join("\n\n");
  return {
    content: final ? unwrapFence(split.content).trim() : split.content,
    thinking,
    inThinking: split.inThinking,
  };
}
