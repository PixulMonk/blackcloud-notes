import type { LlmProvider } from "@/lib/ai/provider/types";
import { retrieveTopChunks } from "@/lib/ai/rag/vector";
import type {
  IndexableNote,
  Retriever,
  ScoredRetriever,
} from "@/lib/ai/rag/types";
import { chunkForEmbedding } from "./chunk";

// Text put in front of what gets embedded. Each embedding model is trained with
// its own, so a model that isn't nomic-embed-text needs its own.
export interface EmbedPrefixes {
  document: string;
  query: string;
}

export const NOMIC_PREFIXES: EmbedPrefixes = {
  document: "search_document: ",
  query: "search_query: ",
};

// Splits every note into chunks and embeds them once (the slow part), then
// returns the search function, which only has to embed the question. It ranks
// chunks, then keeps each note's best one, so it returns notes with the score
// of their best chunk. In memory.
export async function makeScoredVectorRetriever(
  notes: IndexableNote[],
  provider: LlmProvider,
  model: string,
  prefixes: EmbedPrefixes = NOMIC_PREFIXES,
): Promise<ScoredRetriever> {
  const entries = notes.flatMap((note) =>
    chunkForEmbedding(note.markdown).map((text) => ({
      noteId: note.id,
      chunk: text,
      text: `${prefixes.document}${note.title}\n${text}`,
    })),
  );

  const vectors = await provider.embed(
    model,
    entries.map((en) => en.text),
  );

  const index = entries.map((en, i) => ({
    id: en.noteId,
    chunk: en.chunk,
    embedding: vectors[i],
  }));

  return async (query, k) => {
    const [queryVector] = await provider.embed(model, [
      `${prefixes.query}${query}`,
    ]);
    const seenIds = new Set<string>();

    // Best chunk first, so a note's first appearance is its best score.
    const result = retrieveTopChunks(queryVector, index, index.length).flatMap(
      (hit) => {
        if (seenIds.has(hit.id)) return [];
        seenIds.add(hit.id);
        return [{ id: hit.id, score: hit.score, chunk: hit.chunk }];
      },
    );

    return result.slice(0, k);
  };
}

// Just the note ids, for callers (the eval) that don't need the scores.
export async function makeVectorRetriever(
  notes: IndexableNote[],
  provider: LlmProvider,
  model: string,
  prefixes: EmbedPrefixes = NOMIC_PREFIXES,
): Promise<Retriever> {
  const scored = await makeScoredVectorRetriever(
    notes,
    provider,
    model,
    prefixes,
  );
  return async (query, k) => (await scored(query, k)).map((hit) => hit.id);
}
