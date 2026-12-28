import { useEffect, useRef } from "react";
import { X } from "lucide-react";

import { findNodeRecursive } from "@/lib/tree/treeHelpers";
import { useData } from "@/store/useDataStore";
import {
  useOpenTabs,
  useTreeUI,
  useTreeUIActions,
} from "@/store/useTreeUIStore";

const TabBar = () => {
  const openTabs = useOpenTabs();
  const { selectedFileId } = useTreeUI();
  const { selectNode, closeTabs } = useTreeUIActions();
  const { tree } = useData();
  const activeRef = useRef<HTMLDivElement>(null);

  // With many tabs open, keep the active one in view.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedFileId, openTabs.length]);

  return (
    <div
      role="tablist"
      className="themed-scrollbar flex overflow-x-auto border-b border-border/50"
    >
      {openTabs.map(({ nodeId, fileId }) => {
        const node = findNodeRecursive(tree, nodeId);
        if (!node) return null;
        const isActive = fileId === selectedFileId;

        return (
          <div
            key={nodeId}
            ref={isActive ? activeRef : undefined}
            className={`flex shrink-0 items-center gap-1 border-r border-border/50 pr-1 ${
              isActive
                ? "bg-accent/50"
                : "text-muted-foreground hover:bg-accent/30"
            }`}
            // Middle click closes, as in a browser.
            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
            onAuxClick={(e) => e.button === 1 && closeTabs([nodeId], tree)}
          >
            <button
              type="button"
              role="tab"
              aria-selected={isActive}
              className="max-w-40 truncate py-1.5 pl-3 text-xs"
              onClick={() => selectNode(node)}
            >
              {node.title}
            </button>
            <button
              type="button"
              aria-label={`Close ${node.title}`}
              className="rounded p-0.5 hover:bg-accent"
              onClick={() => closeTabs([nodeId], tree)}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

export default TabBar;
