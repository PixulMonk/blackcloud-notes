import type { LlmProvider } from "@/lib/ai/provider/types";
import { retrieveTopChunks } from "@/lib/ai/rag/vector";
import type { IndexableNote, Retriever } from "@/lib/ai/rag/types";
import { chunkForEmbedding } from "./chunk";

// Splits every note into chunks and embeds them once (the slow part), then
// returns the search function, which only has to embed the question. It ranks
// chunks, then keeps each note's best one, so it returns note ids. In memory.
export async function makeVectorRetriever(
  notes: IndexableNote[],
  provider: LlmProvider,
  model: string,
): Promise<Retriever> {
  const entries = notes.flatMap((note) =>
    chunkForEmbedding(note.markdown).map((text) => ({
      noteId: note.id,
      text: `search_document:${note.title}\n${text}`,
    })),
  );

  const vectors = await provider.embed(
    model,
    entries.map((en) => en.text),
  );

  const index = entries.map((en, i) => ({
    id: en.noteId,
    embedding: vectors[i],
  }));

  return async (query, k) => {
    const [queryVector] = await provider.embed(model, [
      `search_query: ${query}`,
    ]);
    const seenIds = new Set<string>();

    const result = retrieveTopChunks(queryVector, index, index.length).flatMap(
      (hit) => {
        if (seenIds.has(hit.id)) return [];
        seenIds.add(hit.id);
        return [hit.id];
      },
    );

    return result.slice(0, k);
  };
}
