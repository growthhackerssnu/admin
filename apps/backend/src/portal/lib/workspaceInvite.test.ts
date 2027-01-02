import { beforeEach, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ cache: new Map<string, unknown>(), sendMail: vi.fn(), rows: [] as unknown[], users: [] as unknown[] }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    member: { findMany: async () => h.rows },
    peopleCache: {
      findUnique: async ({ where }: { where: { key: string } }) => (h.cache.has(where.key) ? { data: h.cache.get(where.key) } : null),
      upsert: async ({ where, update }: { where: { key: string }; update: { data: unknown } }) => void h.cache.set(where.key, update.data),
    },
  },
}));
vi.mock("@/dh/lib/humanReview/emailSend", () => ({ sender: () => ({ address: "admin@x.com", name: "GH" }) }));
vi.mock("@/dh/lib/mailTriage/gmail", () => ({ sendMail: h.sendMail }));
vi.mock("@/hr/lib/memberPhotos", () => ({ loadPhotoFinder: async () => () => null }));
vi.mock("@/hr/lib/quests", () => ({ DRIVE: "https://drive", driveToken: async () => "t" }));
vi.mock("./slackGroups", async (original) => ({ ...(await original<object>()), slackUsers: async () => h.users }));
vi.mock("@/hr/lib/slack", () => ({ slackApi: vi.fn() }));
vi.mock("@/hr/lib/whitepapers", () => ({ getAllWhitepapers: vi.fn() }));
import { DEFAULT_MAIL, fillMail, inviteMailInput, inviteStatus, inviteToWorkspace, isLinkAlive } from "./workspaceInvite";

const row = (id: string) => ({ id, email: `${id}@g.com`, displayName: `이름${id}`, role: "acting", opsRoles: [], claimedPersonEntry: { cohortNormalized: "21", notionPageId: `p-${id}` } });
const link = { url: "https://join.slack.com/t/gh/shared_invite/zt-1", expiresOn: "2999-01-31" };
const posted: string[] = [];
beforeEach(() => {
  h.cache.clear();
  h.sendMail.mockReset().mockResolvedValue({});
  h.rows = [row("a"), row("b")];
  h.users = [{ id: "U-a", email: "a@g.com", name: "이름a" }];
  posted.length = 0;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posted.push(JSON.parse(String(init.body)).emailAddress);
      return Response.json({ id: "1" });
    }
    return Response.json(url.includes("/permissions") ? { permissions: [{ emailAddress: "B@g.com" }] } : { name: "gh", capabilities: { canShare: true } });
  });
});

it("드라이브: 폴더에 없는 사람만 추가하고 메일은 보내지 않는다", async () => {
  expect((await inviteToWorkspace("drive", ["a", "b"])).map((r) => r.result)).toEqual(["sent", "in"]);
  expect(posted).toEqual(["a@g.com"]);
  expect(h.sendMail).not.toHaveBeenCalled();
});

it("Slack: 안 들어온 사람에게만 보내고 기록을 남긴다. 드라이브는 건드리지 않는다", async () => {
  expect((await inviteToWorkspace("slack", ["a", "b"], link)).map((r) => r.result)).toEqual(["in", "sent"]);
  expect(posted).toEqual([]);
  expect(h.sendMail).toHaveBeenCalledTimes(1);
  const mail = h.sendMail.mock.calls[0]![1];
  expect(mail.to.address).toBe("b@g.com");
  expect(mail.text).toContain("이름b 님");
  expect(mail.text).toContain(link.url);
  expect(mail.text).toContain("1월 31일까지");
  expect(mail.text).not.toContain("{{");
  expect(Object.keys(h.cache.get("invite-sent") as object)).toEqual(["b@g.com"]);
});

it("가입 이메일이 달라도 NUT 명단 이메일로 들어와 있으면 다시 초대하지 않는다", async () => {
  const other = { ...row("c"), claimedPersonEntry: { ...row("c").claimedPersonEntry, nutRefundAccount: { email: "B@g.com" } } };
  h.rows = [other];
  h.users = [{ id: "U-c", email: "b@g.com", name: "다른 이름" }];
  const { people } = await inviteStatus(21);
  expect(people.map((p) => [p.email, p.slack, p.drive])).toEqual([["c@g.com", true, true]]);
  expect((await inviteToWorkspace("drive", ["c"])).map((r) => r.result)).toEqual(["in"]);
  expect((await inviteToWorkspace("slack", ["c"], link)).map((r) => r.result)).toEqual(["in"]);
  expect([posted.length, h.sendMail.mock.calls.length]).toEqual([0, 0]);
});

it("링크가 없거나 만료됐으면 아무것도 하지 않는다", async () => {
  await expect(inviteToWorkspace("slack", ["a", "b"])).rejects.toThrow("링크");
  expect([posted.length, h.sendMail.mock.calls.length]).toEqual([0, 0]);
  expect(isLinkAlive({ ...link, expiresOn: "2027-01-31" }, new Date("2027-01-31T14:59:00Z"))).toBe(true);
  expect(isLinkAlive({ ...link, expiresOn: "2027-01-31" }, new Date("2027-01-31T15:00:00Z"))).toBe(false);
});

it("문구: 모르는 자리와 링크 없는 본문은 막는다", () => {
  const problem = (body: string) => inviteMailInput.safeParse({ subject: "s", body }).error?.issues[0]?.message;
  expect(inviteMailInput.safeParse(DEFAULT_MAIL).success).toBe(true);
  expect(problem("{{초대 링크}} {{이릉}}")).toContain("{{이릉}}");
  expect(problem("안녕하세요")).toContain("초대 링크");
  expect(problem("{{초대 링크}} {{이름")).toContain("짝");
  expect(fillMail("{{ 이름 }}", { 이름: "가", 기수: "", "초대 링크": "", 만료일: "" })).toBe("가");
});
