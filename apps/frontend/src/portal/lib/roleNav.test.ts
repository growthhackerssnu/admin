import { describe, expect, it } from "vitest";
import { appAudience, reachableApps } from "@dhbot/ui-shell";

describe("reachableApps", () => {
  it("shows only attendance (NUT) and directory (HR) to an acting member without a team", () => {
    const apps = reachableApps("acting", { opsRoles: [] });
    expect(apps).toContain("attendance");
    expect(apps).toContain("hr");
    expect(apps).not.toContain("nut");
    expect(apps).not.toContain("nutBudget");
    expect(apps).not.toContain("quest");
  });

  it("keeps NUT and quests for team members", () => {
    const apps = reachableApps("acting", { opsRoles: ["hr_member"] });
    expect(apps).toEqual(expect.arrayContaining(["nut", "nutBudget", "attendance", "hr", "quest"]));
  });

  it("shows HR settings only to admins and the HR lead", () => {
    expect(reachableApps("admin")).toContain("hrSettings");
    expect(reachableApps("acting", { opsRoles: ["hr_lead"] })).toContain("hrSettings");
    expect(reachableApps("acting", { opsRoles: ["hr_member", "treasurer"] })).not.toContain("hrSettings");
  });

  it("names who a team screen is for", () => {
    expect([appAudience("hrSettings"), appAudience("dhSettings"), appAudience("dhSales"), appAudience("nutTax")]).toEqual(["관리자와 HR 팀장", "관리자와 대외협력 팀장", "대외협력팀", "회장단·총무"]);
  });
});
