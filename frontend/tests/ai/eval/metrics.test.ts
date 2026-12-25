import {
  keywordCoverage,
  mrr,
  ndcg,
  recallAtk,
} from "@/lib/ai/eval/metrics";

const relevantDocs = ["a", "b"];
const retrievedDocs = ["x", "a", "y", "b"];

describe("Evaluation Metrics", () => {
  describe("MRR calculation", () => {
    test("MRR returns 0 when no relevant documents are retrieved", () => {
      const result = mrr(relevantDocs, ["x", "y", "z"]);
      expect(result).toBe(0);
    });

    test("MRR returns 1 when the first retrieved document is relevant", () => {
      const result = mrr(relevantDocs, ["a", "x", "y"]);
      expect(result).toBe(1);
    });

    test("MRR returns 0.5 when the second retrieved document is relevant", () => {
      const result = mrr(relevantDocs, ["x", "a", "y"]);
      expect(result).toBe(0.5);
    });

    test("MRR returns 0.3333 when the third retrieved document is relevant", () => {
      const result = mrr(relevantDocs, ["x", "y", "a"]);
      expect(result).toBeCloseTo(0.3333, 4);
    });

    test("MRR throws an error when relevantDocs is empty", () => {
      expect(() => mrr([], retrievedDocs)).toThrow(
        "relevantDocs must not be empty",
      );
    });
  });

  describe("Recall@K calculation", () => {
    test("Recall@2 returns 0.5", () => {
      const recallAt2 = recallAtk(2, relevantDocs, retrievedDocs);
      expect(recallAt2).toBe(0.5);
    });

    test("Recall@3 returns 0.5", () => {
      const recallAt3 = recallAtk(3, relevantDocs, retrievedDocs);
      expect(recallAt3).toBe(0.5);
    });

    test("Recall@4 returns 1", () => {
      const recallAt4 = recallAtk(4, relevantDocs, retrievedDocs);
      expect(recallAt4).toBe(1);
    });

    test("Recall@1 returns 0", () => {
      const recallAt1 = recallAtk(1, relevantDocs, retrievedDocs);
      expect(recallAt1).toBe(0);
    });

    test("Recall@K throws an error when relevantDocs is empty", () => {
      expect(() => recallAtk(2, [], retrievedDocs)).toThrow(
        "relevantDocs must not be empty",
      );
    });
  });

  describe("nDCG calculation", () => {
    // Graded labels, like queries.json: a is the best answer, b is useful.
    const relevant = { a: 3, b: 2 };

    test("nDCG is about 0.94 for grades [3, 0, 2] against an ideal of [3, 2, 0]", () => {
      // DCG  = 3/log2(2) + 0/log2(3) + 2/log2(4) = 3 + 0 + 1 = 4
      // IDCG = 3/log2(2) + 2/log2(3)             = 3 + 1.2619 = 4.2619
      const result = ndcg(3, relevant, ["a", "x", "b"]);
      expect(result).toBeCloseTo(4 / (3 + 2 / Math.log2(3)), 6);
      expect(result).toBeCloseTo(0.9386, 4);
    });

    test("nDCG is 1 for the ideal ordering", () => {
      expect(ndcg(3, relevant, ["a", "b", "x"])).toBeCloseTo(1, 10);
    });

    test("nDCG is lower when the better doc is ranked below the weaker one", () => {
      const swapped = ndcg(2, relevant, ["b", "a"]);
      expect(swapped).toBeLessThan(1);
      expect(swapped).toBeGreaterThan(0);
    });

    test("nDCG is 0 when no relevant document is retrieved", () => {
      expect(ndcg(3, relevant, ["x", "y", "z"])).toBe(0);
    });

    test("nDCG ignores relevant documents ranked beyond k", () => {
      expect(ndcg(2, relevant, ["x", "y", "a"])).toBe(0);
    });

    test("nDCG does not reach 1 when the retriever returns fewer docs than exist", () => {
      // Only one of the two relevant docs was returned.
      expect(ndcg(3, relevant, ["a"])).toBeLessThan(1);
    });

    test("nDCG throws when there are no graded documents", () => {
      expect(() => ndcg(3, {}, ["a"])).toThrow(
        "relevant must contain at least one graded document",
      );
      expect(() => ndcg(3, { a: 0 }, ["a"])).toThrow(
        "relevant must contain at least one graded document",
      );
    });
  });

  describe("Keyword coverage calculation", () => {
    const keywords = ["$6", "$15"];

    test("returns 1 when every keyword is found", () => {
      expect(keywordCoverage(keywords, ["Plus is $6, Team is $15"])).toBe(1);
    });

    test("returns 0 when no keyword is found", () => {
      expect(keywordCoverage(keywords, ["flat price of $10"])).toBe(0);
    });

    test("returns the fraction of keywords found", () => {
      expect(keywordCoverage(keywords, ["Plus is $6"])).toBe(0.5);
    });

    test("ignores case", () => {
      expect(keywordCoverage(["PGBOUNCER"], ["We run PgBouncer in front"])).toBe(
        1,
      );
    });

    test("counts a keyword found in any of several texts", () => {
      expect(keywordCoverage(keywords, ["Plus is $6", "Team is $15"])).toBe(1);
    });

    test("returns 0 when nothing was retrieved", () => {
      expect(keywordCoverage(keywords, [])).toBe(0);
    });

    test("throws when keywords is empty", () => {
      expect(() => keywordCoverage([], ["anything"])).toThrow(
        "keywords must not be empty",
      );
    });
  });
});
