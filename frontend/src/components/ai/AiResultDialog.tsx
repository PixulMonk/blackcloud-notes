import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  ActionBlockedError,
  planAction,
  runAction,
  type Progress,
} from "@/lib/ai/actions";
import {
  applyInsertBelow,
  applyReplace,
  isStale,
  takeSnapshot,
} from "@/lib/ai/apply";
import { checkEndpoint } from "@/lib/ai/endpoint";
import { LlmError } from "@/lib/ai/errors";
import {
  parseModelMarkdown,
  resolveScope,
  scopeToMarkdown,
  type ParsedReply,
} from "@/lib/ai/markdown";
import {
  getPreset,
  MAX_CUSTOM_INSTRUCTION,
  type PresetId,
} from "@/lib/ai/presets";
import { hasRemovals, type SanitizeReport } from "@/lib/ai/sanitize";
import { useAppStoreActions } from "@/store/useAppStore";
import { useAiSettings } from "@/store/useAiSettingsStore";
import { useTreeUI } from "@/store/useTreeUIStore";

const DiffView = lazy(() => import("./DiffView"));

type Phase =
  | { name: "compose" }
  | { name: "blocked"; message: string; needsSettings?: boolean }
  | { name: "running" }
  | { name: "cancelled" }
  | { name: "error"; message: string }
  | { name: "done"; parsed: ParsedReply; thinking: string };

interface AiResultDialogProps {
  editor: Editor;
  preset: PresetId;
  onClose: () => void;
}

function describeRemovals(report: SanitizeReport): string {
  const parts: string[] = [];
  if (report.removedImages)
    parts.push(
      `${report.removedImages} image${report.removedImages > 1 ? "s" : ""}`,
    );
  if (report.removedLinks)
    parts.push(
      `${report.removedLinks} unsafe link${report.removedLinks > 1 ? "s" : ""}`,
    );
  if (report.removedOther) parts.push("some unsupported content");
  const removed = parts.length
    ? `Removed ${parts.join(", ")} from the reply for your safety.`
    : "";
  const cut = report.truncated
    ? " The reply was unusually long and was cut short."
    : "";
  return (removed + cut).trim();
}

