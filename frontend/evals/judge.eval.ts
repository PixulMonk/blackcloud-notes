// Grades the saved answers against the reference answers. Run from frontend/
// after evals/answers.eval.ts:
//   npx tsx evals/judge.eval.ts                              (local judge)
//   npx tsx --env-file=.env.eval evals/judge.eval.ts cloud   (OpenRouter)
import { writeFileSync } from "node:fs";

import type { GeneratedAnswer, ReferenceAnswer } from "@/lib/ai/eval/types";
import { CLOUD_JUDGE_MODEL, LOCAL_JUDGE_MODEL } from "./config";
import { evaluateAnswer, type Judge } from "./evalAnswers";
import answersJSON from "./results/answers.json";
import referencesJson from "./fixtures/references.json";

const answers = answersJSON as GeneratedAnswer[];
const references = referencesJson as ReferenceAnswer[];

const judges: Record<string, Judge> = {
  local: { provider: "ollama", model: LOCAL_JUDGE_MODEL },
  cloud: { provider: "openrouter", model: CLOUD_JUDGE_MODEL },
};
const choice = process.argv[2] ?? "local";
const judge = judges[choice];
if (!judge) throw new Error(`Unknown judge "${choice}". Use local or cloud.`);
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
const results: Result[] = [];
const date = new Date().toISOString();

const mean = (key: "accuracy" | "completeness" | "relevance") =>
  Number(
    (results.reduce((sum, r) => sum + r[key], 0) / results.length).toFixed(2),
  );
const summarize = () => ({
  accuracy: mean("accuracy"),
  completeness: mean("completeness"),
  relevance: mean("relevance"),
  graded: results.length,
});

for (const { id, model, answer, retrievedIds } of answers) {
  const reference = referenceById.get(id);
  if (!reference) throw new Error(`No reference for ${id}`);

  const scores = await evaluateAnswer(
    reference.query,
    reference.reference,
    answer,
    judge,
  );
  results.push({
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
    summary: summarize(),
    results,
  };
  writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
  console.log(`${results.length}/${answers.length} ${id}`);
}

console.table({ [judge.model]: summarize() });
console.log(`Saved to ${output}`);
