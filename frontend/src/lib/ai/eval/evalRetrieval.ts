import type { EvalResult, Note, Query } from "./types";
import type { Retriever } from "../rag/types";
import { mrr, ndcg, recallAtk, keywordCoverage } from "./metrics";

export async function evalRetrieval(
  retriever: Retriever,
  // Only the id and text are used, so anything searchable (notes, help
  // entries) can be evaluated.
  notes: Array<Pick<Note, "id" | "markdown">>,
  queries: Query[],
  k: number,
): Promise<EvalResult> {
  const textById = new Map(notes.map((n) => [n.id, n.markdown]));
  // Running totals. Only the averages leave this function.
  const summary = {
    mrr: 0,
    ndcg: 0,
    recall: 0,
    keywordCoverage: 0,
    numQueries: 0,
  };

  for (const q of queries) {
    if (!q.answerable) {
      continue;
    }

    const retrieved = await retriever(q.query, k);
    const texts = retrieved.map((id) => textById.get(id) ?? "");
    const relevantIds = Object.keys(q.relevant);

    const mrrScore = mrr(relevantIds, retrieved);
    const ndcgScore = ndcg(k, q.relevant, retrieved);
    const recallScore = recallAtk(k, relevantIds, retrieved);
    const keywordCoverageScore = keywordCoverage(q.keywords, texts);

    summary.mrr += mrrScore;
    summary.ndcg += ndcgScore;
    summary.recall += recallScore;
    summary.keywordCoverage += keywordCoverageScore;
    summary.numQueries++;
  }

  // Averaging over zero queries would give NaN, so fail loudly instead.
  if (summary.numQueries === 0) {
    throw new Error("no answerable queries to evaluate");
  }

  return {
    mrr: summary.mrr / summary.numQueries,
    ndcg: summary.ndcg / summary.numQueries,
    recall: summary.recall / summary.numQueries,
    keywordCoverage: summary.keywordCoverage / summary.numQueries,
    numQueries: summary.numQueries,
  };
}
