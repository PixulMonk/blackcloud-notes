import type { LlmProvider } from "@/lib/ai/provider/types";
import {
  EMBED_MODEL,
  MIN_SCORE,
  SCORE_MARGIN,
} from "@/lib/ai/rag/constants";
import { getNoteRetriever } from "@/lib/ai/rag/noteIndex";
import type { ScoredNote } from "@/lib/ai/rag/types";
import {
  findFile,
  searchNotes,
  type SearchHit,
  type SearchResult,
} from "@/lib/ai/tools/noteAccess";
import type { NoteHost } from "@/lib/ai/tools/types";

// The most notes the model can get back, before the score cutoffs trim them.
const SEMANTIC_RESULTS = 5;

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

export interface SemanticSearchResult extends SearchResult {
  // False when embeddings were unavailable and the keyword search answered.
  semantic: boolean;
}

// Finds notes by meaning. An empty query still lists titles, and if the
// embedding step fails (Ollama down, model not installed) it falls back to the
// keyword search so the tool keeps working.
export async function semanticSearch(
  host: NoteHost,
  provider: LlmProvider,
  query: string,
): Promise<SemanticSearchResult> {
  if (!query.trim()) {
    return { ...(await searchNotes(host, query)), semantic: false };
  }

  try {
    const retriever = await getNoteRetriever(host, provider, EMBED_MODEL);
    const scored = keepRelevant(await retriever(query, SEMANTIC_RESULTS));
    const hits = scored.flatMap(({ id }): SearchHit[] => {
      const file = findFile(host, id);
      return file
        ? [{ id, title: file.node.title, path: file.path, snippet: "" }]
        : [];
    });
    return { hits, total: hits.length, titlesOnly: false, semantic: true };
  } catch {
    return { ...(await searchNotes(host, query)), semantic: false };
  }
}
