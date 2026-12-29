import { create } from "zustand";
import { toast } from "sonner";
import axios from "axios";
import type {
  DataActions,
  DataState,
  DataStoreState,
  TreeNodeListResponse,
  TreeNodeResponse,
  TreeResponse,
  AddNodeOptions,
  UpdateNodeOptions,
} from "@/types/data.types";
import { axiosInstance } from "@/lib/axios";

import { useShallow } from "zustand/react/shallow";

import type { NoteDTO, NoteResponse } from "@/types/note.types";
import type { TreeNode, TreeNodeDTO } from "@/types/treeStore.types";
import { encryptAESGCM, decryptAESGCM } from "@/lib/crypto/aes";
import { decryptTree } from "@/lib/tree/treeEncryption";
import {
  removeRecursive,
  updateRecursive,
  insertNode,
  moveNode,
  findNodeRecursive,
  flattenNode,
} from "@/lib/tree/treeHelpers";
import handleStoreError from "@/utils/handleStoreError";

// The `error` state is not rendered anywhere, so failures are reported here.
// A 401 is skipped: signing out shows its own message.
const notifyError = (
  error: unknown,
  message: string,
  options?: Parameters<typeof toast.error>[1],
) => {
  if (axios.isAxiosError(error) && error.response?.status === 401) return;
  toast.error(message, options);
};

