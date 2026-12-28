import { create } from 'zustand';
import type {
  TreeUIActions,
  TreeUIState,
  TreeUIStoreState,
  TreeNode,
  SortPreference,
} from '@/types/treeStore.types';
import { useShallow } from 'zustand/react/shallow';
import { findNodeRecursive } from '@/lib/tree/treeHelpers';

// TODO: selectedFileId and selectedNodeId is redundant

const noSelection = {
  selectedNodeId: null,
  selectedFileId: null,
  selectedFileTitle: null,
  selectedNode: null,
};

const selectionOf = (node: TreeNode) => ({
  selectedNodeId: node._id,
  selectedNode: node,
  selectedFileId: node.fileId ?? null,
  selectedFileTitle: node.title ?? null,
});

const useTreeUIStore = create<TreeUIState>((set, get) => ({
  openTabs: [],
  renamingNodeId: null,
  selectedNodeId: null,
  selectedFileId: null,
  selectedFileTitle: null,
  selectedNode: null,
  sortPreference: { sortBy: 'alphabetical', order: 'asc' },
  actions: {
    setRenamingNodeId: (id) => {
      set({ renamingNodeId: id });
    },

    selectNode: (node) => {
      // A folder is highlighted, but the open note stays as it is.
      if (node.type !== 'file') {
        set({ selectedNodeId: node._id, selectedNode: node });
        return;
      }

      const { fileId } = node;
      set((state) => ({
        ...selectionOf(node),
        openTabs:
          !fileId || state.openTabs.some((tab) => tab.fileId === fileId)
            ? state.openTabs
            : [...state.openTabs, { nodeId: node._id, fileId }],
      }));
    },

    clearSelection: () => set(noSelection),

    closeTabs: (nodeIds, tree) => {
      const { openTabs, selectedFileId } = get();
      const isClosing = (tab: { nodeId: string }) =>
        nodeIds.includes(tab.nodeId);
      const remaining = openTabs.filter((tab) => !isClosing(tab));
      const activeIndex = openTabs.findIndex(
        (tab) => tab.fileId === selectedFileId,
      );
      set({ openTabs: remaining });

      const active = openTabs[activeIndex];
      if (!active || !isClosing(active)) return;

      // Show the tab to the right of the closed one, or else to the left.
      const next =
        openTabs.slice(activeIndex + 1).find((tab) => !isClosing(tab)) ??
        openTabs.slice(0, activeIndex).findLast((tab) => !isClosing(tab));
      const node = next && findNodeRecursive(tree, next.nodeId);
      set(node ? selectionOf(node) : noSelection);
    },

    // Called when the tree changes: closes what is no longer in it.
    syncTabs: (tree) => {
      const gone = get()
        .openTabs.filter((tab) => !findNodeRecursive(tree, tab.nodeId))
        .map((tab) => tab.nodeId);
      if (gone.length) get().actions.closeTabs(gone, tree);

      const { selectedNodeId, selectedFileId, openTabs } = get();
      if (!selectedNodeId || findNodeRecursive(tree, selectedNodeId)) return;

      // The highlighted folder or note was removed.
      const active = openTabs.find((tab) => tab.fileId === selectedFileId);
      const node = active && findNodeRecursive(tree, active.nodeId);
      set(node ? selectionOf(node) : noSelection);
    },

    setFileTitle: (newTitle) => set({ selectedFileTitle: newTitle }),

    setSortPreference: (preference: Partial<SortPreference>) =>
      set((state) => ({
        sortPreference: {
          ...state.sortPreference,
          ...preference,
        },
      })),
  },
}));

export const useOpenTabs = () => useTreeUIStore((s) => s.openTabs);

export const useTreeUI = (): TreeUIStoreState =>
  useTreeUIStore(
    useShallow((s) => ({
      openTabs: s.openTabs,
      renamingNodeId: s.renamingNodeId,
      selectedNodeId: s.selectedNodeId,
      selectedFileId: s.selectedFileId,
      selectedFileTitle: s.selectedFileTitle,
      selectedNode: s.selectedNode,
      sortPreference: s.sortPreference,
    })),
  );

export const useTreeUIActions = (): TreeUIActions =>
  useTreeUIStore((s) => s.actions);

export const getTreeUIState = (): TreeUIState => useTreeUIStore.getState();
