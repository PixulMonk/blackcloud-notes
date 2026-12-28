// Grades the saved answers against the reference answers. Run from frontend/
// after evals/answers.eval.ts:
//   npx tsx evals/judge.eval.ts                              (local judge)
//   npx tsx --env-file=.env.eval evals/judge.eval.ts cloud   (OpenRouter)
//   npx tsx --env-file=.env.eval evals/judge.eval.ts gemini  (Gemini)
// A rerun only grades what is missing or has changed. Delete the report to
// grade everything again.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import type { GeneratedAnswer, ReferenceAnswer } from "@/lib/ai/eval/types";
import {
  CLOUD_JUDGE_MODEL,
  GEMINI_JUDGE_MODEL,
  LOCAL_JUDGE_MODEL,
} from "./config";
import { evaluateAnswer, RUBRIC, type Judge } from "./evalAnswers";
import answersJSON from "./results/answers.json";
import referencesJson from "./fixtures/references.json";

const answers = answersJSON as GeneratedAnswer[];
const references = referencesJson as ReferenceAnswer[];

const judges: Record<string, Judge> = {
  local: { provider: "ollama", model: LOCAL_JUDGE_MODEL },
  cloud: { provider: "openrouter", model: CLOUD_JUDGE_MODEL },
  gemini: { provider: "gemini", model: GEMINI_JUDGE_MODEL },
};
const choice = process.argv[2] ?? "local";
const judge = judges[choice];
if (!judge)
  throw new Error(`Unknown judge "${choice}". Use local, cloud or gemini.`);
const referenceById = new Map(references.map((r) => [r.id, r]));

// One file per judge, so their scores can be compared.
const output = `evals/results/scores-${judge.model.replace(/[^\w.-]+/g, "-")}.json`;
// Everything a person needs to check a verdict: what was asked, what was
// expected, what the model said and what it was given.
type Result = Awaited<ReturnType<typeof evaluateAnswer>> & {
  id: string;
  query: string;
  reference: string;
  answer: string;
  retrievedIds: string[];
};
const date = new Date().toISOString();

// Verdicts already in the report, so a rerun doesn't spend requests on them.
const saved = new Map<string, Result>();
if (existsSync(output)) {
  const previous = JSON.parse(readFileSync(output, "utf8"));
  if (previous.rubric === RUBRIC) {
    for (const result of previous.results as Result[]) {
      saved.set(result.id, result);
    }
  }
}

// Keep a verdict only if what it graded is still the same.
const done = new Map<string, Result>();
for (const { id, answer } of answers) {
  const old = saved.get(id);
  const reference = referenceById.get(id);
  if (
    old &&
    old.answer === answer &&
    old.query === reference?.query &&
    old.reference === reference.reference
  ) {
    done.set(id, old);
  }
}

// In the same order as the answers, whichever run graded them.
const results = () => answers.flatMap(({ id }) => done.get(id) ?? []);

const mean = (key: "accuracy" | "completeness" | "relevance") =>
  Number(
    (results().reduce((sum, r) => sum + r[key], 0) / done.size).toFixed(2),
  );
const summarize = () => ({
  accuracy: mean("accuracy"),
  completeness: mean("completeness"),
  relevance: mean("relevance"),
  graded: done.size,
});

if (done.size) console.log(`Keeping ${done.size} verdicts already graded.`);

for (const { id, model, answer, retrievedIds } of answers) {
  if (done.has(id)) continue;
  const reference = referenceById.get(id);
  if (!reference) throw new Error(`No reference for ${id}`);

  const scores = await evaluateAnswer(
    reference.query,
    reference.reference,
    answer,
    judge,
  );
  done.set(id, {
    id,
    query: reference.query,
    reference: reference.reference,
    answer,
    retrievedIds,
    ...scores,
  });
  // Saved after every verdict, so a failure partway keeps the finished ones.
  const report = {
    date,
    answerModel: model,
    judgeModel: judge.model,
    rubric: RUBRIC,
    summary: summarize(),
    results: results(),
  };
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
  console.log(`${done.size}/${answers.length} ${id}`);
}

console.table({ [judge.model]: summarize() });
console.log(`Saved to ${output}`);
