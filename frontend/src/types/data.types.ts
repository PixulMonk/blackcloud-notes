import type { TreeNode, TreeNodeDTO } from "./treeStore.types";
import type { NoteDTO, NoteResponse } from "@/types/note.types";

export type NoteStatus = "trash" | "archived";

export interface DataActions {
  fetchTree: (dataEncryptionKey: Uint8Array) => Promise<void>;
  setSyncing: (value: boolean) => void;
  resetData: () => void;
  addNode: (options: AddNodeOptions) => Promise<TreeNodeDTO | null>;
  deleteNode: (nodeId: string) => Promise<TreeNodeDTO | null>;
  updateNode: (options: UpdateNodeOptions) => Promise<TreeNodeDTO | null>;
  softDeleteNode: (nodeId: string) => Promise<TreeNodeDTO | null>;
  archiveNode: (nodeId: string) => Promise<TreeNodeDTO | null>;
  restoreNode: (nodeId: string) => Promise<TreeNodeDTO | null>;
  fetchNodeContent: (fileId: string) => Promise<NoteDTO | null>;
  // Like the above, but leave the UI's loading flags alone. For background
  // reads (the local AI) that must not make the open note flicker.
  fetchNoteQuiet: (fileId: string) => Promise<NoteDTO | null>;
  fetchAllNotes: () => Promise<NoteDTO[] | null>;
  fetchNodesByStatus: (
    status: NoteStatus,
    dataEncryptionKey: Uint8Array,
  ) => Promise<void>;
  updateNote: (
    encryptedContent: string,
    fileId: string,
  ) => Promise<NoteResponse | null>;
  emptyTrash: () => Promise<void>;
}

export interface DataState {
  tree: TreeNode[];
  archivedNodes: TreeNode[];
  deletedNodes: TreeNode[];

  isInitialLoading: boolean;
  isLoading: boolean;
  isFetchingContent: boolean;
  isSyncing: boolean;
  error: string | null;
  actions: DataActions;
}

export type DataStoreState = Omit<DataState, "actions">;

export interface TreeNodeResponse {
  success: boolean;
  data: TreeNodeDTO;
}

export interface TreeNodeListResponse {
  success: boolean;
  message: string;
  data: TreeNodeDTO[];
}

export interface TreeResponse {
  success: boolean;
  tree: TreeNodeDTO[];
}

export interface AddNodeOptions {
  type: "folder" | "file";
  dataEncryptionKey: Uint8Array;
  title?: string;
  isArchived?: boolean;
  isDeleted?: boolean;
  icon?: string;
  parentId?: string | null;
}

export interface UpdateNodeOptions {
  nodeId: string;
  dataEncryptionKey: Uint8Array;
  title?: string;
  type?: "folder" | "file";
  position?: number;
  isArchived?: boolean;
  isDeleted?: boolean;
  deletedAt?: string | null;
  archivedAt?: string | null;
  icon?: string;
  parentId?: string | null;
  fileId?: string;
}