// TODO: There seems to be some separation of concerns issue in these zustand actions
// The zustand actions role should merely be to make a call to the backend to update the DB
// Encryption and decryption happens outside of this actions to avoid debug nightmare
const useDataStore = create<DataState>((set) => ({
  tree: [], // Should be decrypted
  archivedNodes: [],
  deletedNodes: [],
  isInitialLoading: false,
  isLoading: false,
  isFetchingContent: false,
  isSyncing: false,
  error: null,
  actions: {
    fetchTree: async (dataEncryptionKey) => {
      set({ isInitialLoading: true, error: null });

      try {
        const response = await axiosInstance.get<TreeResponse>(`tree/build`);
        const decryptedTree = await decryptTree(
          response.data.tree,
          dataEncryptionKey,
        );
        set({ tree: decryptedTree, isInitialLoading: false });
      } catch (err: any) {
        notifyError(err, "Couldn't load your notes.");
        set({
          error: err.message || "Failed to fetch tree",
          isInitialLoading: false,
        });
      }
    },

    setSyncing: (value) => set({ isSyncing: value }),

    resetData: () =>
      set({
        tree: [],
        archivedNodes: [],
        deletedNodes: [],
        isInitialLoading: false,
        isLoading: false,
        isFetchingContent: false,
        isSyncing: false,
        error: null,
      }),

    addNode: async ({
      type,
      dataEncryptionKey,
      title = undefined,
      isArchived = false,
      isDeleted = false,
      icon = undefined,
      parentId = null,
    }: AddNodeOptions) => {
      set({ isLoading: true, error: null });
      console.log("addNode called with parentId:", parentId);
      if (!title) {
        title = "Untitled document";
      }
      const encryptedTitle = await encryptAESGCM(title, dataEncryptionKey!);

      try {
        console.log("Sending encryptedTitle:", encryptedTitle);

        const response = await axiosInstance.post<TreeNodeResponse>(
          `treeNodes/create`,
          {
            encryptedTitle,
            type,
            isArchived,
            isDeleted,
            icon,
            parentId,
          },
        );

        const newNodeDTO = response.data.data;
        const newNode: TreeNode = {
          ...newNodeDTO,
          title: title,
          children: [],
        };

        set((state) => ({
          tree: parentId
            ? insertNode(state.tree, parentId, newNode)
            : [...state.tree, newNode],
          isLoading: false,
        }));

        return newNodeDTO;
      } catch (error: unknown) {
        handleStoreError(error, set);
        notifyError(
          error,
          type === "folder"
            ? "Couldn't create the folder."
            : "Couldn't create the note.",
        );
        return null;
      }
    },

    deleteNode: async (nodeIdToDelete) => {
      set({ isLoading: true, error: null });

      try {
        const response = await axiosInstance.delete<TreeNodeResponse>(
          `treeNodes/${nodeIdToDelete}`,
        );

        const deletedNodeDTO = response.data.data;

        set((state) => ({
          tree: removeRecursive(state.tree, nodeIdToDelete),
          archivedNodes: state.archivedNodes.filter(
            (node) => node._id !== nodeIdToDelete,
          ),
          deletedNodes: state.deletedNodes.filter(
            (node) => node._id !== nodeIdToDelete,
          ),
          isLoading: false,
        }));

        toast.success("Permanently deleted.");
        return deletedNodeDTO;
      } catch (error) {
        handleStoreError(error, set);
        notifyError(error, "Couldn't delete the item.");
        return null;
      }
    },

    updateNode: async ({
      nodeId,
      dataEncryptionKey,
      title,
      type,
      position,
      isArchived,
      deletedAt,
      archivedAt,
      isDeleted,
      icon,
      parentId,
      fileId,
    }: UpdateNodeOptions) => {
      set({ isLoading: true, error: null });

      try {
        const payload: any = {};
        if (type !== undefined) payload.type = type;
        if (position !== undefined) payload.position = position;
        if (isArchived !== undefined) payload.isArchived = isArchived;
        if (isDeleted !== undefined) payload.isDeleted = isDeleted;
        if (deletedAt !== undefined) payload.deletedAt = deletedAt;
        if (archivedAt !== undefined) payload.archivedAt = archivedAt;
        if (icon !== undefined) payload.icon = icon;
        if (parentId !== undefined) payload.parentId = parentId;
        if (fileId !== undefined) payload.fileId = fileId;
        if (title !== undefined) {
          payload.encryptedTitle = await encryptAESGCM(
            title,
            dataEncryptionKey,
          );
        }

        const response = await axiosInstance.patch<TreeNodeResponse>(
          `treeNodes/${nodeId}`,
          payload,
        );

        const updatedNodeDTO = response.data.data;
        if (!updatedNodeDTO) throw new Error("Invalid server response");

        set((state) => ({
          tree:
            parentId !== undefined
              ? moveNode(state.tree, nodeId, parentId)
              : updateRecursive(state.tree, nodeId, {
                  ...(title !== undefined && { title }),
                  ...(isArchived !== undefined && { isArchived }),
                  ...(isDeleted !== undefined && { isDeleted }),
                  ...(icon !== undefined && { icon }),
                  ...(deletedAt !== undefined && { deletedAt }),
                  ...(archivedAt !== undefined && { archivedAt }),
                }),
          isLoading: false,
        }));

        return updatedNodeDTO;
      } catch (error) {
        handleStoreError(error, set);
        notifyError(
          error,
          title !== undefined
            ? "Couldn't rename the item."
            : parentId !== undefined
              ? "Couldn't move the item."
              : "Couldn't update the item.",
        );
        return null;
      }
    },

    // TODO: soft delete and archive have some repetitive code
    // TODO: Drink a gallon of coffee and combine into recursive update instead

    softDeleteNode: async (nodeIdToDelete) => {
      set({ isLoading: true, error: null });

      try {
        const response = await axiosInstance.patch<TreeNodeResponse>(
          `treeNodes/${nodeIdToDelete}/soft-delete`,
        );
        const updatedNodeDTO = response.data.data;

        set((state) => {
          const target = findNodeRecursive(state.tree, nodeIdToDelete);
          const trashed: TreeNode[] = (target ? flattenNode(target) : []).map(
            (node) => ({
              ...node,
              ...(node._id === nodeIdToDelete ? updatedNodeDTO : {}),
              title: node.title, // keep the decrypted title
              isDeleted: true,
              deletedAt: updatedNodeDTO.deletedAt,
              children: [],
            }),
          );
          const trashedIds = new Set(trashed.map((n) => n._id));

          return {
            tree: removeRecursive(state.tree, nodeIdToDelete),
            deletedNodes: [
              ...trashed,
              ...state.deletedNodes.filter((n) => !trashedIds.has(n._id)),
            ],
            isLoading: false,
          };
        });

        toast.success("Moved to Trash.");
        return updatedNodeDTO;
      } catch (error) {
        handleStoreError(error, set);
        notifyError(error, "Couldn't move the item to Trash.");
        return null;
      }
    },

    archiveNode: async (nodeIdToArchive) => {
      set({ isLoading: true, error: null });

      try {
        const response = await axiosInstance.patch<TreeNodeResponse>(
          `treeNodes/${nodeIdToArchive}/archive`,
        );
        const updatedNodeDTO = response.data.data;

        set((state) => {
          const target = findNodeRecursive(state.tree, nodeIdToArchive);
          const archived: TreeNode[] = (target ? flattenNode(target) : []).map(
            (node) => ({
              ...node,
              ...(node._id === nodeIdToArchive ? updatedNodeDTO : {}),
              title: node.title, // keep the decrypted title
              isArchived: true,
              archivedAt: updatedNodeDTO.archivedAt,
              children: [],
            }),
          );
          const archivedIds = new Set(archived.map((n) => n._id));

          return {
            tree: removeRecursive(state.tree, nodeIdToArchive),
            archivedNodes: [
              ...archived,
              ...state.archivedNodes.filter((n) => !archivedIds.has(n._id)),
            ],
            isLoading: false,
          };
        });

        toast.success("Archived.");
        return updatedNodeDTO;
      } catch (error) {
        handleStoreError(error, set);
        notifyError(error, "Couldn't archive the item.");
        return null;
      }
    },

    restoreNode: async (nodeIdToRestore) => {
      set({ isLoading: true, error: null });

      try {
        const response = await axiosInstance.patch<TreeNodeResponse>(
          `treeNodes/${nodeIdToRestore}/restore`,
        );

        const updatedNodeDTO = response.data.data;

        set((state) => {
          const statusNodes = [...state.archivedNodes, ...state.deletedNodes];
          const restoredIds = new Set([nodeIdToRestore]);

          let foundDescendant = true;
          while (foundDescendant) {
            foundDescendant = false;

            for (const node of statusNodes) {
              if (
                node.parentId &&
                restoredIds.has(node.parentId) &&
                !restoredIds.has(node._id)
              ) {
                restoredIds.add(node._id);
                foundDescendant = true;
              }
            }
          }

          let restoredTree = state.tree;
          const restoredNodes = statusNodes
            .filter((node) => restoredIds.has(node._id))
            .sort((firstNode, secondNode) => {
              const getDepth = (node: TreeNode) => {
                let depth = 0;
                let parentId = node.parentId;

                while (parentId && restoredIds.has(parentId)) {
                  depth += 1;
                  parentId = statusNodes.find(
                    (candidate) => candidate._id === parentId,
                  )?.parentId;
                }

                return depth;
              };

              return getDepth(firstNode) - getDepth(secondNode);
            });

          for (const node of restoredNodes) {
            const restoredNode = {
              ...node,
              isArchived: false,
              archivedAt: null,
              isDeleted: false,
              deletedAt: null,
            };

            restoredTree = restoredNode.parentId
              ? insertNode(restoredTree, restoredNode.parentId, restoredNode)
              : [...restoredTree, restoredNode];
          }

          return {
            tree: updateRecursive(restoredTree, nodeIdToRestore, {
              isArchived: false,
              archivedAt: null,
              isDeleted: false,
              deletedAt: null,
            }),
            archivedNodes: state.archivedNodes.filter(
              (node) => !restoredIds.has(node._id),
            ),
            deletedNodes: state.deletedNodes.filter(
              (node) => !restoredIds.has(node._id),
            ),
            isLoading: false,
          };
        });

        toast.success("Restored.");
        return updatedNodeDTO;
      } catch (error) {
        handleStoreError(error, set);
        notifyError(error, "Couldn't restore the item.");
        return null;
      }
    },

    fetchNodeContent: async (fileId) => {
      set({ isFetchingContent: true, error: null });

      try {
        const response = await axiosInstance.get<NoteResponse>(
          `notes/${fileId}`,
        );
        set({ isFetchingContent: false });
        return response.data.note;
      } catch (error) {
        handleStoreError(error, set);
        notifyError(error, "Couldn't load the note.");
        return null;
      }
    },

    fetchNoteQuiet: async (fileId) => {
      try {
        const response = await axiosInstance.get<NoteResponse>(
          `notes/${fileId}`,
        );
        return response.data.note;
      } catch {
        return null;
      }
    },

    // The API returns every note, still encrypted, under `note`.
    fetchAllNotes: async () => {
      try {
        const response = await axiosInstance.get<{ note: NoteDTO[] }>(
          `notes/all`,
        );
        return Array.isArray(response.data.note) ? response.data.note : null;
      } catch {
        return null;
      }
    },

    updateNote: async (encryptedContent, fileId) => {
      set({ error: null });
      try {
        const response = await axiosInstance.patch<NoteResponse>(
          `notes/${fileId}`,
          {
            encryptedContent,
          },
        );
        set({ isSyncing: false });
        toast.dismiss(`save-failed-${fileId}`);
        set((state) => {
          const nodes = state.tree.flatMap(flattenNode);
          const updatedNode = nodes.find((node) => node.fileId === fileId);

          if (!updatedNode) return {};

          return {
            tree: updateRecursive(state.tree, updatedNode._id, {
              updatedAt: new Date().toISOString(),
            }),
          };
        });

        return response.data;
      } catch (error) {
        set({ isSyncing: false });
        handleStoreError(error, set);
        // One toast per note, kept until that note saves again.
        notifyError(error, "Couldn't save your note.", {
          id: `save-failed-${fileId}`,
          duration: Infinity,
        });
        return null;
      }
    },

    fetchNodesByStatus: async (status, dataEncryptionKey) => {
      set({ isLoading: true, error: null });

      try {
        const endpoint =
          status === "trash" ? "treeNodes/deleted" : "treeNodes/archived";

        const response =
          await axiosInstance.get<TreeNodeListResponse>(endpoint);

        const nodes: TreeNode[] = await Promise.all(
          response.data.data.map(async (node) => ({
            ...node,
            title: await decryptAESGCM(node.encryptedTitle, dataEncryptionKey),
            children: [],
          })),
        );

        set(
          status === "trash"
            ? { deletedNodes: nodes, isLoading: false }
            : { archivedNodes: nodes, isLoading: false },
        );
      } catch (error: any) {
        notifyError(
          error,
          status === "trash"
            ? "Couldn't load the Trash."
            : "Couldn't load the archive.",
        );
        set({
          error: error.message || "Failed to fetch nodes",
          isLoading: false,
        });
      }
    },

    emptyTrash: async () => {
      set({ isLoading: true, error: null });

      try {
        await axiosInstance.delete(`treeNodes/empty-trash`);

        set((state) => ({
          deletedNodes: [],
          tree: state.tree.filter(
            (node) =>
              !state.deletedNodes.some(
                (deletedNode) => deletedNode._id === node._id,
              ),
          ),
          isLoading: false,
        }));
        toast.success("Trash emptied.");
      } catch (error) {
        handleStoreError(error, set);
        notifyError(error, "Couldn't empty the Trash.");
      }
    },
  },
}));

