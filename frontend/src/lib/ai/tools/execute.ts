import { LlmError } from "@/lib/ai/errors";
import { isToolAllowed } from "@/lib/ai/tools/definitions";
import { parseModelMarkdown } from "@/lib/ai/markdown";
import { hasRemovals, type SanitizeReport } from "@/lib/ai/sanitize";
import {
  findFile,
  findFolder,
  readMarkdown,
  truncateForModel,
} from "@/lib/ai/tools/noteAccess";
import type {
  ApprovalDraft,
  ToolContext,
  ToolOutcome,
} from "@/lib/ai/tools/types";
import { EMBED_MODEL } from "@/lib/ai/rag/constants";
import { searchHelp } from "@/lib/ai/rag/helpSearch";
import { isMissingModel, semanticSearch } from "@/lib/ai/rag/semanticSearch";
import { validateToolCall, type ParsedTool } from "@/lib/ai/tools/validate";
import { createNote, prepareEdit } from "@/lib/ai/tools/writes";
import type { ToolCall } from "@/lib/ai/provider/types";

const outcome = (
  status: ToolOutcome["status"],
  label: string,
  text: string,
  extra: Partial<ToolOutcome> = {},
): ToolOutcome => ({ status, label, text, ...extra });

const errorOutcome = (label: string, text: string) =>
  outcome("error", label, `Error: ${text}`);

const quote = (s: string, max = 60) =>
  `“${s.length > max ? `${s.slice(0, max)}…` : s}”`;

function notices(report: SanitizeReport): string[] {
  if (!hasRemovals(report)) return [];
  const out: string[] = [];
  if (report.removedImages)
    out.push(`${report.removedImages} image(s) removed for safety.`);
  if (report.removedLinks)
    out.push(`${report.removedLinks} unsafe link(s) removed.`);
  if (report.removedOther) out.push("Some unsupported content was removed.");
  if (report.truncated)
    out.push("The text was unusually long and was cut short.");
  return out;
}

const DENIED = "The user declined. Don't try again unless they ask.";

// Asks the user, and treats "stop" as final: even an answer that arrives
// together with a cancel must not lead to anything being written.
async function ask(ctx: ToolContext, draft: ApprovalDraft): Promise<boolean> {
  const approved = await ctx.approve(draft);
  if (ctx.signal.aborted) throw new LlmError("aborted");
  return approved;
}

export async function executeTool(
  ctx: ToolContext,
  call: ToolCall,
): Promise<ToolOutcome> {
  const checked = validateToolCall(call);
  if (!checked.ok) return errorOutcome("Couldn't use a tool", checked.error);

  // The model was only offered some tools, but it can still ask for any name,
  // so refuse the rest here.
  if (!isToolAllowed(ctx.mode, checked.tool.name)) {
    return errorOutcome(
      "That tool isn't available",
      `The tool '${checked.tool.name}' isn't available in this chat. Don't try it again. If the user wants you to work with their notes, tell them they can switch that on above the message box.`,
    );
  }

  try {
    return await run(ctx, checked.tool);
  } catch (error) {
    // Cancelling must stop the whole loop, not be reported to the model.
    if (error instanceof LlmError && error.code === "aborted") throw error;
    if (ctx.signal.aborted) throw new LlmError("aborted");
    // Fixed text: an exception could carry note content.
    return errorOutcome("A tool failed", "That didn't work. Don't retry it.");
  }
}

