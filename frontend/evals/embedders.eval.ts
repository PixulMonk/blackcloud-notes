// Scores small embedding models that could run in the browser, next to
// nomic-embed-text through Ollama, on the notes and help fixtures. Run with
//   npx tsx evals/embedders.eval.ts [name ...]
// The first run downloads each model from Hugging Face. Candidates by name:
// nomic (Ollama), arctic-xs.
import notesJson from "./fixtures/notes.json";
import queriesJson from "./fixtures/queries.json";
import helpQueriesJson from "./fixtures/help-queries.json";

import type { Note, Query } from "../src/lib/ai/eval/types";
import { evalRetrieval } from "../src/lib/ai/eval/evalRetrieval";
import { EMBED_MODEL } from "../src/lib/ai/rag/constants";
import { helpDocuments } from "../src/lib/ai/rag/helpDocs";
import {
  makeVectorRetriever,
  NOMIC_PREFIXES,
  type EmbedPrefixes,
} from "../src/lib/ai/rag/vectorRetriever";
import { createOllamaProvider } from "../src/lib/ai/provider/ollama";
import type { LlmProvider } from "../src/lib/ai/provider/types";
import { makeLocalEmbedder } from "./transformersProvider";

const notes = notesJson as Note[];
const noteQueries = queriesJson as unknown as Query[];
const help = helpDocuments();
const helpQueries = helpQueriesJson as unknown as Query[];
const K = 3;

interface Candidate {
  model: string;
  prefixes: EmbedPrefixes;
  make: () => Promise<LlmProvider>;
}

const CANDIDATES: Record<string, Candidate> = {
  nomic: {
    model: EMBED_MODEL,
    prefixes: NOMIC_PREFIXES,
    make: async () => createOllamaProvider("http://localhost:11434"),
  },
  "arctic-xs": {
    model: "Snowflake/snowflake-arctic-embed-xs",
    // Only the question gets a prefix, the documents none.
    prefixes: {
      document: "",
      query: "Represent this sentence for searching relevant passages: ",
    },
    make: () =>
      makeLocalEmbedder({
        id: "Snowflake/snowflake-arctic-embed-xs",
        pooling: "cls",
      }),
  },
};

const wanted = process.argv.slice(2);
const names = wanted.length ? wanted : Object.keys(CANDIDATES);

const rows: Record<string, Record<string, number | string>> = {};
for (const name of names) {
  const candidate = CANDIDATES[name];
  if (!candidate) {
    console.error(`Unknown candidate "${name}"`);
    continue;
  }
  const loadStart = performance.now();
  const provider = await candidate.make();
  const loadMs = performance.now() - loadStart;

  const indexStart = performance.now();
  const noteRetriever = await makeVectorRetriever(
    notes,
    provider,
    candidate.model,
    candidate.prefixes,
  );
  const indexMs = performance.now() - indexStart;
  const noteScores = await evalRetrieval(noteRetriever, notes, noteQueries, K);

  const helpScores = await evalRetrieval(
    await makeVectorRetriever(
      help,
      provider,
      candidate.model,
      candidate.prefixes,
    ),
    help,
    helpQueries,
    K,
  );

  rows[name] = {
    notesMrr: noteScores.mrr,
    notesRecall: noteScores.recall,
    helpMrr: helpScores.mrr,
    helpRecall: helpScores.recall,
    loadSec: Math.round(loadMs / 100) / 10,
    indexSec: Math.round(indexMs / 100) / 10,
  };
}
console.table(rows);
