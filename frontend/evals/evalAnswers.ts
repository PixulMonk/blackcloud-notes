import { createHash } from "node:crypto";

import { z } from "zod";
import { OLLAMA_URL } from "./config";

const AnswerEval = z
  .object({
    feedback: z
      .string()
      .describe(
        "Concise feedback on the answer quality, comparing it to the reference answer",
      ),
    accuracy: z
      .number()
      .int()
      .min(1)
      .max(5)
      .describe(
        "How factually correct is the answer compared to the reference answer? 1 (wrong. any wrong answer must score 1) to 5 (ideal - perfectly accurate). An acceptable answer would score 3.",
      ),
    completeness: z
      .number()
      .int()
      .min(1)
      .max(5)
      .describe(
        "How complete is the answer in addressing all aspects of the question? 1 (very poor - missing key information) to 5 (ideal - all the information from the reference answer is provided completely). Only answer 5 if ALL information from the reference answer is included.",
      ),
    relevance: z
      .number()
      .int()
      .min(1)
      .max(5)
      .describe(
        "How relevant is the answer to the specific question asked? 1 (very poor - off-topic) to 5 (ideal - directly addresses question and gives no additional information). Only answer 5 if the answer is completely relevant to the question and gives no additional information.",
      ),
  })
  .describe("LLM-as-a-judge evaluation of answer quality.");
type AnswerEval = z.infer<typeof AnswerEval>;

export type Judge = {
  provider: "ollama" | "openrouter" | "gemini";
  model: string;
};

type JudgeMessage = { role: string; content: string };

async function readJson(response: Response) {
  if (!response.ok) {
    throw new Error(
      `Judge failed: ${response.status} ${await response.text()}`,
    );
  }
  return response.json();
}

// Free models are often busy for a while, so a rate limit (429) or "high
// demand" (503) is retried, after the wait the server asks for if it gives one.
// Each try may count against the daily limit.
const MAX_TRIES = 5;
const BUSY = [429, 503];
// A busy server can also just never answer.
const TIMEOUT_MS = 90_000;

async function fetchWithRetry(url: string, init: RequestInit) {
  for (let attempt = 1; ; attempt++) {
    let seconds = 10 * attempt;
    try {
      const signal = AbortSignal.timeout(TIMEOUT_MS);
      const response = await fetch(url, { ...init, signal });
      if (!BUSY.includes(response.status) || attempt === MAX_TRIES) {
        return response;
      }
      seconds = Number(response.headers.get("retry-after")) || seconds;
    } catch (error) {
      // No reply: timed out, or the connection failed.
      if (attempt === MAX_TRIES) throw error;
    }
    console.warn(`Judge is busy, retrying in ${seconds}s...`);
    await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  }
}

async function askOllama(messages: JudgeMessage[], model: string) {
  const response = await fetch(`${OLLAMA_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages,
      stream: false,
      format: z.toJSONSchema(AnswerEval),
      options: { temperature: 0 },
    }),
  });
  const result = await readJson(response);
  return result.message.content as string;
}

// OpenRouter and Gemini take the same request shape.
async function askCloud(
  url: string,
  apiKey: string | undefined,
  messages: JudgeMessage[],
  model: string,
  extra: Record<string, unknown> = {},
) {
  const response = await fetchWithRetry(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0,
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "answer_eval",
          strict: true,
          schema: z.toJSONSchema(AnswerEval),
        },
      },
      ...extra,
    }),
  });
  const result = await readJson(response);
  return result.choices[0].message.content as string;
}

const askOpenRouter = (messages: JudgeMessage[], model: string) =>
  askCloud(
    "https://openrouter.ai/api/v1/chat/completions",
    process.env.OPENROUTER_API_KEY,
    messages,
    model,
    // Only use providers that support everything requested.
    { provider: { require_parameters: true } },
  );

const askGemini = (messages: JudgeMessage[], model: string) =>
  askCloud(
    "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    process.env.GEMINI_API_KEY,
    messages,
    model,
  );

const askers = {
  ollama: askOllama,
  openrouter: askOpenRouter,
  gemini: askGemini,
};

function buildMessages(
  query: string,
  referenceAnswer: string,
  generatedAnswer: string,
): JudgeMessage[] {
  return [
    {
      role: "system",
      content:
        "You are an expert evaluator assessing the quality of answers. Evaluate the generated answer by comparing it to the reference answer. Only give 5/5 scores for perfect answers.",
    },
    {
      role: "user",
      content: `
    Question: ${query}
    
    Generated answer: ${generatedAnswer}

    Reference answer: ${referenceAnswer}

    Please evaluate the generated answer on three dimensions:
    1. Accuracy: How factually correct is it compared to the reference answer? Only give 5/5 scores for perfect answers.
    2. Completeness: How thoroughly does it address all aspects of the question, covering all the information from the reference answer?
    3. Relevance: How well does it directly answer the specific question asked, giving no additional information?

    Provide detailed feedback and scores from 1 (very poor) to 5 (ideal) for each dimension. If the answer is wrong, then the accuracy score must be 1.
    `,
    },
  ];
}

// Changes whenever the prompt or schema does, so old verdicts aren't reused.
export const RUBRIC = createHash("sha256")
  .update(
    JSON.stringify([buildMessages("", "", ""), z.toJSONSchema(AnswerEval)]),
  )
  .digest("hex")
  .slice(0, 12);

export async function evaluateAnswer(
  query: string,
  referenceAnswer: string,
  generatedAnswer: string,
  judge: Judge,
) {
  const judgeMessages = buildMessages(query, referenceAnswer, generatedAnswer);

  const text = await askers[judge.provider](judgeMessages, judge.model);
  return AnswerEval.parse(JSON.parse(text));
}
