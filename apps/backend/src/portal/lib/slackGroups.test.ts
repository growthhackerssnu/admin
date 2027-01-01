import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/hr/lib/slack", () => ({ slackApi: vi.fn() }));
vi.mock("@/hr/lib/whitepapers", () => ({ getAllWhitepapers: vi.fn() }));
import { groupHandle, matchSlackUsers, planGroups, type GroupMember, type SlackGroup } from "./slackGroups";

const member = (id: string, over: Partial<GroupMember> = {}): GroupMember => ({ id, email: `${id}@g.com`, name: id, personId: `p-${id}`, cohort: 20, acting: true, roles: [], ...over });
const group = (handle: string, users: string[], over: Partial<SlackGroup> = {}): SlackGroup => ({ id: `S-${handle}`, handle, name: handle, enabled: true, users, ...over });
const ids = (...names: string[]) => new Map(names.map((n) => [n, `U-${n}`]));

it("이메일로 잇고, 다르면 양쪽에서 하나뿐인 이름으로 잇는다", () => {
  const users = [
    { id: "U1", email: "A@g.com", name: "x" },
    { id: "U2", email: "other@g.com", name: "비_GH" },
    { id: "U3", email: "", name: "씨" },
    { id: "U4", email: "", name: "씨" },
  ];
  expect([...matchSlackUsers([member("a"), member("b", { name: "비" }), member("c", { name: "씨" })], users)]).toEqual([["a", "U1"], ["b", "U2"]]);
});

describe("planGroups", () => {
  it("직책이 생기면 팀 그룹에 넣고, 없어지면 뺀다. 모르는 계정과 꺼진 그룹은 둔다", () => {
    const members = [member("a", { roles: ["pr_lead"] }), member("b", { roles: [] })];
    const changes = planGroups([group("pr", ["U-b", "U-guest"]), group("prm", ["U-b"], { enabled: false }), group("gh-20", ["U-a", "U-b"])], members, ids("a", "b"), [], 5);
    expect(changes).toEqual([{ handle: "pr", id: "S-pr", name: "pr", users: ["U-guest", "U-a"], added: ["U-a"], removed: ["U-b"] }]);
  });
  it("아무도 없게 되는 그룹은 비우지 않는다", () => {
    expect(planGroups([group("cm", ["U-a"]), group("gh-20", ["U-a"])], [member("a")], ids("a"), [], 5)).toEqual([]);
  });
  it("새 기수 그룹을 만들고 전체 그룹에 넣는다. 졸업한 사람은 기수·전체 그룹에 남는다", () => {
    const members = [member("n", { cohort: 21 }), member("old", { cohort: 19, acting: false })];
    const changes = planGroups([group("gh", ["U-old"]), group("gh-19", ["U-old"])], members, ids("n", "old"), [], 5);
    expect(changes.map((c) => [c.handle, c.id, c.users])).toEqual([["gh", "S-gh", ["U-old", "U-n"]], ["gh-21", null, ["U-n"]]]);
  });
  it("프로젝트 그룹: 한글 이름이 같은 그룹이 있으면 거기에, 없으면 영문명으로 만든다. 팀 그룹 이름은 쓰지 않는다", () => {
    const groups = [group("volla", ["U-x"], { name: "볼라" }), group("gh-20", ["U-a"])];
    const project = (company: string, nameEn: string) => ({ company, nameEn, quarter: 1, personIds: ["p-a"], pmIds: [] });
    const changes = planGroups(groups, [member("a")], ids("a"), [project("볼라", "Vola"), project("세타원", "Theta One"), project("에이치알", "HR")], 1);
    expect(changes.map((c) => [c.handle, c.name, c.users])).toEqual([["volla", "볼라", ["U-x", "U-a"]], ["thetaone", "세타원", ["U-a"]]]);
    expect(groupHandle("S-OIL")).toBe("soil");
  });
  it("다시 수주한 기업: 지금 분기 팀으로 바꾸고, 다음 분기 팀은 아직 넣지 않는다. 영문명이 없어도 있는 그룹은 맞춘다", () => {
    const groups = [group("infocz", ["U-a", "U-guest"], { name: "인포시즈" }), group("gh-20", ["U-a", "U-b", "U-c", "U-d"])];
    const project = (quarter: number, ...personIds: string[]) => ({ company: "인포시즈", nameEn: null, quarter, personIds, pmIds: [] });
    const members = ["a", "b", "c", "d"].map((id) => member(id));
    const changes = planGroups(groups, members, ids("a", "b", "c", "d"), [project(6, "p-d"), project(5, "p-b"), project(5, "p-c")], 5);
    expect(changes).toEqual([{ handle: "infocz", id: "S-infocz", name: "인포시즈", users: ["U-guest", "U-b", "U-c"], added: ["U-b", "U-c"], removed: ["U-a"] }]);
  });
  it("@pm은 이번 분기 PM만 둔다. 이번 분기 프로젝트가 아직 없으면 그대로 둔다", () => {
    const groups = [group("pm", ["U-a", "U-b"]), group("gh-20", ["U-a", "U-b", "U-c"])];
    const project = (quarter: number, pm: string) => ({ company: `기업${pm}`, nameEn: null, quarter, personIds: [pm], pmIds: [pm] });
    const plan = (projects: ReturnType<typeof project>[]) => planGroups(groups, ["a", "b", "c"].map((id) => member(id)), ids("a", "b", "c"), projects, 5).map((c) => [c.handle, c.users]);
    expect(plan([project(5, "p-b"), project(6, "p-c")])).toEqual([["pm", ["U-b"]]]);
    expect(plan([project(6, "p-c")])).toEqual([]);
  });
});
