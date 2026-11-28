import type { Editor } from "@tiptap/core";

import { ActionBlockedError } from "@/lib/ai/actions";
import {
  buildChatMessages,
  type ChatTurn,
  type NoteContext,
} from "@/lib/ai/chat";
import { LlmError } from "@/lib/ai/errors";
import { resolveScope, scopeToMarkdown } from "@/lib/ai/markdown";
import { collectReply } from "@/lib/ai/stream";
import type { LlmProvider } from "@/lib/ai/provider/types";
import { getAiActions, useAiStore } from "@/store/useAiStore";
import type { AiSettings } from "@/types/ai.types";

export interface SendOptions {
  text: string;
  settings: AiSettings;
  // The open note, if any, and whether the user asked to share it.
  editor: Editor | null;
  includeNote: boolean;
  // Called as soon as the message has been added to the conversation, before
  // the reply arrives, so the caller can clear its input box.
  onAccepted?: () => void;
  // Lets tests supply a provider; the app creates one from the settings.
  provider?: LlmProvider;
}

const newId = () => crypto.randomUUID();

function noteContextFor(editor: Editor | null): NoteContext | undefined {
  if (!editor || editor.isDestroyed) return undefined;
  const scope = resolveScope(editor);
  const markdown = scopeToMarkdown(editor, scope);
  if (!markdown) return undefined;
  return { markdown, scope: scope.whole ? "note" : "selection" };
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
  const replyTurn: ChatTurn = {
    id: newId(),
    role: "assistant",
    content: "",
    pending: true,
  };

  // Work out what to send before changing anything, so a message that can't
  // be sent leaves the conversation as it was.
  let built;
  try {
    built = buildChatMessages({
      history: [...state.messages, userTurn],
      note: includeNote ? noteContextFor(editor) : undefined,
      numCtx: settings.numCtx,
    });
  } catch (error) {
    actions.setNotice(
      error instanceof ActionBlockedError
        ? error.message
        : "Couldn't prepare that message.",
    );
    return false;
  }

  actions.addTurn(userTurn);
  actions.addTurn(replyTurn);
  actions.setBusy(true);
  options.onAccepted?.();
  actions.setNotice(
    built.dropped
      ? "This conversation is long, so the oldest messages were left out of what the model sees."
      : null,
  );

  const controller = new AbortController();
  const { signal } = controller;
  const untrack = actions.track(controller);

  try {
    let provider = options.provider;
    if (!provider) {
      const { createOllamaProvider } = await import("@/lib/ai/provider/ollama");
      if (signal.aborted) throw new LlmError("aborted");
      provider = createOllamaProvider(settings.endpoint);
    }

    const result = await collectReply(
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

    if (!result.content) throw new LlmError("bad_response");
    actions.updateTurn(replyTurn.id, {
      content: result.content,
      thinking: result.thinking || undefined,
      pending: false,
    });
  } catch (error) {
    if (signal.aborted) {
      // Stopped by the user (the partial reply stays) or wiped (the turn is
      // gone, so this does nothing).
      actions.updateTurn(replyTurn.id, { pending: false, stopped: true });
    } else {
      actions.updateTurn(replyTurn.id, {
        pending: false,
        // Fixed strings only; never anything from a response.
        error:
          error instanceof LlmError
            ? error.message
            : "Something went wrong reading the reply.",
      });
    }
  } finally {
    untrack();
    // Don't undo a newer request's busy state if this one was superseded.
    if (!useAiStore.getState().messages.some((m) => m.pending)) {
      actions.setBusy(false);
    }
  }
  return true;
}

export const stopChat = () => getAiActions().abortAll();
