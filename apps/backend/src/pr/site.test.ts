import { describe, expect, it } from "vitest";
import { settingsFrom, toSiteProjects, toSitePeople } from "./site";

const person = (name: string, cohort: number, position: string | null = null) => ({
  notionPageId: name, name, cohort, department: [], jobField: [], team: [], position,
  currentCareerOneLine: null, linkedin: null, profileImageUrl: null,
});

describe("site people", () => {
  it("puts acting members first (cohort, then officers, then name), then alumni newest cohort first", () => {
    const settings = settingsFrom({ members: { hidden: ["정"] } });
    const people = toSitePeople(
      [person("갑", 18, "회장"), person("을", 20, "부회장"), person("병", 19, "총무 / 내부운영팀장"), person("정", 19), person("무", 19, "회장")],
      new Set(["을", "병", "정", "무"]),
      settings,
    );
    // 20기 부회장(을)은 19기 전원 뒤에 온다.
    expect(people.map((p) => p.name)).toEqual(["무", "병", "정", "을", "갑"]);
    expect(people[0]!.position).toBe("회장");
    expect(people[1]!.position).toBe("총무");
    expect(people[4]).toMatchObject({ acting: false, position: null });
    expect(people.find((p) => p.name === "정")!.hidden).toBe(true);
  });

  it("hides nothing by default", () => {
    expect(settingsFrom(null)).toEqual({ hiddenProjects: [], hiddenPeople: [] });
  });

  it("uses only the public project copy, newest quarter first", () => {
    const record = (label: string) => ({
      notionPageId: label, sourceUrl: "", label, nameKo: null, nameEn: null, headline: ["h"], thumbnailUrl: null, blocks: [],
    });
    const projects = toSiteProjects([record("25-3Q Side | A"), record("26-1Q | B")], settingsFrom(null));
    expect(projects.map((p) => p.title)).toEqual(["26-1Q | B", "25-3Q Side | A"]);
    expect(Object.keys(projects[0]!).sort()).toEqual(["blocks", "headline", "hidden", "id", "thumbnailUrl", "title"]);
  });
});
