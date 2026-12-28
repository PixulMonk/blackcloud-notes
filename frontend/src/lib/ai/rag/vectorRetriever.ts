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

// One embedded piece of a note: what the search ranks.
export interface IndexedChunk {
  id: string; // the note's id
  chunk: string; // the raw text, kept for snippets
  embedding: number[];
}

const embeddedTitle = ({ title, path }: IndexableNote) =>
  path ? `${path} / ${title}` : title;

// Splits notes into chunks and embeds them, all in one request to the model.
// This is the slow step.
export async function embedNotes(
  notes: IndexableNote[],
  provider: LlmProvider,
  model: string,
  prefixes: EmbedPrefixes = NOMIC_PREFIXES,
): Promise<IndexedChunk[]> {
  const entries = notes.flatMap((note) =>
    chunkForEmbedding(note.markdown).map((text) => ({
      noteId: note.id,
      chunk: text,
      text: `${prefixes.document}${embeddedTitle(note)}\n${text}`,
    })),
  );
  if (!entries.length) return [];

  const vectors = await provider.embed(
    model,
    entries.map((en) => en.text),
  );

  return entries.map((en, i) => ({
    id: en.noteId,
    chunk: en.chunk,
    embedding: vectors[i],
  }));
}

// Turns embedded chunks into the search function, which only has to embed the
// question. It ranks chunks, then keeps each note's best one, so it returns
// notes with the score of their best chunk. In memory.
export function makeRetrieverFromChunks(
  index: IndexedChunk[],
  provider: LlmProvider,
  model: string,
  prefixes: EmbedPrefixes = NOMIC_PREFIXES,
): ScoredRetriever {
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

// Both steps at once, for callers that index everything up front (the evals
// and the help pages).
export async function makeScoredVectorRetriever(
  notes: IndexableNote[],
  provider: LlmProvider,
  model: string,
  prefixes: EmbedPrefixes = NOMIC_PREFIXES,
): Promise<ScoredRetriever> {
  const index = await embedNotes(notes, provider, model, prefixes);
  return makeRetrieverFromChunks(index, provider, model, prefixes);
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
