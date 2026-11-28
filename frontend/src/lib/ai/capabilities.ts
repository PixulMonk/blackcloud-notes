import type { LlmProvider, ModelInfo } from "@/lib/ai/provider/types";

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
