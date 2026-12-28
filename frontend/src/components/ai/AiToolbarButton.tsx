import { lazy, Suspense, useState } from "react";
import type { Editor } from "@tiptap/core";
import { Sparkles } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Divider } from "@/components/Editor/toolbar/ToolBarPrimitives";
import { cn } from "@/lib/utils";
import { PRESETS, type PresetId } from "@/lib/ai/presets";
import { useAiEnabled } from "@/store/useAiSettingsStore";

// The dialog (and everything it pulls in) is only downloaded once someone
// actually starts an AI action.
const AiResultDialog = lazy(() => import("./AiResultDialog"));

interface AiToolbarButtonProps {
  editor: Editor;
}

export default function AiToolbarButton({ editor }: AiToolbarButtonProps) {
  const enabled = useAiEnabled();
  const [preset, setPreset] = useState<PresetId | null>(null);

  if (!enabled) return null;

  const rewrites = PRESETS.filter((p) => p.kind === "rewrite");

  return (
    <>
      <Divider />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            aria-label="AI actions"
            title="AI actions (runs on your computer)"
            className={cn(
              "flex items-center gap-1 px-2 py-1.5 rounded-md transition-colors",
              "text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted",
            )}
          >
            <Sparkles size={15} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-auto min-w-[180px] p-1">
          <DropdownMenuItem
            className="text-xs cursor-pointer"
            onSelect={() => setPreset("summarize")}
          >
            Summarize
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {rewrites.map((p) => (
            <DropdownMenuItem
              key={p.id}
              className="text-xs cursor-pointer"
              onSelect={() => setPreset(p.id)}
            >
              {p.label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="text-xs cursor-pointer"
            onSelect={() => setPreset("custom")}
          >
            Custom instruction…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {preset && (
        <Suspense fallback={null}>
          <AiResultDialog
            editor={editor}
            preset={preset}
            onClose={() => setPreset(null)}
          />
        </Suspense>
      )}
    </>
  );
}