async function run(ctx: ToolContext, tool: ParsedTool): Promise<ToolOutcome> {
  const { host } = ctx;

  switch (tool.name) {
    case "search_notes": {
      if (ctx.askBeforeRead) {
        const ok = await ask(ctx, {
          kind: "search",
          title: tool.query
            ? `Let the assistant search your notes for ${quote(tool.query)}?`
            : "Let the assistant list your note titles?",
          notices: tool.query
            ? [
                "To search by meaning, all your notes are read and their text is sent to Ollama on this computer. It's kept only in memory, and redone after you change a note.",
              ]
            : undefined,
        });
        if (!ok) return outcome("denied", "Search declined", DENIED);
      }
      const { hits, total, titlesOnly, semantic, missingModel } =
        await semanticSearch(host, ctx.provider, tool.query);
      const fallback = semantic
        ? ""
        : missingModel
          ? ` (keyword; run ollama pull ${EMBED_MODEL} for better search)`
          : " (keyword)";
      const label = tool.query
        ? `Searched for ${quote(tool.query)} · ${total} found${fallback}`
        : `Listed note titles · ${total}`;
      if (!hits.length) return outcome("done", label, "No notes matched.");

      const lines = hits.map((h, i) =>
        [
          `${i + 1}. id: ${h.id}`,
          `   title: ${h.title}`,
          h.path ? `   folder: ${h.path}` : "",
          h.snippet ? `   snippet: ${h.snippet}` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      );
      const more =
        total > hits.length ? `\n(${total - hits.length} more not shown)` : "";
      const note =
        titlesOnly && tool.query ? "\n(Only titles could be searched.)" : "";
      return outcome("done", label, `${lines.join("\n")}${more}${note}`, {
        matches: hits
          .filter((h) => h.snippet)
          .map((h) => ({ nodeId: h.id, title: h.title })),
      });
    }

    case "search_help": {
      // Public help text, not the user's notes, so there is nothing to ask about.
      let hits;
      try {
        hits = await searchHelp(ctx.provider, tool.query);
      } catch (error) {
        if (ctx.signal.aborted) throw new LlmError("aborted");
        return outcome(
          "error",
          isMissingModel(error)
            ? `Help search needs the search model: run ollama pull ${EMBED_MODEL}`
            : "Couldn't search the help pages",
          "Error: The help pages couldn't be searched right now. Tell the user you can't check them, and don't guess.",
        );
      }
      const label = `Looked up the help pages · ${hits.length} found`;
      if (!hits.length) {
        return outcome(
          "done",
          label,
          "No help entry matched. The help pages don't cover this, so say so.",
        );
      }
      const lines = hits.map(
        (h, i) => `${i + 1}. question: ${h.question}\n   answer: ${h.answer}`,
      );
      return outcome("done", label, lines.join("\n"));
    }

    case "read_note": {
      const file = findFile(host, tool.id);
      if (!file) {
        return errorOutcome(
          "Couldn't find that note",
          "No note has that id. Use search_notes to find ids.",
        );
      }
      const isOpenNote = file.node.fileId === host.openFileId();
      if (ctx.askBeforeRead && !isOpenNote) {
        const ok = await ask(ctx, {
          kind: "read",
          title: `Let the assistant read ${quote(file.node.title)}?`,
          location: file.path || undefined,
        });
        if (!ok)
          return outcome(
            "denied",
            `Read of ${quote(file.node.title)} declined`,
            DENIED,
          );
      }
      const markdown = await readMarkdown(host, file.node);
      const text = truncateForModel(markdown, Math.floor(ctx.numCtx * 0.3));
      return outcome(
        "done",
        `Read ${quote(file.node.title)}`,
        `title: ${file.node.title}\n\n${text || "(this note is empty)"}`,
        { source: { nodeId: file.node._id, title: file.node.title } },
      );
    }

    case "edit_note": {
      const file = findFile(host, tool.id);
      if (!file) {
        return errorOutcome(
          "Couldn't find that note",
          "No note has that id. Use search_notes to find ids.",
        );
      }
      const parsed = parseModelMarkdown(tool.markdown);
      if (!parsed.blocks.length) {
        return errorOutcome(
          "Edit not usable",
          "The markdown had nothing usable in it.",
        );
      }

      const prepared = await prepareEdit(
        host,
        file.node,
        tool.mode,
        parsed.blocks,
        parsed.markdown,
        ctx.waitMs,
      );
      const approved = await ask(ctx, {
        kind: "edit",
        title: `${tool.mode === "append" ? "Add to" : "Rewrite"} ${quote(file.node.title)}?`,
        summary: tool.summary,
        location: file.path || undefined,
        before: prepared.before,
        after: prepared.after,
        notices: notices(parsed.report),
      });
      if (!approved) {
        return outcome(
          "denied",
          `Edit to ${quote(file.node.title)} declined`,
          `The user denied this edit. ${DENIED}`,
        );
      }

      const result = await prepared.apply(ctx.signal);
      return result.ok
        ? outcome(
            "done",
            `Edited ${quote(file.node.title)}`,
            "The edit was applied.",
          )
        : outcome(
            "error",
            `Edit to ${quote(file.node.title)} not applied`,
            `Not applied: ${result.reason}`,
          );
    }

    case "create_note": {
      let folderTitle: string | null = null;
      if (tool.folderId) {
        const folder = findFolder(host, tool.folderId);
        if (!folder)
          return errorOutcome(
            "Couldn't find that folder",
            "No folder has that id. Leave folder_id out to use the top level.",
          );
        folderTitle = folder.title;
      }
      const parsed = parseModelMarkdown(tool.markdown);
      if (!parsed.blocks.length) {
        return errorOutcome(
          "Note not usable",
          "The markdown had nothing usable in it.",
        );
      }

      const approved = await ask(ctx, {
        kind: "create",
        title: `Create the note ${quote(tool.title)}?`,
        location: folderTitle
          ? `In the folder ${quote(folderTitle)}`
          : "At the top level",
        after: parsed.markdown,
        notices: notices(parsed.report),
      });
      if (!approved) {
        return outcome(
          "denied",
          `New note ${quote(tool.title)} declined`,
          `The user denied this. ${DENIED}`,
        );
      }

      const result = await createNote(
        host,
        tool.title,
        tool.folderId ?? null,
        parsed.blocks,
      );
      return result.ok
        ? outcome(
            "done",
            `Created ${quote(tool.title)}`,
            "The note was created.",
            { openNodeId: result.nodeId },
          )
        : outcome(
            "error",
            `Couldn't create ${quote(tool.title)}`,
            `Not created: ${result.reason}`,
          );
    }
  }
}
