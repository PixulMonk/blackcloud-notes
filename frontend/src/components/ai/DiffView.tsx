import { useMemo } from "react";
import { diffLines, diffWordsWithSpace } from "diff";

// Word-level diffs get slow on very large inputs, so big notes fall back to
// comparing whole lines.
const WORD_DIFF_LIMIT = 60_000;

interface DiffViewProps {
  before: string;
  after: string;
}

// Everything is rendered as plain text nodes; model output is never treated
// as HTML.
export default function DiffView({ before, after }: DiffViewProps) {
  const parts = useMemo(
    () =>
      before.length + after.length > WORD_DIFF_LIMIT
        ? diffLines(before, after)
        : diffWordsWithSpace(before, after),
    [before, after],
  );

  return (
    <pre
      className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed"
      aria-label="Changes"
    >
      {parts.map((part, i) =>
        part.added ? (
          <ins
            key={i}
            className="bg-emerald-500/20 text-foreground no-underline"
          >
            {part.value}
          </ins>
        ) : part.removed ? (
          <del key={i} className="bg-red-500/20 text-foreground/70">
            {part.value}
          </del>
        ) : (
          <span key={i}>{part.value}</span>
        ),
      )}
    </pre>
  );
}
