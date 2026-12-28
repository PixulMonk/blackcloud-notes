import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  AlertCircle,
  Ban,
  Check,
  Copy,
  Loader2,
  Send,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { ChatTurn } from "@/lib/ai/chat";
import { sendChatMessage, stopChat } from "@/lib/ai/chatRunner";
import { checkEndpoint } from "@/lib/ai/endpoint";
import { getModelInfo, supportsTools } from "@/lib/ai/capabilities";
import { useAppStoreActions } from "@/store/useAppStore";
import {
  useAiSettings,
  useAiSettingsActions,
} from "@/store/useAiSettingsStore";
import {
  useAiActions,
  useChatBusy,
  useChatMessages,
  useChatNotice,
  useIncludeNote,
  usePendingApproval,
} from "@/store/useAiStore";
import { useEditorRefStore } from "@/store/useEditorRefStore";
import RichText from "./RichText";
import ToolApprovalCard from "./ToolApprovalCard";

const ACTIVITY_ICON = {
  running: <Loader2 className="size-3 animate-spin" />,
  done: <Check className="size-3" />,
  denied: <Ban className="size-3" />,
  error: <AlertCircle className="size-3" />,
} as const;

function Turn({ turn }: { turn: ChatTurn }) {
  if (turn.role === "tool" && turn.tool) {
    const { status, label, openNodeId } = turn.tool;
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {ACTIVITY_ICON[status]}
        <span className="min-w-0 break-words">{label}</span>
        {openNodeId && (
          <button
            type="button"
            className="underline hover:text-foreground"
            onClick={async () => {
              const { createAppNoteHost } =
                await import("@/lib/ai/tools/appHost");
              createAppNoteHost().openNode(openNodeId);
            }}
          >
            Open
          </button>
        )}
      </div>
    );
  }

  if (turn.sources?.length) {
    return (
      <div className="mr-4 text-xs text-muted-foreground">
        <p className="mb-1">{turn.unread ? "Matching notes" : "Sources"}</p>
        <ul className="space-y-0.5">
          {turn.sources.map((source) => (
            <li key={source.nodeId}>
              <button
                type="button"
                className="text-left underline hover:text-foreground break-words"
                onClick={async () => {
                  const { createAppNoteHost } =
                    await import("@/lib/ai/tools/appHost");
                  createAppNoteHost().openNode(source.nodeId);
                }}
              >
                {source.title}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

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
          <pre className="mt-2 max-h-40 overflow-y-auto themed-scrollbar whitespace-pre-wrap break-words font-sans">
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
  const { useTools } = settings;
  const approval = usePendingApproval();
  const { update } = useAiSettingsActions();
  const { setIncludeNote, resolveApproval, clear } = useAiActions();
  const { closeChat, openSettings, setActiveView } = useAppStoreActions();
  const editor = useEditorRefStore((s) => s.editor);

  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  const endpoint = checkEndpoint(settings.endpoint);
  const host = endpoint.ok ? endpoint.url.host : settings.endpoint;
  const remote = endpoint.ok && !endpoint.loopback;

  // Tools are offered only for models that say they support them. This asks
  // Ollama about the model; it sends no note text.
  const [toolsInfo, setToolsInfo] = useState<"unknown" | "yes" | "no">(
    "unknown",
  );
  const toolsAvailable = toolsInfo === "yes";
  useEffect(() => {
    let current = true;
    setToolsInfo("unknown");
    if (!settings.model || !checkEndpoint(settings.endpoint).ok) return;
    (async () => {
      try {
        const { createOllamaProvider } =
          await import("@/lib/ai/provider/ollama");
        const info = await getModelInfo(
          createOllamaProvider(settings.endpoint),
          settings.endpoint,
          settings.model,
        );
        if (current) setToolsInfo(supportsTools(info) ? "yes" : "no");
      } catch {
        // Unknown capabilities: leave tools off.
      }
    })();
    return () => {
      current = false;
    };
  }, [settings.endpoint, settings.model]);

  // Closing the panel stops anything still being written.
  useEffect(() => () => stopChat(), []);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages, notice, approval]);

  const send = () => {
    if (!draft.trim() || busy || !settings.model) return;
    void sendChatMessage({
      text: draft,
      settings,
      editor,
      includeNote: includeNote && !!editor,
      // Without the notes switch, the model can still look up the help pages.
      tools: toolsAvailable ? (useTools ? "all" : "help") : undefined,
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

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto themed-scrollbar px-4 py-4">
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
        {approval && (
          <ToolApprovalCard
            key={approval.id}
            request={approval}
            onDecide={(approved) => resolveApproval(approval.id, approved)}
          />
        )}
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

        {toolsInfo === "no" && (
          <p className="text-xs text-muted-foreground">
            This model can chat, but it can't look things up. For questions
            about BlackCloud, see{" "}
            <button
              type="button"
              className="underline hover:text-foreground"
              onClick={() => {
                setActiveView({ type: "support" });
                closeChat();
              }}
            >
              Help &amp; Support
            </button>
            .
          </p>
        )}

        {toolsAvailable && (
          <div className="flex items-center gap-2">
            <Switch
              id="chat-use-tools"
              size="sm"
              checked={useTools}
              onCheckedChange={(on) => update({ useTools: on })}
            />
            <Label htmlFor="chat-use-tools" className="text-xs">
              Let the assistant search and edit my notes
            </Label>
          </div>
        )}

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
        <p className="text-center text-[11px] text-muted-foreground">
          AI can make mistakes. Check important information.
        </p>
      </footer>
    </>
  );
}
