export type QueryType =
  | "paraphrase"
  | "exact"
  | "multi"
  | "vague"
  | "unanswerable";

export interface Note {
  id: string; // "n01"
  title: string;
  path: string; // folder, e.g. "Work"
  updatedAt: string; // "2026-03-12"
  markdown: string;
}

export interface Query {
  id: string; // "q01"
  type: QueryType;
  query: string;
  relevant: Record<string, number>; // note id -> grade 0-3
  keywords: string[];
  answerable: boolean;
}

export type Retriever = (query: string, k: number) => Promise<string[]>;

export type EvalResult = {
  mrr: number;
  ndcg: number;
  recall: number;
  keywordCoverage: number;
  numQueries: number;
};
