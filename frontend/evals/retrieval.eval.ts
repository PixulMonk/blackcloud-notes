import notesJson from "./fixtures/notes.json";
import queriesJson from "./fixtures/queries.json";

import type { Note, Query, Retriever } from "../src/lib/ai/eval/types";

import { evalRetrieval } from "../src/lib/ai/eval/evalRetrieval";

const notes = notesJson as Note[];
const queries = queriesJson as unknown as Query[];

// TODO: Replace this with a real retriever implementation.
const fakeRetriever: Retriever = async () => ["n01", "n02", "n03"];

const K = 3;
const result = await evalRetrieval(fakeRetriever, notes, queries, K);

console.log(`Retrieval eval (k=${K}, ${result.numQueries} answerable queries)`);
console.table({ fake: result });
