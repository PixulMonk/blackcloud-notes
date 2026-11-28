import { lazy, Suspense } from "react";

import { useIsChatOpen } from "@/store/useAppStore";
import { useAiEnabled } from "@/store/useAiSettingsStore";

// The chat itself is only downloaded the first time it's opened.
const AiChatPanel = lazy(() => import("./AiChatPanel"));

// A panel docked beside the note rather than a pop-up, so the note stays
// visible and editable while you chat.
export default function AiChatDock() {
  const open = useIsChatOpen();
  const enabled = useAiEnabled();
  if (!open || !enabled) return null;

  return (
    <aside
      aria-label="AI chat"
      className="fixed inset-0 z-40 flex h-screen flex-col border-l bg-background md:static md:inset-auto md:w-96 md:shrink-0"
    >
      <Suspense fallback={null}>
        <AiChatPanel />
      </Suspense>
    </aside>
  );
}
