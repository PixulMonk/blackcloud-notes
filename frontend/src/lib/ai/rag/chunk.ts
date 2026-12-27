import { estimateTokens } from "../tokens";
import type { ChunkOptions } from "./types";

const DEFAULTS: ChunkOptions = { targetTokens: 300, maxTokens: 450 };

// A "#" to "######" at the start of a line (up to 3 spaces of indent), then a space.
const HEADING = /^ {0,3}#{1,6}\s+\S/;
// A line that opens or closes a fenced code block.
const FENCE = /^\s*(```|~~~)/;
// A blank line (possibly with stray spaces) between paragraphs.
const PARAGRAPH_BREAK = /\n\s*\n/;
// Sentence ends that are really abbreviations, so we must not cut after them.
const ABBREVIATION = /\b(?:Dr|Mr|Mrs|Ms|Prof|Sr|Jr|St|vs|e\.g|i\.e)\.$/i;

// A piece of text plus the separator that goes before it when joined to the
// previous piece.
interface Unit {
  text: string;
  sep: string;
}

// Step 1: cut the note into sections at headings. A "#" inside a code block
// (a shell comment, say) is not a heading.
function splitSections(markdown: string): string[] {
  const sections: string[] = [];
  let current: string[] = [];
  let inFence = false;

  for (const line of markdown.split(/\r?\n/)) {
    if (FENCE.test(line)) inFence = !inFence;
    if (!inFence && HEADING.test(line) && current.length > 0) {
      sections.push(current.join("\n"));
      current = [];
    }
    current.push(line);
  }
  sections.push(current.join("\n"));

  return sections.map((s) => s.trim()).filter(Boolean);
}

function splitSentences(text: string): string[] {
  const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
  const sentences: string[] = [];
  for (const { segment } of segmenter.segment(text)) {
    const piece = segment.trim();
    if (!piece) continue;
    // "Dr." ends a segment, but the sentence carries on: glue the next piece on.
    const last = sentences.length - 1;
    if (last >= 0 && ABBREVIATION.test(sentences[last])) {
      sentences[last] += " " + piece;
    } else {
      sentences.push(piece);
    }
  }
  return sentences;
}

// Last resort: cut by size, walking the text and counting estimated tokens the
// same way estimateTokens does (ASCII ~ 1/3.5 token, anything else 1 token).
function hardCut(text: string, maxTokens: number): string[] {
  const pieces: string[] = [];
  let current = "";
  let cost = 0;
  for (const char of text) {
    const charCost = char.charCodeAt(0) < 128 ? 1 / 3.5 : 1;
    if (cost + charCost > maxTokens && current) {
      pieces.push(current);
      current = "";
      cost = 0;
    }
    current += char;
    cost += charCost;
  }
  if (current) pieces.push(current);
  return pieces;
}

// Step 2: break a unit that is still too big, using the best boundary
// available: paragraphs, then lines, then sentences, then a hard cut.
const LADDER: Array<{
  sep: string;
  split: (text: string, max: number) => string[];
}> = [
  { sep: "\n\n", split: (t) => t.split(PARAGRAPH_BREAK) },
  { sep: "\n", split: (t) => t.split("\n") },
  { sep: " ", split: (t) => splitSentences(t) },
  { sep: "", split: (t, max) => hardCut(t, max) },
];

function splitToFit(unit: Unit, maxTokens: number, level = 0): Unit[] {
  if (estimateTokens(unit.text) <= maxTokens) return [unit];
  if (level >= LADDER.length) return [unit];

  const { sep, split } = LADDER[level];
  const parts = split(unit.text, maxTokens)
    .map((p) => p.trim())
    .filter(Boolean);

  // This boundary doesn't exist in the text; try the next one down.
  if (parts.length <= 1) return splitToFit(unit, maxTokens, level + 1);

  return parts.flatMap((part, i) =>
    splitToFit(
      { text: part, sep: i === 0 ? unit.sep : sep },
      maxTokens,
      level + 1,
    ),
  );
}

// Step 3: glue neighbouring units back together until a chunk reaches the
// target size. This stops notes with a heading on every tiny entry from
// turning into hundreds of near-empty chunks.
function pack(units: Unit[], targetTokens: number): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const unit of units) {
    if (!current) {
      current = unit.text;
    } else if (estimateTokens(current + unit.sep + unit.text) <= targetTokens) {
      current += unit.sep + unit.text;
    } else {
      chunks.push(current);
      current = unit.text;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function chunkForEmbedding(
  markdown: string,
  options: Partial<ChunkOptions> = {},
): string[] {
  const { targetTokens, maxTokens } = { ...DEFAULTS, ...options };
  if (maxTokens <= 0 || targetTokens <= 0) {
    throw new Error("chunk sizes must be positive");
  }

  const units = splitSections(markdown).flatMap((section) =>
    splitToFit({ text: section, sep: "\n\n" }, maxTokens),
  );
  // Drop chunks with no letters or digits (an empty "#", a lone "---"): there
  // is nothing to search on, and their vectors would only add noise.
  return pack(units, Math.min(targetTokens, maxTokens)).filter((c) =>
    /[\p{L}\p{N}]/u.test(c),
  );
}
