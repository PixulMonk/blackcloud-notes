import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";

import { findNodeRecursive } from "@/lib/tree/treeHelpers";
import { useData } from "@/store/useDataStore";
import {
  useOpenTabs,
  useTreeUI,
  useTreeUIActions,
} from "@/store/useTreeUIStore";

// Each note remounts the editor and this bar with it, so the scroll position is
// kept here. Without it the row would jump on every switch.
let lastScrollLeft = 0;

const FADE_WIDTH = "2rem";

const TabBar = () => {
  const openTabs = useOpenTabs();
  const { selectedFileId } = useTreeUI();
  const { selectNode, closeTabs } = useTreeUIActions();
  const { tree } = useData();
  const rowRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);
  // Which sides have tabs scrolled out of view.
  const [hidden, setHidden] = useState({ left: false, right: false });

  const updateHidden = () => {
    const row = rowRef.current;
    if (!row) return;
    lastScrollLeft = row.scrollLeft;
    const left = row.scrollLeft > 1;
    const right = row.scrollLeft + row.clientWidth < row.scrollWidth - 1;
    setHidden((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right },
    );
  };

  useLayoutEffect(() => {
    if (rowRef.current) rowRef.current.scrollLeft = lastScrollLeft;
  }, []);

  // With many tabs open, keep the active one in view.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
    updateHidden();
  }, [selectedFileId, openTabs.length]);

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;

    // A mouse wheel only scrolls up and down, so turn that into sideways.
    const handleWheel = (e: WheelEvent) => {
      if (row.scrollWidth <= row.clientWidth) return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      // Some browsers count in lines, not pixels.
      row.scrollLeft += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    };

    // Not onWheel: React's listener can't stop the page from scrolling too.
    row.addEventListener("wheel", handleWheel, { passive: false });
    const resizeObserver = new ResizeObserver(updateHidden);
    resizeObserver.observe(row);
    return () => {
      row.removeEventListener("wheel", handleWheel);
      resizeObserver.disconnect();
    };
  }, []);

  const fade = `linear-gradient(to right, ${
    hidden.left ? `transparent, black ${FADE_WIDTH}` : "black"
  }, ${hidden.right ? `black calc(100% - ${FADE_WIDTH}), transparent` : "black"})`;

  return (
    <div className="bg-muted/50">
      <div
        ref={rowRef}
        role="tablist"
        onScroll={updateHidden}
        style={{ maskImage: fade }}
        // The inset shadow is the line under the row. The active tab covers it,
        // so that tab reads as part of the note below.
        className="no-scrollbar flex gap-1 overflow-x-auto scroll-px-8 px-2 pt-1.5 shadow-[inset_0_-1px_0_var(--color-border)]"
      >
        {openTabs.map(({ nodeId, fileId }) => {
          const node = findNodeRecursive(tree, nodeId);
          if (!node) return null;
          const isActive = fileId === selectedFileId;

          return (
            <div
              key={nodeId}
              ref={isActive ? activeRef : undefined}
              className={`group relative flex h-9 shrink-0 items-center gap-1.5 rounded-t-lg border border-b-0 pr-2 transition-colors ${
                isActive
                  ? "border-border bg-background text-foreground"
                  : "border-transparent text-muted-foreground hover:bg-background/50 hover:text-foreground"
              }`}
              // Middle click closes, as in a browser.
              onMouseDown={(e) => e.button === 1 && e.preventDefault()}
              onAuxClick={(e) => e.button === 1 && closeTabs([nodeId], tree)}
            >
              {isActive && (
                <span className="absolute inset-x-2 top-0 h-0.5 rounded-full bg-primary" />
              )}
              <button
                type="button"
                role="tab"
                aria-selected={isActive}
                title={node.title}
                className="h-full max-w-48 truncate pl-3.5 text-[13px] font-medium"
                onClick={() => selectNode(node)}
              >
                {node.title}
              </button>
              {/* Keeps its space while hidden, so tabs don't shift. */}
              <button
                type="button"
                aria-label={`Close ${node.title}`}
                className={`rounded p-0.5 hover:bg-accent focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${
                  isActive ? "opacity-100" : "opacity-0"
                }`}
                onClick={() => closeTabs([nodeId], tree)}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default TabBar;
