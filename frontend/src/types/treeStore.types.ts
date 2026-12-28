import type { RefObject } from "react";

interface BaseTreeNode {
  _id: string;
  userId: string;
  type: "folder" | "file";
  position: number;
  createdAt?: string;
  updatedAt?: string;
  isArchived?: boolean;
  archivedAt?: string | null;
  isDeleted?: boolean;
  deletedAt?: string | null;
  icon?: string;
  parentId?: string | null;
  fileId?: string;
}

export interface TreeNodeDTO extends BaseTreeNode {
  encryptedTitle: string;
  children?: TreeNodeDTO[];
}

export interface TreeNode extends BaseTreeNode {
  title: string;
  children?: TreeNode[];
}

export interface TreeProps {
  data: TreeNode[];
}

export interface TreeNodeComponentProps {
  node: TreeNode;
}

export interface NodeLabelProps {
  node: any;
  isRenaming: boolean;
  treeData: any;
  setTreeData: (data: any) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  handleRenameSubmit: () => void;
  className?: string;
}

export interface TreeUIActions {
  setRenamingNodeId: (id: string | null) => void;
  selectNode: (node: TreeNode) => void;
  clearSelection: () => void;
  closeTabs: (nodeIds: string[], tree: TreeNode[]) => void;
  syncTabs: (tree: TreeNode[]) => void;
  setFileTitle: (newTitle: string) => void;
  setSortPreference: (preference: Partial<SortPreference>) => void;
}

export interface SortPreference {
  sortBy: "alphabetical" | "dateModified";
  order: "asc" | "desc";
}

export interface Tab {
  nodeId: string;
  fileId: string;
}

export interface TreeUIState {
  openTabs: Tab[];
  renamingNodeId: string | null;
  selectedNodeId: string | null;
  selectedFileId: string | null;
  selectedFileTitle: string | null;
  selectedNode: TreeNode | null;
  sortPreference: SortPreference;
  actions: TreeUIActions;
}

export type TreeUIStoreState = Omit<TreeUIState, "actions">;
