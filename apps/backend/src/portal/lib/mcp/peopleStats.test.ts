import { describe, expect, it } from "vitest";
import { actingIds, peopleStats, type StatsAccount, type StatsProfile } from "./peopleStats";

const profile = (notionPageId: string, cohort: number, jobField: string[] = []): StatsProfile => ({ notionPageId, cohort, jobField, department: [], team: [] });
const account = (notionPageId: string, cohort: number, role: StatsAccount["role"], active = true): StatsAccount => ({ notionPageId, cohort, role, active });

const profiles = [
  profile("a-1", 20, ["대학생"]),
  profile("b", 20), // 최신 기수, 미가입
  profile("c", 18, ["데이터", "개발", "데이터"]),
  profile("d", 5, ["데이터"]), // 미가입 알럼나이
  profile("e", 5),
  profile("f", 17), // 비활성 액팅
  profile("g", 20), // 관리자
];
const accounts = [account("a1", 20, "acting"), account("c", 18, "alumni"), account("f", 17, "acting", false), account("g", 20, "admin")];

describe("actingIds", () => {
  it("미가입자는 알럼나이로, 알럼나이 계정이 없는 최신 기수만 액팅으로 본다", () => {
    expect([...actingIds(profiles, accounts)].sort()).toEqual(["a-1", "b", "g"]);
  });
  it("알럼나이 계정이 하나도 없으면 미가입자를 액팅으로 짐작하지 않는다", () => {
    expect(actingIds([profile("x", 3)], []).size).toBe(0);
  });
});

describe("peopleStats", () => {
  it("알럼나이 직무 계열을 세고 비어 있는 사람을 따로 밝힌다", () => {
    const r = peopleStats(profiles, accounts, { group: "alumni" });
    expect([r.total, r.acting, r.alumni]).toEqual([4, 0, 4]);
    expect(r.jobField).toEqual({ filled: 2, missing: 2, counts: [{ value: "데이터", count: 2 }, { value: "개발", count: 1 }] });
    expect(r.cohort).toEqual([{ cohort: 18, count: 1 }, { cohort: 17, count: 1 }, { cohort: 5, count: 2 }]);
  });
  it("기수 범위는 양 끝을 포함한다", () => {
    expect(peopleStats(profiles, accounts, { group: "all", cohortFrom: 17, cohortTo: 18 }).total).toBe(2);
  });
  it("맞는 사람이 없으면 0", () => {
    expect(peopleStats(profiles, accounts, { group: "acting", cohortTo: 1 }).total).toBe(0);
  });
});
