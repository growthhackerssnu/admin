import { describe, expect, it } from "vitest";
import { publicTeams, publicTitle, settingsFrom, siteProjectName, recentProjects, siteEditAccess, siteStats, toSiteLeaders, toSiteProjects, toSitePeople, loadOperatingCohort, loadSiteCohort } from "./site";

const person = (name: string, cohort: number, position: string | null = null) => ({
  notionPageId: name, name, cohort, department: [], studentId: null, jobField: [], team: [], position,
  currentCareerOneLine: null, linkedin: null, profileImageUrl: null,
});

describe("site people", () => {
  it("hides elected positions of cohorts newer than the oldest acting cohort and sorts them by name", () => {
    const people = toSitePeople(
      [person("하", 20, "회장"), person("가", 20), person("다", 19, "부회장"), person("나", 19, "회장")],
      new Set(["하", "가", "다", "나"]),
      settingsFrom(null),
    );
    expect(people.map((p) => [p.name, p.position])).toEqual([
      ["나", "회장"],
      ["다", "부회장"],
      ["가", null],
      ["하", null],
    ]);
  });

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
    // 운영 기수 이전 알럼나이도 직책을 보여 준다.
    expect(people[4]).toMatchObject({ acting: false, position: "회장" });
    expect(people.find((p) => p.name === "정")!.hidden).toBe(true);
  });

  it("sorts alumni by position within a cohort and hides positions of cohorts after the operating one", () => {
    const people = toSitePeople(
      [person("가", 17), person("나", 17, "PR팀장"), person("다", 17, "회장"), person("라", 21, "회장"), person("마", 20, "회장")],
      new Set(["마", "라"]),
      settingsFrom(null),
    );
    expect(people.map((p) => [p.name, p.position])).toEqual([
      ["마", "회장"],
      ["라", null],
      ["다", "회장"],
      ["나", "PR팀장"],
      ["가", null],
    ]);
  });

  it("names teams for the site and drops unknown Notion teams", () => {
    expect(publicTeams(["PR", "NUT", "DH"])).toEqual(["PR팀", "대외협력팀"]);
    expect(publicTeams([])).toEqual([]);
  });

  it("hides nothing by default", () => {
    expect(settingsFrom(null)).toEqual({ hiddenProjects: [], hiddenPeople: [], termCohort: null });
  });

  it("uses only the public project copy, newest quarter first", () => {
    const record = (label: string) => ({
      notionPageId: label, sourceUrl: "", label, nameKo: null, nameEn: null, headline: ["h"], thumbnailUrl: null, blocks: [],
    });
    const projects = toSiteProjects([record("25-3Q Side | A"), record("26-1Q | B")], settingsFrom(null));
    expect(projects.map((p) => p.title)).toEqual(["26-1Q | B", "25-3Q Side | A"]);
    expect(Object.keys(projects[0]!).sort()).toEqual(["blocks", "headline", "hidden", "id", "nameEn", "thumbnailUrl", "title"]);
  });

  it("shows English labels by their Korean name, keeping 365mc, S-OIL and custom labels", () => {
    const name = (label: string, nameKo: string | null, nameEn: string | null) => siteProjectName({ label, nameKo, nameEn });
    expect(name("25-2Q | BalanceHero", "밸런스히어로", "BalanceHero")).toEqual({ title: "25-2Q | 밸런스히어로", nameEn: "BalanceHero" });
    expect(name("25-3Q Side | 1SelfWorld", "원셀프월드", "1SelfWorld").title).toBe("25-3Q Side | 원셀프월드");
    expect(name("26-2Q | 코인원", "코인원", "Coinone")).toEqual({ title: "26-2Q | 코인원", nameEn: "Coinone" });
    expect(name("25-4Q | 365mc", "삼육오엠씨", "365mc")).toEqual({ title: "25-4Q | 365mc", nameEn: null });
    expect(name("25-2Q | S-OIL", "에쓰-오일", "S-OIL")).toEqual({ title: "25-2Q | S-OIL", nameEn: null });
    expect(name("26-3Q Side | GH X GH", "그로스해커스", "Growth Hackers")).toEqual({ title: "26-3Q Side | GH X GH", nameEn: null });
    expect(name("25-2Q | Foo", null, "Foo").title).toBe("25-2Q | Foo");
  });

  it("reads the term cohort set in /pr, ignoring junk", () => {
    expect(settingsFrom({ term: { cohort: 20 } }).termCohort).toBe(20);
    expect(settingsFrom({ term: { cohort: "20" } }).termCohort).toBeNull();
  });
});

