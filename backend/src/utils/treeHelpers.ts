import { TreeNode, type ITreeNode } from "../models/treeNode.model";
import { Note } from "../models/note.model";

export const deleteNodeChildren = async (
  // TODO: return list of deleted node ids and note ids for further processing (e.g., removing from cache)
  parentId: string,
  userId: string,
  visited = new Set<string>([parentId]), // stops a folder loop recursing forever
): Promise<{ notes: number; nodes: number }> => {
  let notes = 0;
  let nodes = 0;

  const children = await TreeNode.find({ parentId, userId });

  for (const child of children) {
    const childId = child._id.toString();
    if (visited.has(childId)) continue;
    visited.add(childId);

    if (child.type === "file") {
      const note = await Note.findOneAndDelete({ _id: child.fileId, userId });
      if (note) notes++;
    } else {
      const result = await deleteNodeChildren(childId, userId, visited);
      notes += result.notes;
      nodes += result.nodes;
    }

    const node = await TreeNode.findOneAndDelete({ _id: child._id, userId });
    if (node) nodes++;
  }

  return { notes, nodes };
};

// TODO: guardrails against unsafe updates

export const updateNodeAndChildrenRecursively = async (
  nodeId: string,
  userId: string,
  updates: Partial<ITreeNode>,
  visited = new Set<string>([nodeId]),
) => {
  await TreeNode.findOneAndUpdate({ _id: nodeId, userId }, { $set: updates });
  const children = await TreeNode.find({ parentId: nodeId, userId });

  for (const child of children) {
    const childId = child._id.toString();
    if (visited.has(childId)) continue;
    visited.add(childId);

    await updateNodeAndChildrenRecursively(childId, userId, updates, visited);
  }
};

// Would moving `nodeId` under `newParentId` put a folder inside itself?
export const wouldCreateLoop = async (
  nodeId: string,
  newParentId: string,
  userId: string,
): Promise<boolean> => {
  const visited = new Set<string>();
  let currentId: string | null = newParentId;

  while (currentId && !visited.has(currentId)) {
    if (currentId === nodeId) return true;
    visited.add(currentId);

    const node: ITreeNode | null = await TreeNode.findOne({
      _id: currentId,
      userId,
    });
    currentId = node?.parentId?.toString() ?? null;
  }

  return false;
};
