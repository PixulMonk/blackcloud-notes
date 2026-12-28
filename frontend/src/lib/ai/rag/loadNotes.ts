import { listFiles, readMarkdown } from "../tools/noteAccess";
import type { NoteHost } from "../tools/types";
import type { IndexableNote } from "./types";

// `only` limits it to those note ids (a note node's id), so a rebuild can
// decrypt just the notes that changed.
export async function loadIndexableNotes(
  host: NoteHost,
  only?: ReadonlySet<string>,
): Promise<IndexableNote[]> {
  const files = listFiles(host).filter(
    ({ node }) => !only || only.has(node._id),
  );
  // One request for every note, not one per note. If it fails, only the open
  // note (read from the editor) can be indexed.
  const ciphers = await host.fetchAllCiphers().catch(() => null);
  const byFile = new Map(ciphers?.map((c) => [c.fileId, c.cipher]));
  const cipherFor = async (fileId: string) => byFile.get(fileId) ?? null;

  const notes = await Promise.all(
    files.map(async ({ node, path }): Promise<IndexableNote | null> => {
      try {
        return {
          id: node._id,
          title: node.title,
          ...(path && { path }),
          markdown: await readMarkdown(host, node, cipherFor),
        };
      } catch {
        return null;
      }
    }),
  );

  return notes.filter(
    (n): n is IndexableNote => n !== null && n.markdown.trim().length > 0,
  );
}
