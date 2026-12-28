import type { Editor } from "@tiptap/core";

import { ActionBlockedError, makeNonce } from "@/lib/ai/actions";
import {
  buildChatMessages,
  type ChatTurn,
  type NoteContext,
} from "@/lib/ai/chat";
import { LlmError } from "@/lib/ai/errors";
import { resolveScope, scopeToMarkdown } from "@/lib/ai/markdown";
import { collectAnswer } from "@/lib/ai/stream";
import { runToolLoop, type LoopUi } from "@/lib/ai/tools/loop";
import type { NoteHost, ToolMode, ToolOutcome } from "@/lib/ai/tools/types";
import type { LlmProvider } from "@/lib/ai/provider/types";
import { getAiActions, useAiStore } from "@/store/useAiStore";
import type { AiSettings } from "@/types/ai.types";

export interface SendOptions {
  text: string;
  settings: AiSettings;
  // The open note, if any, and whether the user asked to share it.
  editor: Editor | null;
  includeNote: boolean;
  // Let the model use tools. "help" is only the lookup of BlackCloud's help
  // pages; "all" adds searching, reading, editing and creating notes (each
  // write still needs the user's approval). The caller has checked that the
  // model supports tools.
  tools?: ToolMode;
  // Called as soon as the message has been added to the conversation, before
  // the reply arrives, so the caller can clear its input box.
  onAccepted?: () => void;
  // Lets tests supply these; the app creates them from the settings.
  provider?: LlmProvider;
  host?: NoteHost;
}

const newId = () => crypto.randomUUID();

// Which request currently owns the "busy" state, so a request that was
// cancelled can't switch off a newer one's.
let activeRun: symbol | null = null;

function noteContextFor(editor: Editor | null): NoteContext | undefined {
  if (!editor || editor.isDestroyed) return undefined;
  const scope = resolveScope(editor);
  const markdown = scopeToMarkdown(editor, scope);
  if (!markdown) return undefined;
  return { markdown, scope: scope.whole ? "note" : "selection" };
}

const RUNNING_LABELS: Record<string, string> = {
  search_notes: "Searching your notes…",
  search_help: "Checking the help pages…",
  read_note: "Reading a note…",
  edit_note: "Preparing an edit…",
  create_note: "Preparing a new note…",
};

function makeLoopUi(): LoopUi {
  const actions = getAiActions();
  const names = new Map<string, string>();

  return {
    startReply() {
      const id = newId();
      actions.addTurn({ id, role: "assistant", content: "", pending: true });
      return id;
    },
    updateReply: (id, patch) => actions.updateTurn(id, patch),
    removeReply: (id) => actions.removeTurn(id),
    startActivity(name) {
      const id = newId();
      names.set(id, name);
      actions.addTurn({
        id,
        role: "tool",
        content: "",
        tool: {
          name,
          status: "running",
          label: RUNNING_LABELS[name] ?? "Working…",
        },
      });
      return id;
    },
    finishActivity(id, outcome: ToolOutcome) {
      actions.updateTurn(id, {
        tool: {
          name: names.get(id) ?? "tool",
          status: outcome.status,
          label: outcome.label,
          openNodeId: outcome.openNodeId,
        },
      });
    },
    addSources: (sources, unread) =>
      actions.addTurn({
        id: newId(),
        role: "assistant",
        content: "",
        sources,
        unread,
      }),
    // Fixed text written by the app, never by the model.
    say: (content) =>
      actions.addTurn({ id: newId(), role: "assistant", content }),
  };
}

// After a stop or a failure, nothing may be left looking "in progress".
function settleUnfinished(error?: string) {
  const actions = getAiActions();
  const turns = useAiStore.getState().messages;
  let errorPlaced = false;

  for (const turn of turns) {
    if (turn.role === "tool" && turn.tool?.status === "running") {
      actions.updateTurn(turn.id, {
        tool: { ...turn.tool, status: "error", label: "Stopped" },
      });
    } else if (turn.role === "assistant" && turn.pending) {
      if (error && !errorPlaced) {
        // The first unfinished reply carries the error message.
        actions.updateTurn(turn.id, { pending: false, error });
        errorPlaced = true;
      } else {
        actions.updateTurn(turn.id, { pending: false, stopped: !error });
      }
    }
  }
  if (error && !errorPlaced) {
    actions.addTurn({ id: newId(), role: "assistant", content: "", error });
  }
}