describe("site leaders", () => {
  const people = [
    { ...person("한지원", 19, "회장"), notionPageId: "a-1", profileImageUrl: "han.jpg" },
    person("양기서", 19, "부회장 / PR팀장"),
    person("갑", 20, "회장"),
    person("을", 20, "부회장"),
    person("병", 20, "총무 / 내부운영팀장"),
    person("정", 18, "회장"),
  ];

  it("picks that cohort's president and vice presidents with directory contacts", () => {
    const contacts = new Map([["a1", { phone: "010-9129-7581", email: "han@snu.ac.kr" }]]);
    expect(toSiteLeaders(people, 19, contacts)).toEqual({
      cohort: 19,
      president: { name: "한지원", photo: "han.jpg", phone: "010-9129-7581", email: "han@snu.ac.kr" },
      vicePresidents: [{ name: "양기서", photo: null, phone: null, email: null }],
    });
    const twenty = toSiteLeaders(people, 20, new Map());
    expect(twenty.president?.name).toBe("갑");
    expect(twenty.vicePresidents.map((v) => v.name)).toEqual(["을"]);
    expect(toSiteLeaders(people, 21, new Map())).toEqual({ cohort: 21, president: null, vicePresidents: [] });
  });
});

describe("홈페이지 저장 권한", () => {
  const member = (role: string, ...opsRoles: string[]) =>
    ({ role, opsRoles: opsRoles.map((opsRole) => ({ opsRole })) }) as unknown as Parameters<typeof siteEditAccess.allow>[0];
  it("lets only admin and the PR team save", () => {
    expect(siteEditAccess.allow(member("admin"))).toBe(true);
    expect(siteEditAccess.allow(member("acting", "pr_lead"))).toBe(true);
    expect(siteEditAccess.allow(member("acting", "pr_member"))).toBe(true);
    expect(siteEditAccess.allow(member("acting"))).toBe(false);
    expect(siteEditAccess.allow(member("acting", "president", "hr_lead"))).toBe(false);
  });
});

describe("siteStats", () => {
  it("25-2Q까지 64개에서 출발해 그 뒤 분기 프로젝트만 더한다", () => {
    expect(siteStats(284, ["25-2Q", "25-3Q", "26-4Q", null, "21-1Q"]).projects).toBe(66);
  });
  it("기업은 같은 기업을 한 번만 세고 학회 자체 프로젝트는 빼고, 노션 이전 기업 수를 더한다", () => {
    const companies = [
      { id: "a", name: "데이블" },
      { id: "a", name: "데이블" },
      { id: "b", name: "현대백화점" },
      { id: "gh", name: "그로스해커스" },
    ];
    expect(siteStats(284, [], companies)).toEqual({ members: 284, projects: 64, companies: 6 + 2 });
  });
});

describe("recentProjects", () => {
  const paper = (id: string, quarter: string | null) => ({ notionPageId: id, quarter });
  const intro = (id: string, title: string) => ({ id, title });
  const papers = [paper("a-1", "26-4Q"), paper("a-2", "26-4Q"), paper("b-1", "26-3Q"), paper("gh", "26-3Q"), paper("c-1", "26-2Q"), paper("d-1", "26-1Q"), paper("x", null)];
  const open = [intro("a1", "26-4Q | 가"), intro("b1", "26-3Q | 나"), intro("gh", "26-3Q Side | GH X GH"), intro("c1", "26-2Q | 다"), intro("d1", "26-1Q | 라")];

  it("아직 안 올라온 프로젝트가 있는 분기는 건너뛰고, 내부 프로젝트는 뺀다", () => {
    expect(recentProjects(papers, open, new Set(["gh"]))).toEqual({ quarters: ["26-2Q", "26-3Q"], ids: ["b1", "c1"] });
  });
  it("마지막 소개가 올라오면 그 분기로 넘어간다", () => {
    expect(recentProjects(papers, [intro("a2", "26-4Q Side | 마"), ...open], new Set(["gh"]))).toEqual({ quarters: ["26-3Q", "26-4Q"], ids: ["a2", "a1", "b1"] });
  });
  it("내부 프로젝트 소개가 안 올라와도 그 분기를 막지 않는다", () => {
    expect(recentProjects(papers, open.filter((p) => p.id !== "gh"), new Set(["gh"])).quarters).toEqual(["26-2Q", "26-3Q"]);
  });
});

describe("publicTitle", () => {
  it("17기까지 총무는 내부운영팀장으로 보인다", () => {
    expect(publicTitle(17, "총무 / 내부운영팀장")).toBe("내부운영팀장");
    expect(publicTitle(18, "총무 / 내부운영팀장")).toBe("총무");
    expect(publicTitle(12, "회장")).toBe("회장");
    expect(publicTitle(12, null)).toBeNull();
  });
});

it("밖에 보이는 기수는 졸업해야 넘어가고, 안에서 쓰는 기수는 운영 기수 변경을 따른다", async () => {
  const db = (acting: number[], to?: number) =>
    ({
      member: { findMany: async () => acting.map((c) => ({ claimedPersonEntry: { cohortNormalized: String(c) } })) },
      prSiteContent: { findUnique: async () => null },
      peopleCache: { findUnique: async () => (to ? { data: { to } } : null) },
    }) as never;
  const both = async (d: never) => [await loadSiteCohort(d), await loadOperatingCohort(d)];
  expect(await both(db([19, 20]))).toEqual([19, 19]);
  expect(await both(db([19, 20], 20))).toEqual([19, 20]); // 변경만
  expect(await both(db([20], 20))).toEqual([20, 20]); // 졸업까지
  expect(await both(db([20]))).toEqual([20, 20]); // 변경 없이 졸업
});
