import helpQueries from "../../../evals/fixtures/help-queries.json";
import faqSections from "@/lib/support/faq";
import { localAiFaq } from "@/lib/support/localAiFaq";

// The help queries label the right FAQ entries by their question text, so a
// reworded question would silently break the eval. This catches that.
const items = [...faqSections.flatMap((s) => s.items), ...localAiFaq];
const byQuestion = new Map(items.map((i) => [i.q, i]));

type HelpQuery = {
  id: string;
  type: string;
  query: string;
  relevant: Record<string, number>;
  keywords: string[];
  answerable: boolean;
};
const queries = helpQueries as unknown as HelpQuery[];

describe("help eval fixtures", () => {
  it("should have unique ids and query texts", () => {
    expect(new Set(queries.map((q) => q.id)).size).toBe(queries.length);
    expect(new Set(queries.map((q) => q.query)).size).toBe(queries.length);
  });

  it("should only label FAQ questions that exist", () => {
    for (const q of queries) {
      for (const question of Object.keys(q.relevant)) {
        expect(byQuestion.has(question), `${q.id}: "${question}"`).toBe(true);
      }
    }
  });

  it("should label every answerable query and none of the unanswerable ones", () => {
    for (const q of queries) {
      const graded = Object.values(q.relevant).filter((g) => g > 0).length;
      expect(graded > 0, q.id).toBe(q.answerable);
    }
  });

  it("should use keywords that appear in a relevant answer", () => {
    for (const q of queries.filter((x) => x.answerable)) {
      const text = Object.entries(q.relevant)
        .filter(([, grade]) => grade > 0)
        .map(([question]) => byQuestion.get(question)!.a.toLowerCase())
        .join(" ");
      for (const keyword of q.keywords) {
        expect(text.includes(keyword.toLowerCase()), `${q.id}: ${keyword}`).toBe(
          true,
        );
      }
    }
  });
});
