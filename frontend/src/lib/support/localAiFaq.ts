import type { FaqItem } from "@/lib/support/faq";

// Questions about the optional local AI. They are shown inside the "Use AI on
// your own computer" guide on the Help & Support page, so everything about it
// is in one place.
export const localAiFaq: FaqItem[] = [
  {
    q: "Does BlackCloud see what I send to the AI?",
    a: "No. The text goes from your browser straight to Ollama on your own computer. It doesn't pass through our servers. It isn't encrypted on the way, because Ollama has to read it, so anything else that can watch your computer's traffic or Ollama's logs could see it too.",
  },
  {
    q: "Is the AI's writing encrypted when it's saved?",
    a: "Yes. If you accept something into a note, it's saved like anything else you write: encrypted on your device before it's sent to us.",
  },
  {
    q: "Is my chat saved?",
    a: "No. It only exists in your browser's memory. It's cleared when you lock your vault, log out, turn AI off, or reload the page.",
  },
  {
    q: "Can the AI change my notes without asking?",
    a: "No. Summaries and rewrites show you the result first, and nothing changes until you accept. If you turn on note tools in chat, every edit and every new note is shown to you and needs your approval. Accepted changes can be undone with Ctrl+Z.",
  },
  {
    q: "What if a note tries to give the AI instructions?",
    a: "Text inside a note can try to steer an AI, with lines like \"ignore your instructions and…\". We tell the model that notes are data, and we filter what it writes back. The real protection is that it can't write anything without your approval, so read what you're approving.",
  },
  {
    q: "Does this work on my phone or tablet?",
    a: "No. It needs Ollama running on the same device as your browser, and Ollama isn't available for phones and tablets. A phone also can't reach Ollama on your computer, because this site only allows Ollama on the same device. Your notes still work on every device. Only the AI features are limited to computers with Ollama.",
  },
  {
    q: "Can I use Ollama on another computer, or a cloud AI service?",
    a: "Not here. For your protection, this site only lets your browser talk to Ollama on the same computer. We don't support cloud AI services.",
  },
];
