// Scores search over the Help & Support questions. Run with
//   npx tsx evals/help.eval.ts
// (needs Ollama running with nomic-embed-text).
import helpQueriesJson from "./fixtures/help-queries.json";

import type { Query } from "../src/lib/ai/eval/types";
import { evalRetrieval } from "../src/lib/ai/eval/evalRetrieval";
import { EMBED_MODEL } from "../src/lib/ai/rag/constants";
import { helpDocuments } from "../src/lib/ai/rag/helpDocs";
import { makeVectorRetriever } from "../src/lib/ai/rag/vectorRetriever";
import { createOllamaProvider } from "../src/lib/ai/provider/ollama";

const queries = helpQueriesJson as unknown as Query[];
const docs = helpDocuments();
const K = 3;

const provider = createOllamaProvider("http://localhost:11434");
const vector = await evalRetrieval(
  await makeVectorRetriever(docs, provider, EMBED_MODEL),
  docs,
  queries,
  K,
);
console.table({ vector });
