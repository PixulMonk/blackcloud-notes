import { evalRetrieval } from "@/lib/ai/eval/evalRetrieval";
import type { Note, Query } from "@/lib/ai/eval/types";
import type { Retriever } from "@/lib/ai/rag/types";

const notes: Note[] = [
  { id: "n1", title: "One", path: "", updatedAt: "2026-01-01", markdown: "alpha text" },
  { id: "n2", title: "Two", path: "", updatedAt: "2026-01-01", markdown: "beta text" },
  { id: "n3", title: "Three", path: "", updatedAt: "2026-01-01", markdown: "gamma text" },
];

const queries: Query[] = [
  { id: "q1", type: "paraphrase", query: "first", relevant: { n1: 3 }, keywords: ["alpha"], answerable: true },
  { id: "q2", type: "exact", query: "second", relevant: { n2: 3 }, keywords: ["beta"], answerable: true },
  { id: "q3", type: "unanswerable", query: "nothing", relevant: {}, keywords: [], answerable: false },
];

describe("evalRetrieval", () => {
  test("a perfect retriever scores 1 on every metric", async () => {
    const perfect: Retriever = async (query) => (query === "first" ? ["n1"] : ["n2"]);
    const result = await evalRetrieval(perfect, notes, queries, 3);
    expect(result).toEqual({
      mrr: 1,
      ndcg: 1,
      recall: 1,
      keywordCoverage: 1,
      numQueries: 2,
    });
  });

  test("returns averages, and skips unanswerable queries", async () => {
    // Right for q1 (rank 1), wrong for q2 (n3 only).
    const half: Retriever = async (query) => (query === "first" ? ["n1"] : ["n3"]);
    const result = await evalRetrieval(half, notes, queries, 3);
    expect(result.numQueries).toBe(2);
    expect(result.mrr).toBe(0.5);
    expect(result.recall).toBe(0.5);
    expect(result.keywordCoverage).toBe(0.5);
  });

  test("throws when there are no answerable queries", async () => {
    const none = queries.filter((q) => !q.answerable);
    await expect(evalRetrieval(async () => [], notes, none, 3)).rejects.toThrow(
      "no answerable queries",
    );
  });
});
