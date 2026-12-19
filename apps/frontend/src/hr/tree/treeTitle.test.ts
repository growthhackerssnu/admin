import { describe, expect, it } from "vitest";
import { treeTitle } from "./treeTitle";

describe("treeTitle", () => {
  it("drops the family name and adds 이 after a final consonant", () => {
    expect(treeTitle("양기서")).toBe("기서의 트리");
    expect(treeTitle("김재욱")).toBe("재욱이의 트리");
    expect(treeTitle("남궁민수")).toBe("민수의 트리");
    expect(treeTitle("Master")).toBe("Master의 트리");
  });
});