// Sends one message and streams the reply into the store. Resolves when the
// reply is complete, stopped, or failed; it never throws. Returns false if the
// message couldn't be sent at all (nothing was added to the conversation).
export async function sendChatMessage(options: SendOptions): Promise<boolean> {
  const { text, settings, editor, includeNote } = options;
  const actions = getAiActions();
  const state = useAiStore.getState();
  const trimmed = text.trim();
  if (!trimmed || state.busy) return false;

  const userTurn: ChatTurn = { id: newId(), role: "user", content: trimmed };
  const toolsNonce = options.tools ? makeNonce("") : undefined;

  // Work out what to send before changing anything, so a message that can't
  // be sent leaves the conversation as it was.
  let built;
  try {
    built = buildChatMessages({
      history: [...state.messages, userTurn],
      note: includeNote ? noteContextFor(editor) : undefined,
      numCtx: settings.numCtx,
      toolsNonce,
      toolsMode: options.tools,
    });
  } catch (error) {
    actions.setNotice(
      error instanceof ActionBlockedError
        ? error.message
        : "Couldn't prepare that message.",
    );
    return false;
  }

  const controller = new AbortController();
  const { signal } = controller;
  const untrack = actions.track(controller);
  const token = Symbol("chat run");
  activeRun = token;

  actions.addTurn(userTurn);
  // Without tools there is exactly one reply, so its place is held now. With
  // tools the loop adds a reply for each step.
  const replyTurn: ChatTurn = {
    id: newId(),
    role: "assistant",
    content: "",
    pending: true,
  };
  if (!options.tools) actions.addTurn(replyTurn);
  actions.setBusy(true);
  options.onAccepted?.();
  actions.setNotice(
    built.dropped
      ? "This conversation is long, so the oldest messages were left out of what the model sees."
      : null,
  );

  try {
    let provider = options.provider;
    if (!provider) {
      const { createOllamaProvider } = await import("@/lib/ai/provider/ollama");
      if (signal.aborted) throw new LlmError("aborted");
      provider = createOllamaProvider(settings.endpoint);
    }

    if (options.tools && toolsNonce) {
      let host = options.host;
      if (!host) {
        const { createAppNoteHost } = await import("@/lib/ai/tools/appHost");
        host = createAppNoteHost();
      }
      if (signal.aborted) throw new LlmError("aborted");

      await runToolLoop({
        provider,
        model: settings.model,
        numCtx: settings.numCtx,
        messages: built.messages,
        nonce: toolsNonce,
        ctx: {
          host,
          provider,
          mode: options.tools,
          askBeforeRead: settings.askBeforeRead,
          numCtx: settings.numCtx,
          signal,
          approve: (draft) => actions.requestApproval(draft, signal),
        },
        ui: makeLoopUi(),
        signal,
      });
      return true;
    }

    const result = await collectAnswer(
      provider,
      {
        model: settings.model,
        numCtx: settings.numCtx,
        messages: built.messages,
        signal,
      },
      (delta) => {
        if (!signal.aborted) actions.updateTurn(replyTurn.id, delta);
      },
    );
    // Stopped just as the reply finished: treat it as stopped, not done.
    if (signal.aborted) throw new LlmError("aborted");

    if (!result.content) throw new LlmError("empty_reply");
    actions.updateTurn(replyTurn.id, {
      content: result.content,
      thinking: result.thinking || undefined,
      pending: false,
    });
  } catch (error) {
    if (signal.aborted) {
      // Stopped by the user (what has arrived stays) or wiped (the turns are
      // gone, so this does nothing).
      settleUnfinished();
    } else {
      // Fixed strings only; never anything from a response.
      settleUnfinished(
        error instanceof LlmError
          ? error.message
          : "Something went wrong reading the reply.",
      );
    }
  } finally {
    untrack();
    if (activeRun === token) {
      activeRun = null;
      actions.setBusy(false);
    }
  }
  return true;
}

export const stopChat = () => getAiActions().abortAll();
