import { MIN_SCORE, SCORE_MARGIN } from "@/lib/ai/rag/constants";
import type { ScoredNote } from "@/lib/ai/rag/types";

// Keeps the results worth showing: none at all if even the best is too weak,
// otherwise only those close to the best. `hits` must be best first.
export function keepRelevant(
  hits: ScoredNote[],
  minScore = MIN_SCORE,
  margin = SCORE_MARGIN,
): ScoredNote[] {
  if (!hits.length || hits[0].score < minScore) return [];
  return hits.filter((hit) => hit.score >= hits[0].score - margin);
}
