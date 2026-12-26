import type { LlmProvider } from "@/lib/ai/provider/types";
import { retrieveTopChunks } from "@/lib/ai/rag/vector";
import type { IndexableNote, Retriever } from "@/lib/ai/rag/types";

// Embeds every note once (the slow part), then returns the search function,
// which only has to embed the question. Prototype: whole notes, in memory.
export async function makeVectorRetriever(
  notes: IndexableNote[],
  provider: LlmProvider,
  model: string,
): Promise<Retriever> {
  const vectors = await provider.embed(
    model,
    notes.map((n) => `${n.title}\n${n.markdown}`),
  );
  const index = notes.map((n, i) => ({ id: n.id, embedding: vectors[i] }));

  return async (query, k) => {
    const [queryVector] = await provider.embed(model, [query]);
    return retrieveTopChunks(queryVector, index, k).map((hit) => hit.id);
  };
}