export default function AiResultDialog({
  editor,
  preset,
  onClose,
}: AiResultDialogProps) {
  const settings = useAiSettings();
  const { selectedFileId } = useTreeUI();
  const { openSettings } = useAppStoreActions();
  const definition = getPreset(preset);
  const isCustom = preset === "custom";

  // Captured once, when the dialog opens: what we're working on and what the
  // note looked like, so the result can only be applied to the same text.
  const [target] = useState(() => {
    const scope = resolveScope(editor);
    return {
      scope,
      snapshot: takeSnapshot(editor, scope, selectedFileId),
      markdown: scopeToMarkdown(editor, scope),
    };
  });

  const blockedAtStart = useMemo<Phase | null>(() => {
    if (!target.markdown) {
      return {
        name: "blocked",
        message:
          "There's nothing to work on yet. Write something first, or select some text.",
      };
    }
    if (!settings.model) {
      return {
        name: "blocked",
        message: "Choose a model first.",
        needsSettings: true,
      };
    }
    return null;
  }, [target.markdown, settings.model]);

  const [phase, setPhase] = useState<Phase>(
    blockedAtStart ?? (isCustom ? { name: "compose" } : { name: "running" }),
  );
  const [progress, setProgress] = useState<Progress>({
    content: "",
    thinking: "",
  });
  const [customInstruction, setCustomInstruction] = useState("");
  const [view, setView] = useState<"changes" | "text">("changes");
  const abortRef = useRef<AbortController | null>(null);

  const endpoint = checkEndpoint(settings.endpoint);
  const host = endpoint.ok ? endpoint.url.host : settings.endpoint;
  const remote = endpoint.ok && !endpoint.loopback;

  const budget = useMemo(() => {
    try {
      return planAction(
        {
          preset,
          customInstruction: customInstruction || "x",
          markdown: target.markdown,
        },
        settings.numCtx,
      ).budget;
    } catch {
      return null;
    }
  }, [preset, customInstruction, target.markdown, settings.numCtx]);

  const start = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const { signal } = controller;

    setPhase({ name: "running" });
    setProgress({ content: "", thinking: "" });

    try {
      const { createOllamaProvider } = await import("@/lib/ai/provider/ollama");
      // A newer run, a cancel, or closing the dialog can happen during any
      // await below. Stop before sending anything if that's the case.
      if (signal.aborted) return;
      const provider = createOllamaProvider(settings.endpoint);

      let supportsThinking = false;
      try {
        const info = await provider.showModel(settings.model, signal);
        supportsThinking = info.capabilities.includes("thinking");
      } catch {
        // Capabilities are optional; carry on without them.
      }
      if (signal.aborted) return;

      const result = await runAction({
        provider,
        model: settings.model,
        numCtx: settings.numCtx,
        supportsThinking,
        input: { preset, customInstruction, markdown: target.markdown },
        signal,
        onProgress: (p) => {
          if (!signal.aborted) setProgress(p);
        },
      });
      if (signal.aborted) return;

      setPhase({
        name: "done",
        parsed: parseModelMarkdown(result.content),
        thinking: result.thinking,
      });
    } catch (error) {
      if (signal.aborted) return;
      // Messages come from fixed strings only; they never contain note text.
      const message =
        error instanceof LlmError || error instanceof ActionBlockedError
          ? error.message
          : "Something went wrong reading the reply.";
      setPhase({ name: "error", message });
    }
  };

  useEffect(() => {
    if (phase.name === "running") void start();
    return () => abortRef.current?.abort();
    // Runs once when the dialog opens; later runs are started by the buttons.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cancel = () => {
    abortRef.current?.abort();
    setPhase({ name: "cancelled" });
  };

  const close = () => {
    abortRef.current?.abort();
    onClose();
  };

  const stale =
    phase.name === "done" && isStale(editor, target.snapshot, selectedFileId);

  const accept = () => {
    if (phase.name !== "done") return;
    if (isStale(editor, target.snapshot, selectedFileId)) {
      toast.error("The note changed. Run it again.");
      return;
    }
    if (applyReplace(editor, target.snapshot, phase.parsed.blocks)) {
      toast.success("Applied. Press Ctrl+Z to undo.");
      onClose();
    } else {
      toast.error("There was nothing to apply.");
    }
  };

  const insertBelow = () => {
    if (phase.name !== "done") return;
    if (isStale(editor, target.snapshot, selectedFileId)) {
      toast.error("The note changed. Run it again.");
      return;
    }
    if (applyInsertBelow(editor, target.snapshot, phase.parsed.blocks)) {
      toast.success("Inserted. Press Ctrl+Z to undo.");
      onClose();
    }
  };

  const copy = async () => {
    if (phase.name !== "done") return;
    try {
      await navigator.clipboard.writeText(phase.parsed.markdown);
      toast.success("Copied.");
    } catch {
      toast.error("Couldn't copy.");
    }
  };

  const title = isCustom
    ? "Rewrite with your instruction"
    : (definition?.label ?? "AI");
  const isSummary = definition?.kind === "summarize";
  const showing = phase.name === "running" ? progress : null;

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {target.scope.whole ? "Whole note" : "Selected text"}. This text is
            sent to Ollama at {host}
            {remote ? "" : " on this computer"}; BlackCloud's servers never
            receive it.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-y-auto themed-scrollbar space-y-3">
          {remote && (
            <p className="text-xs text-amber-600">
              {host} isn't on this computer. Your text would travel over the
              network to it.
            </p>
          )}

          {phase.name === "compose" && (
            <div className="space-y-2">
              <Textarea
                autoFocus
                rows={3}
                maxLength={MAX_CUSTOM_INSTRUCTION}
                placeholder="For example: turn this into a checklist"
                value={customInstruction}
                onChange={(e) => setCustomInstruction(e.target.value)}
              />
            </div>
          )}

          {budget?.level === "warn" && phase.name !== "done" && (
            <p className="text-xs text-amber-600">
              This is close to the model's size limit (about{" "}
              {budget.tokens.toLocaleString()} tokens of{" "}
              {budget.available.toLocaleString()}). If it's cut off, select a
              smaller part or raise the context size in Settings.
            </p>
          )}
          {budget?.level === "chunked" && phase.name !== "done" && (
            <p className="text-xs text-muted-foreground">
              This note is long, so it will be summarized in {budget.parts}{" "}
              parts and then combined.
            </p>
          )}
          {budget?.level === "over" && phase.name !== "done" && (
            <p className="text-xs text-destructive">
              This is too long to rewrite at the current context size (about{" "}
              {budget.tokens.toLocaleString()} tokens). Select a smaller part,
              or raise the context size in Settings &gt; Advanced.
            </p>
          )}

          {phase.name === "blocked" && (
            <p className="text-sm text-muted-foreground">{phase.message}</p>
          )}

          {phase.name === "running" && (
            <div className="space-y-2" aria-live="polite">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                {showing?.part
                  ? `Summarizing part ${showing.part.index} of ${showing.part.total}…`
                  : showing?.thinking && !showing.content
                    ? "Thinking…"
                    : "Working…"}
              </div>
              {showing?.content && (
                <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed rounded-md border p-3 max-h-72 overflow-y-auto themed-scrollbar">
                  {showing.content}
                </pre>
              )}
            </div>
          )}

          {phase.name === "cancelled" && (
            <p className="text-sm text-muted-foreground">
              Cancelled. Your note wasn't changed.
            </p>
          )}

          {phase.name === "error" && (
            <p className="text-sm text-destructive" role="alert">
              {phase.message}
            </p>
          )}

          {phase.name === "done" && (
            <div className="space-y-3">
              {phase.parsed.markdown ? (
                <>
                  {!isSummary && (
                    <div className="flex gap-1" role="tablist">
                      {(["changes", "text"] as const).map((v) => (
                        <Button
                          key={v}
                          size="sm"
                          variant={view === v ? "secondary" : "ghost"}
                          role="tab"
                          aria-selected={view === v}
                          onClick={() => setView(v)}
                        >
                          {v === "changes" ? "Changes" : "New text"}
                        </Button>
                      ))}
                    </div>
                  )}
                  <div className="rounded-md border p-3 max-h-80 overflow-y-auto themed-scrollbar">
                    {!isSummary && view === "changes" ? (
                      <Suspense fallback={null}>
                        <DiffView
                          before={target.markdown}
                          after={phase.parsed.markdown}
                        />
                      </Suspense>
                    ) : (
                      <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed">
                        {phase.parsed.markdown}
                      </pre>
                    )}
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  The reply had nothing usable in it. Try again.
                </p>
              )}

              {hasRemovals(phase.parsed.report) && (
                <p className="text-xs text-amber-600">
                  {describeRemovals(phase.parsed.report)}
                </p>
              )}

              {phase.thinking && (
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer">
                    Show the model's reasoning
                  </summary>
                  <pre className="whitespace-pre-wrap break-words font-sans mt-2 max-h-40 overflow-y-auto themed-scrollbar">
                    {phase.thinking}
                  </pre>
                </details>
              )}

              {stale && (
                <p className="text-xs text-destructive">
                  The note changed since you started. Run it again to apply.
                </p>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          {phase.name === "compose" && (
            <>
              <Button variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button
                disabled={!customInstruction.trim() || budget?.level === "over"}
                onClick={() => void start()}
              >
                Run
              </Button>
            </>
          )}

          {phase.name === "running" && (
            <Button variant="outline" onClick={cancel}>
              Cancel
            </Button>
          )}

          {phase.name === "blocked" && (
            <>
              {phase.needsSettings && (
                <Button
                  variant="outline"
                  onClick={() => {
                    onClose();
                    openSettings("advanced");
                  }}
                >
                  Open settings
                </Button>
              )}
              <Button onClick={close}>Close</Button>
            </>
          )}

          {(phase.name === "cancelled" || phase.name === "error") && (
            <>
              <Button variant="outline" onClick={close}>
                Close
              </Button>
              <Button
                onClick={() =>
                  isCustom ? setPhase({ name: "compose" }) : void start()
                }
                disabled={budget?.level === "over"}
              >
                Try again
              </Button>
            </>
          )}

          {phase.name === "done" && (
            <>
              {isSummary ? (
                <>
                  <Button variant="outline" onClick={close}>
                    Close
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => void copy()}
                    disabled={!phase.parsed.markdown}
                  >
                    Copy
                  </Button>
                  <Button
                    onClick={insertBelow}
                    disabled={stale || !phase.parsed.blocks.length}
                  >
                    Insert below
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="outline" onClick={close}>
                    Reject
                  </Button>
                  <Button
                    onClick={accept}
                    disabled={stale || !phase.parsed.blocks.length}
                  >
                    Accept
                  </Button>
                </>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
