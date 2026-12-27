import type { LlmProvider } from "@/lib/ai/provider/types";
import {
  clearNoteIndex,
  getNoteRetriever,
  treeFingerprint,
} from "@/lib/ai/rag/noteIndex";
import { useAiSettingsStore } from "@/store/useAiSettingsStore";
import { getVaultActions } from "@/store/useVaultStore";
import { vi } from "vitest";
import { makeFakeHost, doc, type SeedNote } from "../fakeHost";

const MODEL = "nomic-embed-text";

const seed = (over: Partial<SeedNote> = {}): SeedNote[] => [
  { id: "n1", fileId: "f1", title: "Groceries", body: doc("milk"), ...over },
  { id: "n2", fileId: "f2", title: "Ideas", body: doc("big idea") },
];

const hosts: Array<{ destroy: () => void }> = [];
async function hostWith(notes: SeedNote[]) {
  const h = await makeFakeHost({ notes });
  hosts.push(h);
  return h.host;
}

afterEach(() => {
  hosts.splice(0).forEach((h) => h.destroy());
});

describe("treeFingerprint", () => {
  it("should return the same string for the same vault", async () => {
    const host = await hostWith(seed());

    expect(treeFingerprint(host, MODEL)).toBe(treeFingerprint(host, MODEL));
  });

  it("should not depend on the order of the notes", async () => {
    const a = await hostWith(seed());
    const b = await hostWith([...seed()].reverse());

    expect(treeFingerprint(a, MODEL)).toBe(treeFingerprint(b, MODEL));
  });

  it("should change when a note is renamed", async () => {
    const before = await hostWith(seed());
    const after = await hostWith(seed({ title: "Shopping" }));

    expect(treeFingerprint(after, MODEL)).not.toBe(
      treeFingerprint(before, MODEL),
    );
  });

  it("should change when a note is archived", async () => {
    const before = await hostWith(seed());
    const after = await hostWith(seed({ archived: true }));

    expect(treeFingerprint(after, MODEL)).not.toBe(
      treeFingerprint(before, MODEL),
    );
  });

  it("should change when a note is added", async () => {
    const host = await hostWith(seed());
    const before = treeFingerprint(host, MODEL);

    await host.createFile("New note", null);

    expect(treeFingerprint(host, MODEL)).not.toBe(before);
  });

  it("should change when a note is edited (updatedAt moves)", async () => {
    const host = await hostWith(seed());
    const before = treeFingerprint(host, MODEL);

    host.tree()[0].updatedAt = "2026-12-27T10:00:00Z";

    expect(treeFingerprint(host, MODEL)).not.toBe(before);
  });

  it("should change when the model changes", async () => {
    const host = await hostWith(seed());

    expect(treeFingerprint(host, "other-model")).not.toBe(
      treeFingerprint(host, MODEL),
    );
  });
});

describe("getNoteRetriever", () => {
  // Counts how many times the (slow) embedding step runs.
  const makeProvider = (failFirst = false) => {
    let calls = 0;
    const embed = vi.fn(async (_model: string, texts: string[]) => {
      calls++;
      if (failFirst && calls === 1) throw new Error("ollama down");
      return texts.map(() => [1, 0]);
    });
    return { provider: { embed } as unknown as LlmProvider, embed };
  };

  afterEach(() => clearNoteIndex());

  it("should reuse the index when nothing changed", async () => {
    const host = await hostWith(seed());
    const { provider, embed } = makeProvider();

    const first = await getNoteRetriever(host, provider, MODEL);
    const second = await getNoteRetriever(host, provider, MODEL);

    expect(second).toBe(first);
    expect(embed).toHaveBeenCalledTimes(1);
  });

  it("should share one build between searches that start together", async () => {
    const host = await hostWith(seed());
    const { provider, embed } = makeProvider();

    await Promise.all([
      getNoteRetriever(host, provider, MODEL),
      getNoteRetriever(host, provider, MODEL),
    ]);

    expect(embed).toHaveBeenCalledTimes(1);
  });

  it("should rebuild when a note is added", async () => {
    const host = await hostWith(seed());
    const { provider, embed } = makeProvider();

    await getNoteRetriever(host, provider, MODEL);
    await host.createFile("New note", null);
    await getNoteRetriever(host, provider, MODEL);

    expect(embed).toHaveBeenCalledTimes(2);
  });

  it("should rebuild when the model changes", async () => {
    const host = await hostWith(seed());
    const { provider, embed } = makeProvider();

    await getNoteRetriever(host, provider, MODEL);
    await getNoteRetriever(host, provider, "other-model");

    expect(embed).toHaveBeenCalledTimes(2);
  });

  it("should rebuild after clearNoteIndex", async () => {
    const host = await hostWith(seed());
    const { provider, embed } = makeProvider();

    await getNoteRetriever(host, provider, MODEL);
    clearNoteIndex();
    await getNoteRetriever(host, provider, MODEL);

    expect(embed).toHaveBeenCalledTimes(2);
  });

  it("should not keep a failed build, so the next search retries", async () => {
    const host = await hostWith(seed());
    const { provider, embed } = makeProvider(true);

    await expect(getNoteRetriever(host, provider, MODEL)).rejects.toThrow();
    await getNoteRetriever(host, provider, MODEL);

    expect(embed).toHaveBeenCalledTimes(2);
  });

  it("should drop the index when the vault locks", async () => {
    const host = await hostWith(seed());
    const { provider, embed } = makeProvider();

    getVaultActions().setKeys(new Uint8Array(32), new Uint8Array(32));
    await getNoteRetriever(host, provider, MODEL);
    getVaultActions().clearKeys();
    await getNoteRetriever(host, provider, MODEL);

    expect(embed).toHaveBeenCalledTimes(2);
  });

  it("should drop the index when AI is turned off", async () => {
    const host = await hostWith(seed());
    const { provider, embed } = makeProvider();
    const settings = useAiSettingsStore.getState().actions;

    settings.update({ enabled: true });
    await getNoteRetriever(host, provider, MODEL);
    settings.update({ enabled: false });
    await getNoteRetriever(host, provider, MODEL);

    expect(embed).toHaveBeenCalledTimes(2);
  });
});
