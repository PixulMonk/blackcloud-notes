// Rough token counting. We can't run the model's tokenizer in the browser, so
// this errs on the high side: it is better to warn early than to let Ollama
// quietly cut the start of a note off to fit its context window.

export function estimateTokens(text: string): number {
  let ascii = 0;
  let other = 0;
  for (const char of text) {
    if (char.charCodeAt(0) < 128) ascii++;
    else other++;
  }
  // English text averages 4+ characters per token; code, numbers and
  // punctuation are denser. Non-Latin scripts are often a token per character.
  return Math.ceil(ascii / 3.5 + other);
}

// Room kept for instructions and the model's own formatting.
export const PROMPT_OVERHEAD_TOKENS = 600;
// Room kept for a summary.
export const SUMMARY_RESERVE_TOKENS = 700;

export type BudgetLevel = "ok" | "warn" | "chunked" | "over";

export interface Budget {
  tokens: number;
  needed: number;
  available: number;
  level: BudgetLevel;
  // Number of pieces a summary has to be split into.
  parts: number;
}

export function chunkTokenLimit(numCtx: number): number {
  return Math.max(400, Math.floor((numCtx - PROMPT_OVERHEAD_TOKENS) * 0.7));
}

export function budgetFor(
  kind: "summarize" | "rewrite",
  text: string,
  numCtx: number,
): Budget {
  const tokens = estimateTokens(text);

  if (kind === "summarize") {
    const needed = tokens + SUMMARY_RESERVE_TOKENS + PROMPT_OVERHEAD_TOKENS;
    const fits = needed <= numCtx;
    return {
      tokens,
      needed,
      available: numCtx,
      level: fits ? "ok" : "chunked",
      parts: fits ? 1 : Math.ceil(tokens / chunkTokenLimit(numCtx)),
    };
  }

  // A rewrite sends the text in and gets roughly the same amount back, and
  // "make it longer" can grow it by half again.
  const needed = Math.ceil(tokens * 2.5) + PROMPT_OVERHEAD_TOKENS;
  const level: BudgetLevel =
    needed > numCtx ? "over" : needed > numCtx * 0.8 ? "warn" : "ok";
  return { tokens, needed, available: numCtx, level, parts: 1 };
}

const FENCE = /^\s{0,3}(```|~~~)/;

// Splits Markdown into pieces of at most maxTokens, preferring to break at
// headings, then blank lines, then lines, and never inside a code fence unless
// a single fence is itself too large.
export function chunkMarkdown(markdown: string, maxTokens: number): string[] {
  const blocks: string[] = [];
  let current: string[] = [];
  let inFence = false;

  const flush = () => {
    if (current.length) blocks.push(current.join("\n"));
    current = [];
  };

  for (const line of markdown.split("\n")) {
    if (FENCE.test(line)) inFence = !inFence;
    if (!inFence && line.trim() === "" && !FENCE.test(line)) {
      flush();
      continue;
    }
    current.push(line);
  }
  flush();

  const pieces: string[] = [];
  for (const block of blocks) {
    if (estimateTokens(block) <= maxTokens) {
      pieces.push(block);
      continue;
    }
    // One block alone is too big: fall back to lines, then to raw slices.
    let run: string[] = [];
    const emit = () => {
      if (run.length) pieces.push(run.join("\n"));
      run = [];
    };
    for (const line of block.split("\n")) {
      if (estimateTokens(line) > maxTokens) {
        emit();
        const size = Math.max(200, Math.floor(maxTokens * 3));
        for (let i = 0; i < line.length; i += size) {
          pieces.push(line.slice(i, i + size));
        }
        continue;
      }
      if (estimateTokens([...run, line].join("\n")) > maxTokens) emit();
      run.push(line);
    }
    emit();
  }

  const chunks: string[] = [];
  let acc: string[] = [];
  const accTokens = () => estimateTokens(acc.join("\n\n"));
  for (const piece of pieces) {
    const startsSection = /^#{1,6}\s/.test(piece);
    const wouldOverflow =
      acc.length > 0 &&
      estimateTokens(acc.join("\n\n") + "\n\n" + piece) > maxTokens;
    // Start a new chunk at a heading once the current one is reasonably full.
    if (
      wouldOverflow ||
      (startsSection && acc.length > 0 && accTokens() > maxTokens * 0.5)
    ) {
      chunks.push(acc.join("\n\n"));
      acc = [];
    }
    acc.push(piece);
  }
  if (acc.length) chunks.push(acc.join("\n\n"));
  return chunks;
}
