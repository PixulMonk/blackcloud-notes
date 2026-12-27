import { pipeline } from "@huggingface/transformers";

import type { LlmProvider } from "../src/lib/ai/provider/types";

export interface LocalEmbedderConfig {
  // Hugging Face model id, e.g. "Snowflake/snowflake-arctic-embed-xs".
  id: string;
  // How the token vectors are combined into one: models are trained for one.
  pooling: "mean" | "cls";
  // Weight precision. "q8" is the small one a browser would download.
  dtype?: "fp32" | "q8";
}

const BATCH = 16;

// Runs an embedding model in this Node process and presents it as the one
// method of LlmProvider the retrievers use, so the same eval code can score it.
export async function makeLocalEmbedder(config: LocalEmbedderConfig) {
  const extractor = await pipeline("feature-extraction", config.id, {
    dtype: config.dtype ?? "q8",
  });

  const embed = async (_model: string, texts: string[]) => {
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += BATCH) {
      const output = await extractor(texts.slice(i, i + BATCH), {
        pooling: config.pooling,
        normalize: true,
      });
      vectors.push(...(output.tolist() as number[][]));
    }
    return vectors;
  };

  return { embed } as unknown as LlmProvider;
}
