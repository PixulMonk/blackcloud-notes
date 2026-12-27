import { listFiles, readMarkdown } from "../tools/noteAccess";
import type { NoteHost } from "../tools/types";
import type { IndexableNote } from "./types";

export async function loadIndexableNotes(
  host: NoteHost,
): Promise<IndexableNote[]> {
  const files = listFiles(host);
  const notes = await Promise.all(
    files.map(async ({ node }) => {
      try {
        return {
          id: node._id,
          title: node.title,
          markdown: await readMarkdown(host, node),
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
