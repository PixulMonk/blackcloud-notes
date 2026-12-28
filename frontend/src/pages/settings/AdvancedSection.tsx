import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { confirm } from "@/components/dialog/ConfirmDialog";
import { listChatModels } from "@/lib/ai/capabilities";
import { checkEndpoint } from "@/lib/ai/endpoint";
import {
  describeDiagnosis,
  type DiagnosticMessage,
} from "@/lib/ai/diagnosticCopy";
import type { ModelInfo, ModelSummary } from "@/lib/ai/provider/types";
import {
  MIN_NUM_CTX,
  useAiSettings,
  useAiSettingsActions,
} from "@/store/useAiSettingsStore";

const FALLBACK_MAX_CTX = 131072;

const toneClass: Record<DiagnosticMessage["tone"], string> = {
  success: "border-emerald-600/30 text-emerald-600",
  warning: "border-amber-500/40 text-amber-600",
  error: "border-destructive/30 text-destructive",
};

export default function AdvancedSection() {
  const settings = useAiSettings();
  const { update } = useAiSettingsActions();

  const [endpointDraft, setEndpointDraft] = useState(settings.endpoint);
  const [numCtxDraft, setNumCtxDraft] = useState(String(settings.numCtx));
  const [testing, setTesting] = useState(false);
  const [diagnosis, setDiagnosis] = useState<DiagnosticMessage | null>(null);
  const [models, setModels] = useState<ModelSummary[]>([]);
  const [modelInfo, setModelInfo] = useState<ModelInfo | null>(null);
  const testRun = useRef(0);

  const endpointCheck = checkEndpoint(endpointDraft);
  const nonLoopback = endpointCheck.ok && !endpointCheck.loopback;
  const maxCtx = modelInfo?.contextLength ?? FALLBACK_MAX_CTX;

  // Load the selected model's capabilities once we're connected.
  useEffect(() => {
    if (!models.length || !settings.model) {
      setModelInfo(null);
      return;
    }
    const controller = new AbortController();
    (async () => {
      try {
        const { createOllamaProvider } =
          await import("@/lib/ai/provider/ollama");
        const info = await createOllamaProvider(settings.endpoint).showModel(
          settings.model,
          controller.signal,
        );
        setModelInfo(info);
      } catch {
        setModelInfo(null);
      }
    })();
    return () => controller.abort();
  }, [models, settings.model, settings.endpoint]);

  const handleToggle = async (next: boolean) => {
    if (next && !settings.disclosureAccepted) {
      const ok = await confirm({
        title: "Use AI on this device",
        message:
          "When you use an AI feature, the text you choose (a selection, a whole note, or your chat) is sent to Ollama at the address below, unencrypted. With the default address that's a program on this computer, and BlackCloud's servers never receive it. Anything on your computer that can read Ollama's traffic or logs could see it. The AI models are made by other companies, not BlackCloud, and you download them separately.",
        yesText: "Turn on",
        noText: "Cancel",
      });
      if (!ok) return;
      update({ enabled: true, disclosureAccepted: true });
      return;
    }
    update({ enabled: next });
  };

  const saveEndpoint = () => {
    if (!endpointCheck.ok) return;
    const normalized = endpointCheck.origin;
    setEndpointDraft(normalized);
    if (normalized !== settings.endpoint) {
      update({ endpoint: normalized, model: "" });
      setModels([]);
      setModelInfo(null);
      setDiagnosis(null);
    }
  };

  const handleTest = async () => {
    if (!endpointCheck.ok) {
      setDiagnosis(describeDiagnosis({ status: "invalid_url" }));
      return;
    }
    // saveEndpoint clears the model when the address changes, so compare
    // against the model we'll actually be left with.
    const currentModel =
      endpointCheck.origin === settings.endpoint ? settings.model : "";
    saveEndpoint();
    const run = ++testRun.current;
    setTesting(true);
    setDiagnosis(null);
    try {
      const { diagnoseConnection, createOllamaProvider } =
        await import("@/lib/ai/provider/ollama");
      const result = await diagnoseConnection(endpointCheck.origin);
      if (run !== testRun.current) return;
      setDiagnosis(describeDiagnosis(result));

      if (result.status === "ok") {
        const list = await listChatModels(
          createOllamaProvider(endpointCheck.origin),
          endpointCheck.origin,
        );
        if (run !== testRun.current) return;
        setModels(list);
        if (list.length === 0) {
          setDiagnosis({
            tone: "warning",
            title: "Connected, but no models are installed",
            detail:
              "Download one with `ollama pull llama3.2`, then test again. The Help & Support page has more.",
          });
        } else if (!list.some((m) => m.name === currentModel)) {
          update({ model: list[0].name });
        }
      } else {
        setModels([]);
      }
    } catch {
      if (run === testRun.current) {
        setDiagnosis(describeDiagnosis({ status: "unreachable" }));
        setModels([]);
      }
    } finally {
      if (run === testRun.current) setTesting(false);
    }
  };

  const saveNumCtx = () => {
    const parsed = Math.round(Number(numCtxDraft));
    const clamped = Number.isFinite(parsed)
      ? Math.min(Math.max(parsed, MIN_NUM_CTX), maxCtx)
      : settings.numCtx;
    setNumCtxDraft(String(clamped));
    if (clamped !== settings.numCtx) update({ numCtx: clamped });
  };

  const modelOptions = models.length
    ? models
    : settings.model
      ? [{ name: settings.model } as ModelSummary]
      : [];

  return (
    <div className="flex flex-col h-full">
      <h2 className="mb-6 text-sm font-semibold">Advanced</h2>

      <div className="flex flex-col divide-y divide-border">
        <div className="flex items-center justify-between gap-6 py-4">
          <div>
            <Label htmlFor="ai-enabled">AI features (Ollama)</Label>
            <p className="text-xs text-muted-foreground mt-1">
              Summarize, rewrite, and chat using a model that runs on your own
              computer. Off by default. Needs Ollama on this computer, so it
              isn't available on phones or tablets.
            </p>
          </div>
          <Switch
            id="ai-enabled"
            checked={settings.enabled}
            onCheckedChange={handleToggle}
          />
        </div>

        {settings.enabled && (
          <>
            <div className="py-4 space-y-3">
              <div>
                <Label htmlFor="ai-endpoint">Ollama address</Label>
                <p className="text-xs text-muted-foreground mt-1">
                  Where Ollama is running. The default is this computer.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  id="ai-endpoint"
                  value={endpointDraft}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(e) => setEndpointDraft(e.target.value)}
                  onBlur={saveEndpoint}
                  aria-invalid={!endpointCheck.ok}
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleTest}
                  disabled={testing}
                >
                  {testing ? "Testing…" : "Test connection"}
                </Button>
              </div>

              {nonLoopback && (
                <p className="text-xs text-amber-600">
                  This address isn't on this computer. Your note text would
                  travel over the network to it, and this site's security
                  settings block it.
                </p>
              )}

              {diagnosis && (
                <div
                  role="status"
                  className={`rounded-md border px-3 py-2 ${toneClass[diagnosis.tone]}`}
                >
                  <p className="text-xs font-medium">{diagnosis.title}</p>
                  <p className="text-xs mt-1 opacity-90">{diagnosis.detail}</p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-6 py-4">
              <div>
                <Label>Model</Label>
                <p className="text-xs text-muted-foreground mt-1">
                  {models.length
                    ? "Choose which installed model to use."
                    : "Run Test connection to load your installed models."}
                </p>
                {modelInfo && modelInfo.capabilities.length > 0 && (
                  <div className="flex gap-1 mt-2">
                    {modelInfo.capabilities
                      .filter((c) => c === "tools" || c === "thinking")
                      .map((c) => (
                        <Badge
                          key={c}
                          variant="secondary"
                          className="text-[10px]"
                        >
                          {c}
                        </Badge>
                      ))}
                  </div>
                )}
              </div>
              <Select
                value={settings.model || undefined}
                onValueChange={(value) => update({ model: value })}
                disabled={modelOptions.length === 0}
              >
                <SelectTrigger className="w-[220px]">
                  <SelectValue placeholder="No model selected" />
                </SelectTrigger>
                <SelectContent>
                  {modelOptions.map((m) => (
                    <SelectItem key={m.name} value={m.name}>
                      {m.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center justify-between gap-6 py-4">
              <div>
                <Label htmlFor="ai-num-ctx">Context size (tokens)</Label>
                <p className="text-xs text-muted-foreground mt-1">
                  How much text the model can read at once. Bigger uses more
                  memory. Between {MIN_NUM_CTX.toLocaleString()} and{" "}
                  {maxCtx.toLocaleString()}.
                </p>
              </div>
              <Input
                id="ai-num-ctx"
                type="number"
                className="w-28"
                min={MIN_NUM_CTX}
                max={maxCtx}
                step={1024}
                value={numCtxDraft}
                onChange={(e) => setNumCtxDraft(e.target.value)}
                onBlur={saveNumCtx}
              />
            </div>

            <div className="flex items-center justify-between gap-6 py-4">
              <div>
                <Label htmlFor="ai-ask-read">
                  Ask before AI reads your notes
                </Label>
                <p className="text-xs text-muted-foreground mt-1">
                  When the assistant wants to look at a note you haven't
                  selected, ask first. Off by default; every read is shown in
                  the chat either way.
                </p>
              </div>
              <Switch
                id="ai-ask-read"
                checked={settings.askBeforeRead}
                onCheckedChange={(v) => update({ askBeforeRead: v })}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
