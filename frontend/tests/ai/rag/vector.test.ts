import { cosineSimilarity, retrieveTopChunks } from "@/lib/ai/rag/vector";

describe("cosineSimilarity", () => {
  it("returns 1 for vectors pointing the same way", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBe(1);
  });

  it("returns 0 for orthogonal vectors", () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
  });

  it("returns -1 for opposite vectors", () => {
    expect(cosineSimilarity([1, 0], [-1, 0])).toBe(-1);
  });

  it("ignores vector length, only direction matters", () => {
    expect(cosineSimilarity([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 10);
  });

  it("returns about 0.707 for vectors 45 degrees apart", () => {
    expect(cosineSimilarity([1, 0], [1, 1])).toBeCloseTo(Math.SQRT1_2, 10);
  });

  it("gives the same result whichever vector comes first", () => {
    const a = [1, 2, 3];
    const b = [4, 5, 6];
    expect(cosineSimilarity(a, b)).toBeCloseTo(cosineSimilarity(b, a), 12);
  });

  it("returns 0 when either vector is all zeros", () => {
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });

  it("throws when the vectors have different lengths", () => {
    expect(() => cosineSimilarity([1, 2], [1, 2, 3])).toThrow(
      "dimension mismatch",
    );
  });
});

describe("retrieveTopChunks", () => {
  // Query points along the x axis, so a chunk's score is how close it points
  // to the x axis: exact match 1, 45 degrees ~0.707, sideways 0, opposite -1.
  const query = [1, 0];
  const chunks = [
    { id: "sideways", noteId: "n1", text: "unrelated", embedding: [0, 1] },
    { id: "exact", noteId: "n2", text: "same direction", embedding: [1, 0] },
    { id: "diagonal", noteId: "n3", text: "somewhat close", embedding: [1, 1] },
    { id: "opposite", noteId: "n4", text: "pointing away", embedding: [-1, 0] },
  ];
  const ids = (hits: Array<{ id: string }>) => hits.map((h) => h.id);

  it("returns the best match first", () => {
    expect(ids(retrieveTopChunks(query, chunks))).toEqual([
      "exact",
      "diagonal",
      "sideways",
      "opposite",
    ]);
  });

  it("attaches each chunk's cosine score", () => {
    const hits = retrieveTopChunks(query, chunks);
    expect(hits[0].score).toBe(1);
    expect(hits[1].score).toBeCloseTo(Math.SQRT1_2, 10);
    expect(hits[2].score).toBe(0);
    expect(hits[3].score).toBe(-1);
  });

  it("keeps the other fields of each chunk", () => {
    const [best] = retrieveTopChunks(query, chunks);
    expect(best).toMatchObject({
      id: "exact",
      noteId: "n2",
      text: "same direction",
      embedding: [1, 0],
    });
  });

  it("returns at most topK hits, the best ones", () => {
    expect(ids(retrieveTopChunks(query, chunks, 2))).toEqual([
      "exact",
      "diagonal",
    ]);
  });

  it("defaults to the top 4", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({
      id: `c${i}`,
      embedding: [1, i],
    }));
    expect(retrieveTopChunks(query, many)).toHaveLength(4);
  });

  it("returns everything when topK is larger than the number of chunks", () => {
    expect(retrieveTopChunks(query, chunks, 50)).toHaveLength(chunks.length);
  });

  it("returns nothing when topK is 0", () => {
    expect(retrieveTopChunks(query, chunks, 0)).toEqual([]);
  });

  it("has no score threshold by default, so even opposite chunks come back", () => {
    expect(ids(retrieveTopChunks(query, chunks))).toContain("opposite");
  });

  it("drops hits scoring below minScore", () => {
    expect(ids(retrieveTopChunks(query, chunks, 4, 0.5))).toEqual([
      "exact",
      "diagonal",
    ]);
  });

  it("keeps a hit that scores exactly minScore", () => {
    expect(ids(retrieveTopChunks(query, chunks, 4, 1))).toEqual(["exact"]);
  });

  it("returns nothing when no chunk reaches minScore", () => {
    expect(retrieveTopChunks(query, chunks, 4, 1.1)).toEqual([]);
  });

  it("returns nothing when there are no chunks", () => {
    expect(retrieveTopChunks(query, [])).toEqual([]);
  });

  it("keeps the original order for chunks with equal scores", () => {
    const tied = [
      { id: "first", embedding: [2, 0] },
      { id: "second", embedding: [1, 0] },
      { id: "third", embedding: [5, 0] },
    ];
    expect(ids(retrieveTopChunks(query, tied))).toEqual([
      "first",
      "second",
      "third",
    ]);
  });

  it("does not change the chunks array it was given", () => {
    const input = [...chunks];
    retrieveTopChunks(query, input);
    expect(ids(input)).toEqual(ids(chunks));
    expect(input[0]).not.toHaveProperty("score");
  });

  it("throws when a chunk's embedding has a different dimension", () => {
    const bad = [{ id: "bad", embedding: [1, 0, 0] }];
    expect(() => retrieveTopChunks(query, bad)).toThrow("dimension mismatch");
  });
});