export const useData = (): DataStoreState =>
  useDataStore(
    useShallow((s) => ({
      tree: s.tree,
      archivedNodes: s.archivedNodes,
      deletedNodes: s.deletedNodes,
      isInitialLoading: s.isInitialLoading,
      isLoading: s.isLoading,
      isFetchingContent: s.isFetchingContent,
      isSyncing: s.isSyncing,
      error: s.error,
    })),
  );

export const useDataActions = (): DataActions => useDataStore((s) => s.actions);

// For code that runs outside React components (e.g. the local AI tools).
export const getDataActions = (): DataActions =>
  useDataStore.getState().actions;

export const getDataTree = (): TreeNode[] => useDataStore.getState().tree;

export const subscribeToTree = (
  callback: (tree: TreeNode[]) => void,
): (() => void) =>
  useDataStore.subscribe((state, prevState) => {
    if (state.tree !== prevState.tree) callback(state.tree);
  });

export const getDataState = (): DataStoreState => {
  const s = useDataStore.getState();
  return {
    tree: s.tree,
    archivedNodes: s.archivedNodes,
    deletedNodes: s.deletedNodes,
    isInitialLoading: s.isInitialLoading,
    isLoading: s.isLoading,
    isFetchingContent: s.isFetchingContent,
    isSyncing: s.isSyncing,
    error: s.error,
  };
};
