import { afterEach, describe, expect, it } from "vitest";
import {
  findFile,
  findFolder,
  listFiles,
  readMarkdown,
  searchNotes,
  truncateForModel,
  waitForNote,
} from "@/lib/ai/tools/noteAccess";
import { plainTextOf } from "@/lib/ai/plainText";
import { doc, makeFakeHost, para } from "./fakeHost";

let cleanup: (() => void) | null = null;
afterEach(() => cleanup?.());

const seed = async (
  extra: Parameters<typeof makeFakeHost>[0] extends infer O
    ? Partial<O>
    : never = {},
) => {
  const fake = await makeFakeHost({
    folders: [{ id: "fold1", title: "Work" }],
    notes: [
      {
        id: "n1",
        fileId: "f1",
        title: "Groceries",
        body: doc("milk", "eggs and bread"),
      },
      {
        id: "n2",
        fileId: "f2",
        title: "Budget plan",
        body: doc("Quarterly budget review", "budget numbers"),
        parentId: "fold1",
      },
      {
        id: "n3",
        fileId: "f3",
        title: "Old stuff",
        body: doc("budget from long ago"),
        archived: true,
      },
      {
        id: "n4",
        fileId: "f4",
        title: "Trashed",
        body: doc("budget junk"),
        deleted: true,
      },
      {
        id: "n5",
        fileId: "f5",
        title: "Ideas",
        body: doc("nothing about money"),
      },
    ],
    ...extra,
  });
  cleanup = fake.destroy;
  return fake;
};

describe("listFiles / find", () => {
  it("lists only active notes, with their folder path", async () => {
    const { host } = await seed();
    const files = listFiles(host);
    expect(files.map((f) => f.node.title).sort()).toEqual([
      "Budget plan",
      "Groceries",
      "Ideas",
    ]);
    expect(files.find((f) => f.node.title === "Budget plan")?.path).toBe(
      "Work",
    );
  });

  it("finds notes by id, but not archived, trashed, or folders", async () => {
    const { host } = await seed();
    expect(findFile(host, "n1")?.node.title).toBe("Groceries");
    expect(findFile(host, "n3")).toBeNull();
    expect(findFile(host, "n4")).toBeNull();
    expect(findFile(host, "fold1")).toBeNull();
    expect(findFile(host, "nope")).toBeNull();
  });

  it("findFolder only returns folders", async () => {
    const { host } = await seed();
    expect(findFolder(host, "fold1")?.title).toBe("Work");
    expect(findFolder(host, "n1")).toBeNull();
  });
});

describe("readMarkdown", () => {
  it("reads other notes from storage", async () => {
    const { host, calls } = await seed();
    const node = findFile(host, "n1")!.node;
    expect(await readMarkdown(host, node)).toBe("milk\n\neggs and bread");
    expect(calls.fetchCipher).toHaveBeenCalledWith("f1");
  });

  it("reads the open note from the editor, which can be ahead of what is saved", async () => {
    const { host, currentEditor, calls } = await seed({ open: "f1" });
    currentEditor()!.commands.insertContentAt(1, "UNSAVED ");
    const text = await readMarkdown(host, findFile(host, "n1")!.node);
    expect(text).toContain("UNSAVED milk");
    expect(calls.fetchCipher).not.toHaveBeenCalled();
  });

  it("returns empty text for a note that was never written", async () => {
    const { host } = await seed();
    host.tree().push({
      _id: "n9",
      userId: "u",
      type: "file",
      position: 0,
      title: "Blank",
      fileId: "f9",
    });
    expect(await readMarkdown(host, findFile(host, "n9")!.node)).toBe("");
  });

  it("fails loudly rather than pretending a note is empty", async () => {
    const { host } = await seed({ failFetch: true });
    await expect(
      readMarkdown(host, findFile(host, "n1")!.node),
    ).rejects.toThrow();
  });
});

