import { LlmError } from "@/lib/ai/errors";
import type { LlmProvider } from "@/lib/ai/provider/types";
import { EMBED_MODEL } from "@/lib/ai/rag/constants";
import { getNoteRetriever } from "@/lib/ai/rag/noteIndex";
import { keepRelevant } from "@/lib/ai/rag/relevance";
import {
  findFile,
  searchNotes,
  type SearchHit,
  type SearchResult,
} from "@/lib/ai/tools/noteAccess";
import type { NoteHost } from "@/lib/ai/tools/types";

// The most notes the model can get back, before the score cutoffs trim them.
const SEMANTIC_RESULTS = 5;

export interface SemanticSearchResult extends SearchResult {
  // False when embeddings were unavailable and the keyword search answered.
  semantic: boolean;
  // True when the keyword search answered because Ollama doesn't have the
  // embedding model, so the user can be told how to install it.
  missingModel?: boolean;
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
  } catch (error) {
    return {
      ...(await searchNotes(host, query)),
      semantic: false,
      missingModel: isMissingModel(error),
    };
  }
}

export const isMissingModel = (error: unknown): boolean =>
  error instanceof LlmError && error.code === "model_not_found";
