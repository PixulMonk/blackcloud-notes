// A search over the user's notes: a question in, note ids out, best first.
export type Retriever = (query: string, k: number) => Promise<string[]>;

// The same search, but each note comes with its similarity score (higher is
// more similar). Needed to decide which results are worth showing.
export interface ScoredNote {
  id: string;
  score: number;
  // The text of the note's best-matching chunk, for showing why it matched.
  chunk?: string;
}
export type ScoredRetriever = (
  query: string,
  k: number,
) => Promise<ScoredNote[]>;

// The part of a note that retrieval needs. The eval's `Note` fits this.
export interface IndexableNote {
  id: string;
  title: string;
  markdown: string;
  // The folders the note is in, e.g. "Personal / Lisbon trip". Embedded with
  // the title, so a note is found by what its folder says it belongs to.
  path?: string;
}

export interface ChunkOptions {
  targetTokens: number; // aim for chunks about this big
  maxTokens: number; // never exceed this (hard cut if needed)
}
