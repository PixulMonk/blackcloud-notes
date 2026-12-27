import type { LlmProvider } from "@/lib/ai/provider/types";
import {
  EMBED_MODEL,
  HELP_MIN_SCORE,
  HELP_SCORE_MARGIN,
} from "@/lib/ai/rag/constants";
import { helpDocuments } from "@/lib/ai/rag/helpDocs";
import { keepRelevant } from "@/lib/ai/rag/relevance";
import type { ScoredRetriever } from "@/lib/ai/rag/types";
import { makeScoredVectorRetriever } from "@/lib/ai/rag/vectorRetriever";

// How many help entries the model can get back, before the cutoffs trim them.
const HELP_RESULTS = 3;

export interface HelpHit {
  question: string;
  answer: string;
}

// The help pages are public text, so this index holds no user data: it is not
// wiped on lock, and it is built once and kept. A failed build is not kept.
let cached: { model: string; retriever: Promise<ScoredRetriever> } | null =
  null;

function getHelpRetriever(
  provider: LlmProvider,
  model: string,
): Promise<ScoredRetriever> {
  if (cached?.model === model) return cached.retriever;

  const retriever = makeScoredVectorRetriever(
    helpDocuments(),
    provider,
    model,
  );
  cached = { model, retriever };
  retriever.catch(() => {
    if (cached?.retriever === retriever) cached = null;
  });
  return retriever;
}

export function clearHelpIndex(): void {
  cached = null;
}

// Finds the Help & Support entries that answer a question about BlackCloud.
// Returns none when nothing is close enough. Throws if embedding fails.
export async function searchHelp(
  provider: LlmProvider,
  query: string,
): Promise<HelpHit[]> {
  const retriever = await getHelpRetriever(provider, EMBED_MODEL);
  const kept = keepRelevant(
    await retriever(query, HELP_RESULTS),
    HELP_MIN_SCORE,
    HELP_SCORE_MARGIN,
  );
  const byId = new Map(helpDocuments().map((doc) => [doc.id, doc]));
  return kept.flatMap(({ id }) => {
    const doc = byId.get(id);
    return doc ? [{ question: doc.title, answer: doc.markdown }] : [];
  });
}
