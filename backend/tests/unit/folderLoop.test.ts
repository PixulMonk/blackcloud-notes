import {
  deleteNodeChildren,
  updateNodeAndChildrenRecursively,
  wouldCreateLoop,
} from "../../src/utils/treeHelpers";
import { TreeNode } from "../../src/models/treeNode.model";

jest.mock("../../src/models/treeNode.model");
jest.mock("../../src/models/note.model");

// Sets up folders as { id: parentId }.
const useTree = (parents: Record<string, string | null>) => {
  (TreeNode.findOne as jest.Mock).mockImplementation(async ({ _id }) =>
    _id in parents ? { _id, parentId: parents[_id] } : null,
  );
  (TreeNode.find as jest.Mock).mockImplementation(async ({ parentId }) =>
    Object.keys(parents)
      .filter((id) => parents[id] === parentId)
      .map((id) => ({ _id: id, type: "folder" })),
  );
};

beforeEach(() => jest.clearAllMocks());

describe("wouldCreateLoop", () => {
  beforeEach(() => useTree({ a: null, b: "a", c: "b" }));

  it("refuses a move into a descendant or itself", async () => {
    expect(await wouldCreateLoop("a", "c", "u")).toBe(true);
    expect(await wouldCreateLoop("a", "a", "u")).toBe(true);
  });

  it("allows a move to an ancestor", async () => {
    expect(await wouldCreateLoop("c", "a", "u")).toBe(false);
  });

  it("finishes when the data already has a loop", async () => {
    useTree({ a: "b", b: "a" });
    expect(await wouldCreateLoop("x", "a", "u")).toBe(false);
  });
});

describe("walking down a folder loop", () => {
  beforeEach(() => useTree({ a: "b", b: "a" }));

  it("finishes a delete", async () => {
    await deleteNodeChildren("a", "u");
    expect(TreeNode.find).toHaveBeenCalledTimes(2);
  });

  it("finishes an update", async () => {
    await updateNodeAndChildrenRecursively("a", "u", { isDeleted: true });
    expect(TreeNode.findOneAndUpdate).toHaveBeenCalledTimes(2);
  });
});
