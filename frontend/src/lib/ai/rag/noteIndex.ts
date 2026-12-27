import { listFiles } from "../tools/noteAccess";
import type { NoteHost } from "../tools/types";
import { makeScoredVectorRetriever } from "./vectorRetriever";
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

let cached: {
  fingerprint: string;
  retriever: Promise<ScoredRetriever>;
} | null = null;

export function getNoteRetriever(
  host: NoteHost,
  provider: LlmProvider,
  model: string,
): Promise<ScoredRetriever> {
  const current = treeFingerprint(host, model);

  if (cached && cached.fingerprint === current) {
    return cached.retriever;
  }

  const retriever = loadIndexableNotes(host).then((notes) =>
    makeScoredVectorRetriever(notes, provider, model),
  );

  cached = {
    fingerprint: current,
    retriever: retriever,
  };

  // A failed build must not stay cached, or every search would fail the same way
  retriever.catch(() => {
    if (cached?.retriever === retriever) cached = null;
  });

  return retriever;
}

export function clearNoteIndex(): void {
  cached = null;
}

// The index is made of decrypted note text, so it goes away on the same events
// that wipe the chat: the vault locks, the user logs out or changes, or AI is
// turned off.
subscribeToVaultLock(clearNoteIndex);
subscribeToUserId(clearNoteIndex);
subscribeToAiEnabled((enabled) => {
  if (!enabled) clearNoteIndex();
});
