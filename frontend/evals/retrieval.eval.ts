import notesJson from "./fixtures/notes.json";
import queriesJson from "./fixtures/queries.json";

import type { Note, Query, Retriever } from "../src/lib/ai/eval/types";
import { evalRetrieval } from "../src/lib/ai/eval/evalRetrieval";
import { makeFixtureHost } from "./fixtureHost";
import { searchNotes } from "../src/lib/ai/tools/noteAccess";

const notes = notesJson as Note[];
const queries = queriesJson as unknown as Query[];
const fixtureHost = makeFixtureHost(notes);

const fakeRetriever: Retriever = async () => ["n01", "n02", "n03"];
const keywordRetriever: Retriever = async (query, k) => {
  const result = await searchNotes(fixtureHost, query);
  return result.hits.slice(0, k).map((hit) => hit.id);
};

const K = 3;
const fake = await evalRetrieval(fakeRetriever, notes, queries, K);
const keyword = await evalRetrieval(keywordRetriever, notes, queries, K);
console.table({ fake, keyword });
