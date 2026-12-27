import { afterEach, describe, expect, it, vi } from "vitest";

import { clearCapabilityCache, listChatModels } from "@/lib/ai/capabilities";
import type { LlmProvider, ModelInfo } from "@/lib/ai/provider/types";

const providerWith = (
  infos: Record<string, ModelInfo | "fail">,
): LlmProvider => {
  const showModel = vi.fn(async (name: string) => {
    const info = infos[name];
    if (info === "fail") throw new Error("boom");
    return info;
  });
  return {
    listModels: async () => Object.keys(infos).map((name) => ({ name })),
    showModel,
  } as unknown as LlmProvider;
};

afterEach(() => clearCapabilityCache());

describe("listChatModels", () => {
  it("should leave out models that can only embed", async () => {
    const provider = providerWith({
      "llama3.2": { capabilities: ["completion", "tools"] },
      "nomic-embed-text": { capabilities: ["embedding"] },
    });

    const models = await listChatModels(provider, "http://x");

    expect(models.map((m) => m.name)).toEqual(["llama3.2"]);
  });

  it("should keep models whose capabilities are unknown", async () => {
    const provider = providerWith({
      old: { capabilities: [] },
      broken: "fail",
    });

    const models = await listChatModels(provider, "http://x");

    expect(models.map((m) => m.name)).toEqual(["old", "broken"]);
  });
});
