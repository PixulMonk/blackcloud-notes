import { lazy, Suspense } from "react";

import { useIsChatOpen } from "@/store/useAppStore";
import { useAiEnabled } from "@/store/useAiSettingsStore";

// The chat itself is only downloaded the first time it's opened.
const AiChatPanel = lazy(() => import("./AiChatPanel"));

// A panel docked beside the note rather than a pop-up, so the note stays
// visible and editable while you chat. On wide screens it is fixed to the
// window, so it stays in view when the page scrolls, and an empty spacer of the
// same width keeps the note area from sitting underneath it.
export default function AiChatDock() {
  const open = useIsChatOpen();
  const enabled = useAiEnabled();
  if (!open || !enabled) return null;

  return (
    <>
      <div aria-hidden className="hidden w-96 shrink-0 md:block" />
      <aside
        aria-label="AI chat"
        className="fixed inset-0 z-40 flex h-screen flex-col border-l bg-background md:inset-auto md:top-0 md:right-0 md:w-96"
      >
        <Suspense fallback={null}>
          <AiChatPanel />
        </Suspense>
      </aside>
    </>
  );
}
