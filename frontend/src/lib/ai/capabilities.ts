import type {
  LlmProvider,
  ModelInfo,
  ModelSummary,
} from "@/lib/ai/provider/types";

const cache = new Map<string, Promise<ModelInfo>>();

// What a model can do (thinking, tools). Cached so opening the chat doesn't
// ask every time; failures are not cached.
export function getModelInfo(
  provider: LlmProvider,
  endpoint: string,
  model: string,
): Promise<ModelInfo> {
  const key = `${endpoint}|${model}`;
  let info = cache.get(key);
  if (!info) {
    info = provider.showModel(model);
    cache.set(key, info);
    info.catch(() => cache.delete(key));
  }
  return info;
}

export const supportsTools = (info: ModelInfo): boolean =>
  info.capabilities.includes("tools");

export const clearCapabilityCache = () => cache.clear();

// Embedding models can't chat. Ollama lists them next to the chat models, so
// they are left out of the model picker. A model whose capabilities are unknown
// (an older Ollama, or the lookup failed) stays in the list.
export const isChatModel = (info: ModelInfo): boolean =>
  info.capabilities.length === 0 || info.capabilities.includes("completion");

export async function listChatModels(
  provider: LlmProvider,
  endpoint: string,
  signal?: AbortSignal,
): Promise<ModelSummary[]> {
  const models = await provider.listModels(signal);
  const infos = await Promise.allSettled(
    models.map((m) => getModelInfo(provider, endpoint, m.name)),
  );
  return models.filter((_, i) => {
    const info = infos[i];
    return info.status !== "fulfilled" || isChatModel(info.value);
  });
}
