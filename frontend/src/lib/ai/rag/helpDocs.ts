import faqSections from "@/lib/support/faq";
import { localAiFaq } from "@/lib/support/localAiFaq";
import type { IndexableNote } from "@/lib/ai/rag/types";

// The Help & Support questions as documents the retriever can index. A
// question's text is its id: questions are unique, and it keeps the eval's
// labels readable. This is public text, not user data.
export function helpDocuments(): IndexableNote[] {
  const items = [...faqSections.flatMap((s) => s.items), ...localAiFaq];
  return items.map((item) => ({
    id: item.q,
    title: item.q,
    markdown: item.a,
  }));
}
