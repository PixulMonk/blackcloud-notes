import { listFiles } from "../tools/noteAccess";
import type { NoteHost } from "../tools/types";

export function treeFingerprint(host: NoteHost, model: string): string {
  const files = listFiles(host);
  const lines = files
    .map(({ node }) => `${node._id}|${node.title}|${node.updatedAt ?? ""}`)
    .sort();

  return [model, ...lines].join("\n");
}
