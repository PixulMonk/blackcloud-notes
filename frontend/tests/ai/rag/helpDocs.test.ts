import { helpDocuments } from "@/lib/ai/rag/helpDocs";
import faqSections from "@/lib/support/faq";
import { localAiFaq } from "@/lib/support/localAiFaq";

describe("helpDocuments", () => {
  const docs = helpDocuments();

  it("should include every FAQ and local AI question", () => {
    const count =
      faqSections.reduce((n, s) => n + s.items.length, 0) + localAiFaq.length;
    expect(docs).toHaveLength(count);
  });

  it("should use the question as the id and title, and the answer as the text", () => {
    const doc = docs.find((d) => d.id === "Can BlackCloud read my notes?")!;
    expect(doc.title).toBe("Can BlackCloud read my notes?");
    expect(doc.markdown).toContain("encrypted on your device");
  });

  it("should have unique ids, since the question is the id", () => {
    expect(new Set(docs.map((d) => d.id)).size).toBe(docs.length);
  });

  it("should have no empty answers", () => {
    for (const doc of docs) expect(doc.markdown.trim().length).toBeGreaterThan(0);
  });
});
