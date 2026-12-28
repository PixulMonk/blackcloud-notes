import type { ToolCall } from "@/lib/ai/provider/types";

export const MAX_QUERY_CHARS = 200;
export const MAX_TITLE_CHARS = 120;
export const MAX_SUMMARY_CHARS = 300;
export const MAX_MARKDOWN_CHARS = 200_000;

export type ParsedTool =
  | { name: "search_notes"; query: string }
  | { name: "search_help"; query: string }
  | { name: "read_note"; id: string }
  | {
      name: "edit_note";
      id: string;
      mode: "replace" | "append";
      markdown: string;
      summary?: string;
    }
  | {
      name: "create_note";
      title: string;
      markdown: string;
      folderId?: string;
    };

export type Validation =
  { ok: true; tool: ParsedTool } | { ok: false; error: string };

const fail = (error: string): Validation => ({ ok: false, error });

// Ids are database ids. Anything else can't match a note, so refuse it early.
const ID = /^[A-Za-z0-9_-]{1,64}$/;

// Turns control characters (and the Unicode line separators) into spaces, then
// collapses whitespace, so a title or query is always a single plain line.
function oneLine(value: string): string {
  let out = "";
  for (const char of value) {
    const code = char.codePointAt(0)!;
    const control =
      code < 32 || code === 127 || code === 0x2028 || code === 0x2029;
    out += control ? " " : char;
  }
  return out.replace(/\s+/g, " ").trim();
}

function str(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  return typeof value === "string" ? value : undefined;
}

// The arguments come from a model, so check every one. Errors are written for
// the model: they tell it what to fix.
export function validateToolCall(call: ToolCall): Validation {
  const { arguments: args } = call;

  switch (call.name) {
    case "search_notes": {
      const query = str(args, "query");
      if (query === undefined)
        return fail("search_notes needs a text 'query'.");
      return {
        ok: true,
        tool: {
          name: "search_notes",
          query: oneLine(query).slice(0, MAX_QUERY_CHARS),
        },
      };
    }

    case "search_help": {
      const query = str(args, "query");
      const clean = query === undefined ? "" : oneLine(query);
      if (!clean) return fail("search_help needs a text 'query'.");
      return {
        ok: true,
        tool: { name: "search_help", query: clean.slice(0, MAX_QUERY_CHARS) },
      };
    }

    case "read_note": {
      const id = str(args, "id")?.trim();
      if (!id || !ID.test(id))
        return fail("read_note needs the 'id' of a note from search_notes.");
      return { ok: true, tool: { name: "read_note", id } };
    }

    case "edit_note": {
      const id = str(args, "id")?.trim();
      if (!id || !ID.test(id))
        return fail("edit_note needs the 'id' of a note from search_notes.");
      const markdown = str(args, "markdown");
      if (markdown === undefined || !markdown.trim())
        return fail("edit_note needs non-empty 'markdown'.");
      if (markdown.length > MAX_MARKDOWN_CHARS)
        return fail("That 'markdown' is too long.");
      const mode = str(args, "mode") ?? "replace";
      if (mode !== "replace" && mode !== "append")
        return fail("'mode' must be 'replace' or 'append'.");
      const summary = str(args, "summary");
      return {
        ok: true,
        tool: {
          name: "edit_note",
          id,
          mode,
          markdown,
          summary: summary
            ? oneLine(summary).slice(0, MAX_SUMMARY_CHARS)
            : undefined,
        },
      };
    }

    case "create_note": {
      const title = str(args, "title");
      const cleanTitle = title ? oneLine(title).slice(0, MAX_TITLE_CHARS) : "";
      if (!cleanTitle) return fail("create_note needs a 'title'.");
      const markdown = str(args, "markdown");
      if (markdown === undefined || !markdown.trim())
        return fail("create_note needs non-empty 'markdown'.");
      if (markdown.length > MAX_MARKDOWN_CHARS)
        return fail("That 'markdown' is too long.");
      const folder = str(args, "folder_id")?.trim();
      if (folder && !ID.test(folder))
        return fail("'folder_id' isn't a valid folder id.");
      return {
        ok: true,
        tool: {
          name: "create_note",
          title: cleanTitle,
          markdown,
          folderId: folder || undefined,
        },
      };
    }

    default:
      return fail(
        `There is no tool called '${oneLine(call.name).slice(0, 40)}'. Use search_notes, search_help, read_note, edit_note or create_note.`,
      );
  }
}
