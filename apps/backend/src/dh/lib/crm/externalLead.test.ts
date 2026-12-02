import { describe, expect, it } from "vitest";
import { externalLeadId } from "./engagement";

const db = (leads: { id: string; displayName: string }[], cohorts: { claimedByMemberId: string; cohort: string }[]) =>
  ({ member: { findMany: async () => leads }, peopleDirectory: { findMany: async () => cohorts } }) as never;

describe("externalLeadId", () => {
  it("picks the lead of the earliest (operating) cohort when the next lead already has the role", async () => {
    const id = await externalLeadId(db(
      [{ id: "next", displayName: "가나다" }, { id: "now", displayName: "여재욱" }],
      [{ claimedByMemberId: "next", cohort: "20기" }, { claimedByMemberId: "now", cohort: "19기" }],
    ));
    expect(id).toBe("now");
  });
  it("returns the only lead or null", async () => {
    expect(await externalLeadId(db([{ id: "a", displayName: "A" }], []))).toBe("a");
    expect(await externalLeadId(db([], []))).toBeNull();
  });
});
