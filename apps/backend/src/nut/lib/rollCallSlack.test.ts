import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ slackApi: vi.fn(), memberOfSlackUser: vi.fn(), recordRollCall: vi.fn(), recordArrival: vi.fn(), projects: vi.fn() }));
vi.mock("@/hr/lib/slack", () => ({ slackApi: h.slackApi, memberOfSlackUser: h.memberOfSlackUser }));
vi.mock("@/lib/prisma", () => ({ prisma: { pastProject: { findMany: h.projects } } }));
vi.mock("@/hr/lib/whitepapers", () => ({ getAllWhitepapers: vi.fn() }));
vi.mock("./attendance", () => ({
  recordRollCall: h.recordRollCall,
  recordArrival: h.recordArrival,
  todayKst: () => "2027-01-09",
  getQuarterEnds: async () => ({}),
  quarterOfDate: () => ({ year: 2027, quarter: 1 }),
}));
vi.mock("./slackPerson", () => ({ attendeeOfSlack: async (id: string) => ({ id, name: id, email: null }) }));

import { openRollCall, submitLate, submitRollCall } from "./rollCallSlack";

const groups = [
  { id: "S1", handle: "gh", name: "그로스해커스" },
  { id: "S2", handle: "infocz", name: "인포시즈" },
  { id: "S3", handle: "rhoonart", name: "루나르트" },
  { id: "S4", handle: "pr", name: "PR팀" },
];
beforeEach(() => {
  vi.clearAllMocks();
  h.slackApi.mockImplementation(async (method: string) => (method === "usergroups.list" ? { ok: true, usergroups: groups } : { ok: true }));
  h.projects.mockResolvedValue([{ company: { name: "인포시즈", nameEn: "INFOCZ" } }, { company: { name: "새기업", nameEn: "New" } }]);
});
const call = (method: string) => h.slackApi.mock.calls.find((c) => c[0] === method)?.[1];
const view = (values: Record<string, unknown>, meta = "C1") => ({ id: "V1", private_metadata: meta, state: { values: values as never } });

it("선택지는 @gh와 이번 쿼터 프로젝트 그룹뿐이다", async () => {
  h.memberOfSlackUser.mockResolvedValue({ role: "acting" });
  await openRollCall("t", "U1", "C1");
  expect(call("views.open").view.blocks[0].element.options.map((o: { value: string }) => o.value)).toEqual(["S1 gh", "S2 infocz"]);
});

it("알럼나이와 모르는 계정은 못 연다", async () => {
  for (const member of [null, { role: "alumni" }]) {
    h.memberOfSlackUser.mockResolvedValue(member);
    await expect(openRollCall("t", "U1", "C1")).rejects.toThrow("활동 중인 회원만");
  }
  expect(call("views.open")).toBeUndefined();
});

it("올리면 기록하고, 그룹을 불러 채널에 올린다", async () => {
  const values = {
    group: { value: { selected_option: { value: "S2 infocz" } } },
    comment: { value: { value: "<!channel> 시작!" } },
    unexcused_late: { value: { selected_users: ["U9"] } },
  };
  expect(await submitRollCall(view(values), "U1")).toEqual({ response_action: "clear" });
  expect(h.recordRollCall.mock.calls[0]!.slice(0, 3)).toEqual(["V1", "2027-01-09", "@infocz"]);
  expect(h.recordRollCall.mock.calls[0]![3]).toContainEqual({ type: "late", excuse: "unexcused", people: [{ id: "U9", name: "U9", email: null }] });
  const posted = call("chat.postMessage");
  expect(posted.channel).toBe("C1");
  expect(posted.text).toBe("<!subteam^S2> &lt;!channel&gt; 시작!\n\n*무단지각인원*  <@U9>");
});

it("채널에 못 올리면 양식을 닫지 않는다", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.slackApi.mockResolvedValue({ ok: false, error: "x" });
  const values = { group: { value: { selected_option: { value: "S1 gh" } } }, comment: { value: { value: "안녕" } } };
  expect((await submitRollCall(view(values), "U1")).response_action).toBe("errors");
});

it("지각은 그 출석체크 날짜에 기록한다", async () => {
  await submitLate(view({ minutes: { value: { value: "12" } } }, "2027-01-08"), "U1");
  expect(h.recordArrival).toHaveBeenCalledWith("V1", "2027-01-08", { id: "U1", name: "U1", email: null }, 12);
});
