import { listFiles } from "../tools/noteAccess";
import type { NoteHost } from "../tools/types";
import {
  embedNotes,
  makeRetrieverFromChunks,
  type IndexedChunk,
} from "./vectorRetriever";
import type { ScoredRetriever } from "./types";
import { loadIndexableNotes } from "./loadNotes";
import type { LlmProvider } from "../provider/types";
import { subscribeToAiEnabled } from "@/store/useAiSettingsStore";
import { subscribeToUserId } from "@/store/useAuthStore";
import { subscribeToVaultLock } from "@/store/useVaultStore";

export function treeFingerprint(host: NoteHost, model: string): string {
  const files = listFiles(host);
  const lines = files
    .map(({ node }) => `${node._id}|${node.title}|${node.updatedAt ?? ""}`)
    .sort();

  return [model, ...lines].join("\n");
}

// What was embedded for one note, and what it was built from. If the note's
// title or updatedAt differ later, these vectors are stale.
interface NoteEntry {
  stamp: string;
  chunks: IndexedChunk[];
}

const stampOf = (node: { title: string; updatedAt?: string }) =>
  `${node.title}|${node.updatedAt ?? ""}`;

interface Build {
  retriever: ScoredRetriever;
  entries: Map<string, NoteEntry>;
}

// The latest finished index, note by note, so the next build can reuse what
// hasn't changed. Only valid for the model it was built with.
let last: { model: string; entries: Map<string, NoteEntry> } | null = null;

let cached: {
  fingerprint: string;
  retriever: Promise<ScoredRetriever>;
} | null = null;

// Re-reads and re-embeds only the notes whose stamp changed (new, edited or
// renamed), reuses the rest, and drops the ones that are gone.
async function build(
  host: NoteHost,
  provider: LlmProvider,
  model: string,
  previous: Map<string, NoteEntry>,
): Promise<Build> {
  const files = listFiles(host);
  const stale = new Set(
    files
      .filter(({ node }) => previous.get(node._id)?.stamp !== stampOf(node))
      .map(({ node }) => node._id),
  );

  const notes = stale.size ? await loadIndexableNotes(host, stale) : [];
  const embedded = await embedNotes(notes, provider, model);

  const fresh = new Map<string, IndexedChunk[]>();
  for (const note of notes) fresh.set(note.id, []);
  for (const chunk of embedded) fresh.get(chunk.id)?.push(chunk);

  const entries = new Map<string, NoteEntry>();
  for (const { node } of files) {
    const reused = stale.has(node._id) ? undefined : previous.get(node._id);
    if (reused) {
      entries.set(node._id, reused);
    } else if (fresh.has(node._id)) {
      entries.set(node._id, {
        stamp: stampOf(node),
        chunks: fresh.get(node._id) ?? [],
      });
    }
    // A note that couldn't be read gets no entry, so the next build tries it
    // again instead of treating it as indexed.
  }

  const chunks = [...entries.values()].flatMap((entry) => entry.chunks);
  return {
    retriever: makeRetrieverFromChunks(chunks, provider, model),
    entries,
  };
}

export function getNoteRetriever(
  host: NoteHost,
  provider: LlmProvider,
  model: string,
): Promise<ScoredRetriever> {
  const current = treeFingerprint(host, model);

  if (cached && cached.fingerprint === current) {
    return cached.retriever;
  }

  const previous = last?.model === model ? last.entries : new Map();
  const building = build(host, provider, model, previous);
  const retriever = building.then((b) => b.retriever);

  cached = {
    fingerprint: current,
    retriever: retriever,
  };

  building.then(
    (b) => {
      // Only the newest build may become the base for the next one.
      if (cached?.retriever === retriever) last = { model, entries: b.entries };
    },
    () => {
      // A failed build must not stay cached, or every search would fail the
      // same way. What the last good build kept is still usable.
      if (cached?.retriever === retriever) cached = null;
    },
  );

  return retriever;
}

export function clearNoteIndex(): void {
  cached = null;
  last = null;
}

// The index is made of decrypted note text, so it goes away on the same events
// that wipe the chat: the vault locks, the user logs out or changes, or AI is
// turned off.
subscribeToVaultLock(clearNoteIndex);
subscribeToUserId(clearNoteIndex);
subscribeToAiEnabled((enabled) => {
  if (!enabled) clearNoteIndex();
});