describe("searchNotes", () => {
  it("finds notes by words in the text and ranks title matches first", async () => {
    const { host } = await seed();
    const { hits, total } = await searchNotes(host, "budget");
    expect(total).toBe(1); // archived and trashed notes aren't searched
    expect(hits[0]).toMatchObject({
      id: "n2",
      title: "Budget plan",
      path: "Work",
    });
    expect(hits[0].snippet.toLowerCase()).toContain("budget");
  });

  it("requires every word to match, in the title or the text", async () => {
    const { host } = await seed();
    expect(
      (await searchNotes(host, "milk bread")).hits.map((h) => h.id),
    ).toEqual(["n1"]);
    expect((await searchNotes(host, "milk quarterly")).hits).toEqual([]);
    expect(
      (await searchNotes(host, "groceries eggs")).hits.map((h) => h.id),
    ).toEqual(["n1"]);
  });

  it("is case-insensitive", async () => {
    const { host } = await seed();
    expect((await searchNotes(host, "MILK")).hits).toHaveLength(1);
  });

  it("an empty query lists titles without reading any notes", async () => {
    const { host, calls } = await seed();
    const { hits, total, titlesOnly } = await searchNotes(host, "");
    expect(total).toBe(3);
    expect(hits.map((h) => h.title).sort()).toEqual([
      "Budget plan",
      "Groceries",
      "Ideas",
    ]);
    expect(titlesOnly).toBe(true);
    expect(calls.fetchAllCiphers).not.toHaveBeenCalled();
  });

  it("searches the live text of the open note", async () => {
    const { host, currentEditor } = await seed({ open: "f5" });
    currentEditor()!.commands.insertContentAt(1, "ZEBRA ");
    expect((await searchNotes(host, "zebra")).hits.map((h) => h.id)).toEqual([
      "n5",
    ]);
  });

  it("falls back to titles when the notes can't be loaded", async () => {
    const { host } = await seed({ failFetch: true });
    const result = await searchNotes(host, "groceries");
    expect(result.titlesOnly).toBe(true);
    expect(result.hits.map((h) => h.id)).toEqual(["n1"]);
  });

  it("one unreadable note doesn't break the search", async () => {
    const { host, ciphers } = await seed();
    ciphers.set("f1", "not-valid-ciphertext");
    const { hits } = await searchNotes(host, "budget");
    expect(hits.map((h) => h.id)).toEqual(["n2"]);
  });

  it("caps results and reports the total", async () => {
    const notes = Array.from({ length: 20 }, (_, i) => ({
      id: `n${i}`,
      fileId: `f${i}`,
      title: `Note ${i}`,
      body: doc("shared word"),
    }));
    const fake = await makeFakeHost({ notes });
    cleanup = fake.destroy;
    const { hits, total } = await searchNotes(fake.host, "shared");
    expect(hits).toHaveLength(8);
    expect(total).toBe(20);
  });
});

describe("helpers", () => {
  it("plainTextOf separates blocks with newlines", () => {
    expect(plainTextOf(doc("a", "b"))).toBe("a\nb");
  });

  it("plainTextOf joins the pieces of one line with nothing between them", () => {
    const line = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Hello " },
            { type: "text", text: "bold", marks: [{ type: "bold" }] },
            { type: "text", text: " world" },
            { type: "hardBreak" },
            { type: "text", text: "next line" },
          ],
        },
      ],
    };
    expect(plainTextOf(line)).toBe("Hello bold world\nnext line");
  });

  it("search finds a phrase that crosses a formatting boundary", async () => {
    const fake = await makeFakeHost({
      notes: [
        {
          id: "n1",
          fileId: "f1",
          title: "Mixed",
          body: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [
                  { type: "text", text: "the quarterly " },
                  { type: "text", text: "budget", marks: [{ type: "bold" }] },
                  { type: "text", text: " report" },
                ],
              },
            ],
          },
        },
      ],
    });
    cleanup = fake.destroy;
    const { hits } = await searchNotes(fake.host, "budget report");
    expect(hits).toHaveLength(1);
    expect(hits[0].snippet).toBe("the quarterly budget report");
  });

  it("truncateForModel leaves short text alone and marks cut text", () => {
    expect(truncateForModel("short", 100)).toBe("short");
    const long = "word ".repeat(5000);
    const cut = truncateForModel(long, 600);
    expect(cut.length).toBeLessThan(long.length);
    expect(cut).toContain("left out because it is too long");
  });
});

describe("waitForNote", () => {
  const signal = () => new AbortController().signal;

  it("resolves once the note has loaded exactly as expected", async () => {
    const fake = await seed();
    fake.host.openNode("n1");
    const result = await waitForNote(
      fake.host,
      "f1",
      "milk\n\neggs and bread",
      signal(),
      2000,
    );
    expect(result.editor).toBeTruthy();
  });

  it("reports 'changed' if the note loads with different text", async () => {
    const fake = await seed();
    fake.host.openNode("n1");
    const result = await waitForNote(
      fake.host,
      "f1",
      "something else",
      signal(),
      300,
    );
    expect(result).toMatchObject({ editor: null, reason: "changed" });
  });

  it("reports 'timeout' if the note never opens", async () => {
    const fake = await seed();
    const result = await waitForNote(fake.host, "f1", "x", signal(), 150);
    expect(result).toMatchObject({ editor: null, reason: "timeout" });
  });

  it("stops at once when aborted", async () => {
    const fake = await seed();
    const controller = new AbortController();
    const pending = waitForNote(fake.host, "f1", "x", controller.signal, 5000);
    controller.abort();
    expect(await pending).toMatchObject({ editor: null, reason: "aborted" });
  });

  it("doesn't mistake the previously open note for the new one", async () => {
    const fake = await seed({ open: "f5", loadDelayMs: 150 });
    // f5 is open; we want f1. Until f1 has loaded, f5 must not satisfy us.
    fake.host.openNode("n1");
    const result = await waitForNote(
      fake.host,
      "f1",
      "milk\n\neggs and bread",
      signal(),
      2000,
    );
    expect(result.editor).toBeTruthy();
    expect(fake.currentEditor()).toBe(result.editor);
  });
});
void para;
