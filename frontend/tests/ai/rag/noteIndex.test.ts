import { treeFingerprint } from "@/lib/ai/rag/noteIndex";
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
