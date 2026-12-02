import { describe, expect, it } from "vitest";
import { reachableApps } from "@dhbot/ui-shell";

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
});
