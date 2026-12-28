import { beforeEach, describe, expect, it } from "vitest";

import { getTreeUIState } from "@/store/useTreeUIStore";
import type { TreeNode } from "@/types/treeStore.types";

const file = (name: string): TreeNode => ({
  _id: name,
  fileId: `file-${name}`,
  title: name,
  type: "file",
  userId: "u",
  position: 0,
});

const [a, b, c] = [file("a"), file("b"), file("c")];
const folder: TreeNode = {
  _id: "folder",
  title: "folder",
  type: "folder",
  userId: "u",
  position: 0,
  children: [b, c],
};
const tree = [a, folder];

const { actions } = getTreeUIState();
const openIds = () => getTreeUIState().openTabs.map((tab) => tab.nodeId);
const active = () => getTreeUIState().selectedFileId;

describe("tabs", () => {
  beforeEach(() => {
    actions.clearSelection();
    actions.closeTabs(openIds(), tree);
    [a, b, c].forEach(actions.selectNode);
  });

  it("opens each note once and ignores folders", () => {
    actions.selectNode(a);
    actions.selectNode(folder);
    expect(openIds()).toEqual(["a", "b", "c"]);
    expect(active()).toBe("file-a");
  });

  it("shows the neighbour when the active tab is closed", () => {
    actions.selectNode(b);
    actions.closeTabs(["b"], tree);
    expect(active()).toBe("file-c");
    actions.closeTabs(["c"], tree);
    expect(active()).toBe("file-a");
    actions.closeTabs(["a"], tree);
    expect(active()).toBeNull();
  });

  it("keeps the open note when another tab is closed", () => {
    actions.closeTabs(["a"], tree);
    expect(openIds()).toEqual(["b", "c"]);
    expect(active()).toBe("file-c");
  });

  it("closes the tabs of a removed folder", () => {
    actions.selectNode(folder);
    actions.syncTabs([a]);
    expect(openIds()).toEqual(["a"]);
    expect(active()).toBe("file-a");
    expect(getTreeUIState().selectedNodeId).toBe("a");
  });

  it("closes everything when the tree is emptied", () => {
    actions.syncTabs([]);
    expect(openIds()).toEqual([]);
    expect(active()).toBeNull();
  });
});
