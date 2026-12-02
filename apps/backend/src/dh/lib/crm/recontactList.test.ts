import { describe, expect, it } from "vitest";
import { recontactList, type PastContact } from "./recontactList";

const today = new Date("2026-12-03T00:00:00Z");
const base: PastContact = {
  companyId: "c1", companyName: "볼라", season: "26-3Q", at: new Date("2026-08-01"), stage: "closed",
  hadMeeting: false, replied: false, recontactOn: null, counterpart: null,
};

describe("재컨택할 곳", () => {
  it("keeps only meaningful contacts: projects, meetings, replies", () => {
    const list = recontactList(
      [
        { ...base, companyId: "cold" },
        { ...base, companyId: "met", hadMeeting: true, counterpart: { contactId: "p1", name: "김대표", email: "ceo@met.kr" } },
        { ...base, companyId: "replied", replied: true },
        { ...base, companyId: "won", stage: "won", season: "26-2Q" },
      ],
      [],
      { contactedNow: new Set(), today },
    );
    expect(list.map((i) => [i.company.id, i.reason])).toEqual([["won", "project"], ["met", "meeting"], ["replied", "reply"]]);
    expect(list[1]!.counterpart?.email).toBe("ceo@met.kr");
  });

  it("skips companies contacted this season or waiting for their recontact date", () => {
    const list = recontactList(
      [
        { ...base, companyId: "now", hadMeeting: true },
        { ...base, companyId: "later", hadMeeting: true, recontactOn: new Date("2027-03-01") },
      ],
      [
        { companyId: "proj", companyName: "사운독", season: "25-4Q", contactId: null },
        { companyId: "gh", companyName: "그로스해커스", season: "26-3Q", contactId: null },
      ],
      { contactedNow: new Set(["now"]), today },
    );
    expect(list.map((i) => i.company.id)).toEqual(["proj"]);
  });
});
