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

export type Judge = { provider: "ollama" | "openrouter"; model: string };

type JudgeMessage = { role: string; content: string };

async function readJson(response: Response) {
  if (!response.ok) {
    throw new Error(
      `Judge failed: ${response.status} ${await response.text()}`,
    );
  }
  return response.json();
}

// Free models are often busy for a few seconds, so a 429 is retried after the
// wait the server asks for. Each try counts against the daily limit.
const MAX_TRIES = 4;

async function fetchWithRetry(url: string, init: RequestInit) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, init);
    if (response.status !== 429 || attempt === MAX_TRIES) return response;

    const seconds = Number(response.headers.get("retry-after")) || 5 * attempt;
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

async function askOpenRouter(messages: JudgeMessage[], model: string) {
  const response = await fetchWithRetry(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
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
        // Only use providers that support everything requested above.
        provider: { require_parameters: true },
      }),
    },
  );
  const result = await readJson(response);
  return result.choices[0].message.content as string;
}

export async function evaluateAnswer(
  query: string,
  referenceAnswer: string,
  generatedAnswer: string,
  judge: Judge,
) {
  const judgeMessages = [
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

  const ask = judge.provider === "ollama" ? askOllama : askOpenRouter;
  const text = await ask(judgeMessages, judge.model);
  return AnswerEval.parse(JSON.parse(text));
}
