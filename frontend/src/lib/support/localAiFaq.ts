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
    q: "Who makes the AI? Does BlackCloud train it on my notes?",
    a: "BlackCloud doesn't make or train any AI model. The models you can use are made by other companies and communities, and you download them yourself through Ollama. Each one has its own terms. Using a model doesn't change it, and BlackCloud never sees your notes, so there's nothing to train on. Like any AI, it can be wrong, so check anything important.",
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
    q: "What does the assistant read when I let it search my notes?",
    a: "To find notes by meaning, it reads all of your notes on your device and sends their text, in pieces, to Ollama on your computer. The result is kept only in your browser's memory. It's dropped when you lock your vault, log out or turn AI off, and rebuilt the next time you search (also after you change a note, so the first search can take a while if you have many notes). None of it goes to BlackCloud.",
  },
  {
    q: "Can the AI be wrong?",
    a: "Yes. Language models can say things that aren't true, and a search can miss a note that matters. If the assistant says nothing matches, that can be right or a miss. Check anything important against your notes.",
  },
  {
    q: "Does this work on my phone, tablet or iPad?",
    a: "No. It needs Ollama running on the same device as your browser, and Ollama isn't available for phones and tablets. A phone also can't reach Ollama on your computer, because this site only allows Ollama on the same device. Your notes still work on every device. Only the AI features are limited to computers with Ollama.",
  },
  {
    q: "Why does search only match exact words?",
    a: 'Searching by meaning needs a small separate search model, and it isn\'t installed. In a terminal, run "ollama pull nomic-embed-text", then ask again. It doesn\'t chat, it only helps find notes and help pages. Until it\'s installed, the assistant falls back to matching words, and the search step says "keyword". Looking things up in the help pages needs this model too.',
  },
  {
    q: "Why can't the assistant look things up or search my notes?",
    a: 'Lookups depend on the model. Some models can only chat. In Settings, models that can look things up have a "tools" label, and llama3.2 is one. Searching your notes also needs the switch above the message box, which is off until you turn it on. Looking up BlackCloud\'s help pages works without that switch and never reads your notes.',
  },
  {
    q: "Can I use Ollama on another computer, or a cloud AI service?",
    a: "Not here. For your protection, this site only lets your browser talk to Ollama on the same computer. We don't support cloud AI services.",
  },
];
