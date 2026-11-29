import { describe, expect, it } from "vitest";
import { planWipCleanup } from "./wipCleanup";

describe("planWipCleanup", () => {
  it("merges into a same-name company, renames when none, and leaves ambiguous ones", () => {
    const plans = planWipCleanup([
      { id: "1", name: "S-OIL (WIP)" },
      { id: "2", name: "s-oil" },
      { id: "3", name: "WorldQuant (WIP)" },
      { id: "4", name: "마켓 탭(wip) " },
      { id: "5", name: "마켓탭" },
      { id: "6", name: "Dup (WIP)" },
      { id: "7", name: "DUP" },
      { id: "8", name: "D up" },
    ]);
    expect(plans).toEqual([
      { kind: "merge", source: { id: "1", name: "S-OIL (WIP)" }, target: { id: "2", name: "s-oil" } },
      { kind: "rename", source: { id: "3", name: "WorldQuant (WIP)" }, name: "WorldQuant" },
      { kind: "merge", source: { id: "4", name: "마켓 탭(wip) " }, target: { id: "5", name: "마켓탭" } },
      { kind: "ambiguous", source: { id: "6", name: "Dup (WIP)" }, matches: [{ id: "7", name: "DUP" }, { id: "8", name: "D up" }] },
    ]);
  });
});
