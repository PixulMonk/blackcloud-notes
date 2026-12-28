import { loadIndexableNotes } from "@/lib/ai/rag/loadNotes";
import { makeFakeHost, doc, type FakeHostOptions } from "../fakeHost";

// A fresh host per test, so one test's options can't leak into another.
type Harness = Awaited<ReturnType<typeof makeFakeHost>>;
let harness: Harness | null = null;

async function setup(opts: FakeHostOptions): Promise<Harness> {
  harness = await makeFakeHost(opts);
  return harness;
}

afterEach(() => {
  harness?.destroy();
  harness = null;
});

describe("loadIndexableNotes", () => {
  it("should return the id, title and markdown of each note", async () => {
    const { host } = await setup({
      notes: [
        {
          id: "n1",
          fileId: "f1",
          title: "Groceries",
          body: doc("milk", "eggs"),
        },
        { id: "n2", fileId: "f2", title: "Ideas", body: doc("big idea") },
      ],
    });

    const notes = await loadIndexableNotes(host);

    expect(notes).toEqual([
      { id: "n1", title: "Groceries", markdown: "milk\n\neggs" },
      { id: "n2", title: "Ideas", markdown: "big idea" },
    ]);
  });

  it("should use the tree node id, not the file id", async () => {
    const { host } = await setup({
      notes: [{ id: "node-1", fileId: "file-1", title: "A", body: doc("x") }],
    });

    const notes = await loadIndexableNotes(host);

    expect(notes.map((n) => n.id)).toEqual(["node-1"]);
  });

  it("should exclude notes with empty or whitespace-only content", async () => {
    const { host } = await setup({
      notes: [
        { id: "n1", fileId: "f1", title: "Real", body: doc("hello") },
        { id: "n2", fileId: "f2", title: "Empty", body: doc() },
        { id: "n3", fileId: "f3", title: "Spaces", body: doc("   ") },
      ],
    });

    const notes = await loadIndexableNotes(host);

    expect(notes.map((n) => n.id)).toEqual(["n1"]);
  });

  it("should exclude archived and deleted notes", async () => {
    const { host } = await setup({
      notes: [
        { id: "n1", fileId: "f1", title: "Live", body: doc("keep") },
        {
          id: "n2",
          fileId: "f2",
          title: "Archived",
          body: doc("old"),
          archived: true,
        },
        {
          id: "n3",
          fileId: "f3",
          title: "Trashed",
          body: doc("gone"),
          deleted: true,
        },
      ],
    });

    const notes = await loadIndexableNotes(host);

    expect(notes.map((n) => n.id)).toEqual(["n1"]);
  });

  it("should include notes inside folders", async () => {
    const { host } = await setup({
      folders: [{ id: "d1", title: "Work" }],
      notes: [
        { id: "n1", fileId: "f1", title: "Top", body: doc("a") },
        {
          id: "n2",
          fileId: "f2",
          title: "Nested",
          body: doc("b"),
          parentId: "d1",
        },
      ],
    });

    const notes = await loadIndexableNotes(host);

    expect(notes.map((n) => n.id).sort()).toEqual(["n1", "n2"]);
  });

  it("should return an empty array for an empty vault", async () => {
    const { host } = await setup({ notes: [] });

    expect(await loadIndexableNotes(host)).toEqual([]);
  });

  it("should skip a note that can't be read instead of failing", async () => {
    // Every stored note fails to load, but the open note is read from the
    // editor, so it still comes through.
    const { host } = await setup({
      notes: [
        { id: "n1", fileId: "f1", title: "Open", body: doc("visible") },
        { id: "n2", fileId: "f2", title: "Other", body: doc("hidden") },
      ],
      open: "f1",
      failFetch: true,
    });

    const notes = await loadIndexableNotes(host);

    expect(notes.map((n) => n.id)).toEqual(["n1"]);
  });

  it("should read the open note from the editor, including unsaved edits", async () => {
    const { host, currentEditor } = await setup({
      notes: [{ id: "n1", fileId: "f1", title: "Open", body: doc("saved") }],
      open: "f1",
    });

    currentEditor()!.commands.setContent(doc("unsaved edit"));
    const notes = await loadIndexableNotes(host);

    expect(notes[0].markdown).toBe("unsaved edit");
  });

  it("should read the whole vault in one request, not one per note", async () => {
    const { host, calls } = await setup({
      notes: [
        { id: "n1", fileId: "f1", title: "A", body: doc("one") },
        { id: "n2", fileId: "f2", title: "B", body: doc("two") },
        { id: "n3", fileId: "f3", title: "C", body: doc("three") },
      ],
    });

    await loadIndexableNotes(host);

    expect(calls.fetchAllCiphers).toHaveBeenCalledTimes(1);
    expect(calls.fetchCipher).not.toHaveBeenCalled();
  });
});
