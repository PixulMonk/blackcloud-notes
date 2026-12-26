import notesJson from "./fixtures/notes.json";
import queriesJson from "./fixtures/queries.json";

import type { Note, Query } from "../src/lib/ai/eval/types";
import type { Retriever } from "../src/lib/ai/rag/types";
import { evalRetrieval } from "../src/lib/ai/eval/evalRetrieval";
import { makeFixtureHost } from "./fixtureHost";
import { searchNotes } from "../src/lib/ai/tools/noteAccess";
import { makeVectorRetriever } from "../src/lib/ai/rag/vectorRetriever";
import { createOllamaProvider } from "../src/lib/ai/provider/ollama";

const notes = notesJson as Note[];
const queries = queriesJson as unknown as Query[];
const fixtureHost = makeFixtureHost(notes);

// A conventional English stopword list. It is NOT tuned to the fixture
// queries: tuning it until the baseline looks good would make the baseline
// unfairly strong and the comparison with vector search meaningless.
const STOPWORDS = [
  "a",
  "an",
  "the",
  "and",
  "or",
  "but",
  "if",
  "then",
  "than",
  "so",
  "of",
  "to",
  "in",
  "on",
  "at",
  "for",
  "with",
  "about",
  "from",
  "by",
  "as",
  "into",
  "out",
  "up",
  "down",
  "over",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "am",
  "do",
  "does",
  "did",
  "doing",
  "have",
  "has",
  "had",
  "will",
  "would",
  "can",
  "could",
  "should",
  "shall",
  "may",
  "might",
  "i",
  "me",
  "my",
  "we",
  "our",
  "you",
  "your",
  "he",
  "she",
  "it",
  "its",
  "they",
  "them",
  "their",
  "this",
  "that",
  "these",
  "those",
  "what",
  "what's",
  "which",
  "who",
  "whom",
  "when",
  "where",
  "why",
  "how",
  "there",
  "here",
  "some",
  "any",
  "each",
  "much",
  "many",
  "not",
  "no",
  "just",
  "also",
  "very",
  "still",
];

// Punctuation that wraps a word ("pricing?", "(note)"), as opposed to
// punctuation inside one ("192.168.1.1", "$6", "what's"), which must survive.
const EDGE_PUNCTUATION =
  /^[("'`[{<\u201C\u2018]+|[)"'`\]}>.,;:!?\u201D\u2019]+$/gu;

// Lowercase-insensitive stopword removal plus edge-punctuation trimming,
// done token by token so nothing inside a token is damaged.
function cleanText(text: string, wordsToRemove: string[] = []): string {
  const remove = new Set(wordsToRemove.map((w) => w.toLowerCase()));
  return text
    .split(/\s+/)
    .map((token) => token.replace(EDGE_PUNCTUATION, ""))
    .filter((token) => token !== "" && !remove.has(token.toLowerCase()))
    .join(" ");
}

function makeKeywordRetriever(prepare: (query: string) => string): Retriever {
  return async (query, k) => {
    const result = await searchNotes(fixtureHost, prepare(query));
    return result.hits.slice(0, k).map((hit) => hit.id);
  };
}

const fakeRetriever: Retriever = async () => ["n01", "n02", "n03"];

const K = 3;
const fake = await evalRetrieval(fakeRetriever, notes, queries, K);
const keywordRawRetriever = makeKeywordRetriever((q) => q);
const keywordCleanRetriever = makeKeywordRetriever((q) =>
  cleanText(q, STOPWORDS),
);
const keywordRaw = await evalRetrieval(keywordRawRetriever, notes, queries, K);
const keywordClean = await evalRetrieval(
  keywordCleanRetriever,
  notes,
  queries,
  K,
);

const provider = createOllamaProvider("http://localhost:11434");
const vector = await evalRetrieval(
  await makeVectorRetriever(notes, provider, "nomic-embed-text"),
  notes,
  queries,
  K,
);
console.table({ keywordRaw, keywordClean, vector });
