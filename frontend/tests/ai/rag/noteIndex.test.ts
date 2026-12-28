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

  // The texts sent to be embedded in the nth call (0-based).
  const textsOf = (
    embed: ReturnType<typeof makeProvider>["embed"],
    n: number,
  ) => embed.mock.calls[n][1];

  const writeNote = async (
    host: Awaited<ReturnType<typeof hostWith>>,
    fileId: string,
    text: string,
  ) => {
    await host.saveNote(fileId, await host.encrypt(JSON.stringify(doc(text))));
  };

  it("should embed only the new note when a note is added", async () => {
    const host = await hostWith(seed());
    const { provider, embed } = makeProvider();

    await getNoteRetriever(host, provider, MODEL);
    const added = await host.createFile("New note", null);
    await writeNote(host, added!.fileId, "fresh text");
    await getNoteRetriever(host, provider, MODEL);

    expect(embed).toHaveBeenCalledTimes(2);
    expect(textsOf(embed, 1)).toHaveLength(1);
    expect(textsOf(embed, 1)[0]).toContain("fresh text");
  });

  it("should embed only the note that was edited", async () => {
    const host = await hostWith(seed());
    const { provider, embed } = makeProvider();

    await getNoteRetriever(host, provider, MODEL);
    await writeNote(host, "f1", "oat milk");
    host.tree()[0].updatedAt = "2026-12-27T10:00:00Z";
    await getNoteRetriever(host, provider, MODEL);

    expect(textsOf(embed, 1)).toHaveLength(1);
    expect(textsOf(embed, 1)[0]).toContain("oat milk");
  });

  it("should embed only the note that was renamed", async () => {
    const host = await hostWith(seed());
    const { provider, embed } = makeProvider();

    await getNoteRetriever(host, provider, MODEL);
    host.tree()[1].title = "Plans";
    await getNoteRetriever(host, provider, MODEL);

    expect(textsOf(embed, 1)).toHaveLength(1);
    expect(textsOf(embed, 1)[0]).toContain("Plans");
  });

  it("should drop a note that is gone without embedding anything", async () => {
    const host = await hostWith(seed());
    const { provider, embed } = makeProvider();

    const before = await getNoteRetriever(host, provider, MODEL);
    expect((await before("x", 5)).map((h) => h.id)).toContain("n2");
    host.tree()[1].isArchived = true;
    const after = await getNoteRetriever(host, provider, MODEL);

    expect((await after("x", 5)).map((h) => h.id)).toEqual(["n1"]);
    // Two embeds for the two searches' questions, none for the notes.
    expect(embed).toHaveBeenCalledTimes(3);
  });

  it("should only decrypt the notes that changed", async () => {
    const fake = await makeFakeHost({ notes: seed() });
    hosts.push(fake);
    const { provider } = makeProvider();
    const decrypt = vi.spyOn(fake.host, "decrypt");

    await getNoteRetriever(fake.host, provider, MODEL);
    expect(decrypt).toHaveBeenCalledTimes(2);

    fake.host.tree()[0].updatedAt = "2026-12-27T10:00:00Z";
    decrypt.mockClear();
    await getNoteRetriever(fake.host, provider, MODEL);

    expect(decrypt).toHaveBeenCalledTimes(1);
  });

  it("should embed the folder name, and again when the folder is renamed", async () => {
    const fake = await makeFakeHost({
      folders: [{ id: "d1", title: "Lisbon trip" }],
      notes: [{ ...seed()[0], parentId: "d1" }, seed()[1]],
    });
    hosts.push(fake);
    const { provider, embed } = makeProvider();

    await getNoteRetriever(fake.host, provider, MODEL);
    expect(textsOf(embed, 0).join()).toContain("Lisbon trip / Groceries");

    fake.host.tree().find((n) => n._id === "d1")!.title = "Porto trip";
    await getNoteRetriever(fake.host, provider, MODEL);

    expect(textsOf(embed, 1)).toHaveLength(1);
    expect(textsOf(embed, 1)[0]).toContain("Porto trip / Groceries");
  });

  it("should embed everything again when the model changes", async () => {
    const host = await hostWith(seed());
    const { provider, embed } = makeProvider();

    await getNoteRetriever(host, provider, MODEL);
    await getNoteRetriever(host, provider, "other-model");

    expect(textsOf(embed, 1)).toHaveLength(2);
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
