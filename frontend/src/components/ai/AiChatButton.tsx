import { MessageSquare } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useAppStoreActions, useIsChatOpen } from "@/store/useAppStore";
import { useAiEnabled } from "@/store/useAiSettingsStore";

export default function AiChatButton() {
  const enabled = useAiEnabled();
  const open = useIsChatOpen();
  const { toggleChat } = useAppStoreActions();
  if (!enabled) return null;

  return (
    <Button
      variant="ghost"
      size="icon"
      className="size-8"
      aria-label="AI chat"
      aria-pressed={open}
      title="AI chat (runs on your computer)"
      onClick={toggleChat}
    >
      <MessageSquare className="size-4" />
    </Button>
  );
}
