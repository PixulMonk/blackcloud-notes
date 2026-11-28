import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Copy, Send, Square, Trash2, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { ChatTurn } from "@/lib/ai/chat";
import { sendChatMessage, stopChat } from "@/lib/ai/chatRunner";
import { checkEndpoint } from "@/lib/ai/endpoint";
import { useAppStoreActions } from "@/store/useAppStore";
import { useAiSettings } from "@/store/useAiSettingsStore";
import {
  useAiActions,
  useChatBusy,
  useChatMessages,
  useChatNotice,
  useIncludeNote,
} from "@/store/useAiStore";
import { useEditorRefStore } from "@/store/useEditorRefStore";
import RichText from "./RichText";

function Turn({ turn }: { turn: ChatTurn }) {
  if (turn.role === "user") {
    return (
      <div className="ml-8 self-end rounded-lg bg-primary/10 px-3 py-2 text-sm whitespace-pre-wrap break-words">
        {turn.content}
      </div>
    );
  }

  const thinkingOnly = turn.pending && !turn.content && !!turn.thinking;

  return (
    <div className="mr-4 space-y-2">
      {turn.thinking && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">
            {thinkingOnly ? "Thinking…" : "Show the model's reasoning"}
          </summary>
          <pre className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap break-words font-sans">
            {turn.thinking}
          </pre>
        </details>
      )}

      {turn.pending && !turn.content && !turn.thinking && (
        <p className="text-xs text-muted-foreground">Working…</p>
      )}

      {/* While streaming, plain text; formatted once the reply is complete. */}
      {turn.content &&
        (turn.pending ? (
          <p className="whitespace-pre-wrap break-words text-sm">
            {turn.content}
          </p>
        ) : (
          <RichText markdown={turn.content} />
        ))}

      {turn.stopped && (
        <p className="text-xs text-muted-foreground">Stopped.</p>
      )}
      {turn.error && (
        <p className="text-xs text-destructive" role="alert">
          {turn.error}
        </p>
      )}

      {!turn.pending && turn.content && (
        <button
          type="button"
          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(turn.content);
              toast.success("Copied.");
            } catch {
              toast.error("Couldn't copy.");
            }
          }}
        >
          <Copy className="size-3" /> Copy
        </button>
      )}
    </div>
  );
}

export default function AiChatPanel() {
  const settings = useAiSettings();
  const messages = useChatMessages();
  const busy = useChatBusy();
  const notice = useChatNotice();
  const includeNote = useIncludeNote();
  const { setIncludeNote, clear } = useAiActions();
  const { closeChat, openSettings } = useAppStoreActions();
  const editor = useEditorRefStore((s) => s.editor);

  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  const endpoint = checkEndpoint(settings.endpoint);
  const host = endpoint.ok ? endpoint.url.host : settings.endpoint;
  const remote = endpoint.ok && !endpoint.loopback;

  // Closing the panel stops anything still being written.
  useEffect(() => () => stopChat(), []);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages, notice]);

  const send = () => {
    if (!draft.trim() || busy || !settings.model) return;
    void sendChatMessage({
      text: draft,
      settings,
      editor,
      includeNote: includeNote && !!editor,
      // Clear the box right away, not when the reply finishes.
      onAccepted: () => setDraft(""),
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      send();
    }
  };

  return (
    <>
      <header className="flex items-center gap-2 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">Chat</h2>
          <p className="truncate text-xs text-muted-foreground">
            {settings.model || "No model chosen"}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label="Clear chat"
          title="Clear chat"
          disabled={messages.length === 0}
          onClick={clear}
        >
          <Trash2 className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label="Close chat"
          onClick={closeChat}
        >
          <X className="size-4" />
        </Button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <div className="space-y-2 text-xs text-muted-foreground">
            <p>
              Ask anything. Your messages go to Ollama at {host}
              {remote ? "" : " on this computer"}, not to BlackCloud's servers.
            </p>
            <p>
              Nothing is saved. This chat is cleared when you lock your vault,
              log out, or turn AI off.
            </p>
          </div>
        )}

        {remote && (
          <p className="text-xs text-amber-600">
            {host} isn't on this computer. Your messages would travel over the
            network to it.
          </p>
        )}

        {!settings.model && (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Choose a model to start.
            </p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => openSettings("advanced")}
            >
              Open settings
            </Button>
          </div>
        )}

        {messages.map((turn) => (
          <Turn key={turn.id} turn={turn} />
        ))}
        <div ref={endRef} />
      </div>

      <footer className="space-y-2 border-t px-4 py-3">
        {notice && (
          <p className="text-xs text-amber-600" role="status">
            {notice}
          </p>
        )}

        <div className="flex items-center gap-2">
          <Switch
            id="chat-include-note"
            size="sm"
            checked={includeNote && !!editor}
            disabled={!editor}
            onCheckedChange={setIncludeNote}
          />
          <Label htmlFor="chat-include-note" className="text-xs">
            Include the open note (or your selection)
          </Label>
        </div>

        <div className="flex items-end gap-2">
          <Textarea
            aria-label="Message"
            rows={2}
            className="min-h-0 resize-none"
            placeholder={settings.model ? "Message…" : "Choose a model first"}
            value={draft}
            disabled={!settings.model}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {busy ? (
            <Button
              size="icon"
              variant="outline"
              aria-label="Stop"
              onClick={stopChat}
            >
              <Square className="size-4" />
            </Button>
          ) : (
            <Button
              size="icon"
              aria-label="Send"
              disabled={!draft.trim() || !settings.model}
              onClick={send}
            >
              <Send className="size-4" />
            </Button>
          )}
        </div>
      </footer>
    </>
  );
}
