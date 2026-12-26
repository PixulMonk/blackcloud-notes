// A search over the user's notes: a question in, note ids out, best first.
export type Retriever = (query: string, k: number) => Promise<string[]>;

// The part of a note that retrieval needs. The eval's `Note` fits this.
export interface IndexableNote {
  id: string;
  title: string;
  markdown: string;
}
