import { describe, expect, it } from "vitest";
import { profilePatch } from "./editRequestApproval";

describe("profilePatch", () => {
  it("maps 학번 to studentId (number or null)", () => {
    expect(profilePatch({ structuredFields: { 학번: { before: 20, after: 21 } }, freeTextSections: {} })).toEqual({ studentId: 21 });
    expect(profilePatch({ structuredFields: { 학번: { before: 21, after: null } }, freeTextSections: {} })).toEqual({ studentId: null });
  });
});
