// Writes the chat model's answer to each reference question, for the judge to
// grade. Run from frontend/ with
//   npx tsx evals/answers.eval.ts
// (needs Ollama running with nomic-embed-text and ANSWER_MODEL).
import { mkdirSync, writeFileSync } from "node:fs";

import notesJson from "./fixtures/notes.json";
import referencesJson from "./fixtures/references.json";
import type {
  GeneratedAnswer,
  Note,
  ReferenceAnswer,
} from "../src/lib/ai/eval/types";
import { collectAnswer } from "../src/lib/ai/stream";
import { createOllamaProvider } from "../src/lib/ai/provider/ollama";
import { makeVectorRetriever } from "../src/lib/ai/rag/vectorRetriever";
import { EMBED_MODEL } from "../src/lib/ai/rag/constants";
import { OLLAMA_URL, ANSWER_MODEL } from "./config";

const notes = notesJson as Note[];
const references = referencesJson as ReferenceAnswer[];

const provider = createOllamaProvider(OLLAMA_URL);
const retrieve = await makeVectorRetriever(notes, provider, EMBED_MODEL);

const K = 3;
// Room for three notes, one of which is a long project log.
const NUM_CTX = 16_384;
const OUTPUT = "evals/results/answers.json";

const notesById = new Map(notes.map((note) => [note.id, note]));
const generated: GeneratedAnswer[] = [];
mkdirSync("evals/results", { recursive: true });

for (const { id, query } of references) {
  const retrievedIds = await retrieve(query, K);
  const context = retrievedIds
    .map((noteId) => {
      const note = notesById.get(noteId)!;
      return `## ${note.title}\n${note.markdown}`;
    })
    .join("\n\n");

  const { content } = await collectAnswer(provider, {
    model: ANSWER_MODEL,
    numCtx: NUM_CTX,
    think: false,
    messages: [
      {
        role: "system",
        content:
          "Answer the question using only the notes provided. Be brief. If the notes don't contain the answer, say so.",
      },
      { role: "user", content: `Notes:\n${context}\n\nQuestion: ${query}` },
    ],
  });

  generated.push({ id, model: ANSWER_MODEL, retrievedIds, answer: content });
  // Saved after every answer, so a failure partway keeps the finished ones.
  writeFileSync(OUTPUT, JSON.stringify(generated, null, 2) + "\n");
  console.log(`${generated.length}/${references.length} ${id}: ${content}`);
}
