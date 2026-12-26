import { beforeEach, describe, expect, it, vi } from "vitest";

const createClaim = vi.fn(async () => "claim-slack-Fx1");
// 명단: Slack 이름 "홍길동"은 명단의 김주형(person-1)으로 찾는다고 흉내 낸다.
const resolvePerson = vi.fn(async (): Promise<{ id: string | null; name: string | null }> => ({ id: "person-1", name: null }));
vi.mock("@/nut/lib/people", () => ({ resolvePerson }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    member: { findUnique: vi.fn(async () => null) },
    peopleDirectory: { findUnique: vi.fn(async ({ where }: { where: { id?: string } }) => (where.id === "person-1" ? { name: "김주형" } : null)) },
  },
}));
const findRefundAccount = vi.fn<(personId?: string | null, email?: string | null) => Promise<{ bankAccount: string } | null>>(
  async () => ({ bankAccount: "토스뱅크 1000-0000-0000" }),
);
vi.mock("@/nut/lib/financeRepository", () => ({
  createClaim,
  findRefundAccount,
  // 청구서의 예산은 사용일의 반기다(보낸 날이 아니라).
  periodIdOn: vi.fn(async (date: string) => (date < "2027-01-01" ? "2026-2h" : "2027-1h")),
}));

// Slack Web API 흉내: 토큰 "good"만 GH NUT 앱(A0C802VMHK2)이 발급받은 것으로 답한다.
// 실제 워크플로 토큰처럼 auth.test에는 bot_id가 없고, 봇 사용자(UBOT)의 프로필에 앱 id가 있다.
const calls: string[] = [];
vi.stubGlobal(
  "fetch",
  vi.fn(async (url: string, init: RequestInit) => {
    const method = url.split("/").pop()!;
    calls.push(method);
    const good = String((init.headers as Record<string, string>).Authorization) === "Bearer good";
    const user = init.body instanceof URLSearchParams ? init.body.get("user") : null;
    const body =
      method === "auth.test"
        ? good
          ? { ok: true, user_id: "UBOT", team_id: "T1" }
          : { ok: false, error: "invalid_auth" }
        : method === "users.info"
          ? user === "UBOT"
            ? { ok: true, user: { is_bot: true, profile: { api_app_id: "A0C802VMHK2" } } }
            : { ok: true, user: { real_name: "홍 길동", profile: {} } }
          : { ok: true };
    return new Response(JSON.stringify(body));
  }),
);

const recordRollCall = vi.fn(async () => 2);
vi.mock("@/nut/lib/attendance", () => ({ recordRollCall, recordArrival: vi.fn(async () => "att-1") }));

const { POST } = await import("../../../app/api/slack/events/route");
const post = (payload: unknown) =>
  POST(new Request("http://localhost/api/slack/events", { method: "POST", body: JSON.stringify(payload) }));
const step = (token: string, extra: Record<string, unknown> = {}) => ({
  type: "event_callback",
  event: {
    type: "function_executed",
    function: { callback_id: "register_nut_claim" },
    function_execution_id: "Fx1",
    bot_access_token: token,
    inputs: { claimant: "U1", date: "2026-10-06", detail: "루키 다과", amount: "23,500원", ...extra },
  },
});

describe("POST /api/slack/events", () => {
  beforeEach(() => {
    calls.length = 0;
    createClaim.mockClear();
  });

  it("echoes Slack's URL verification challenge", async () => {
    const res = await post({ type: "url_verification", challenge: "abc" });
    expect(await res.json()).toEqual({ challenge: "abc" });
  });

  it("creates one claim keyed by the execution id when the token belongs to GH NUT", async () => {
    const res = await post(step("good"));
    expect(res.status).toBe(200);
    expect(createClaim).toHaveBeenCalledWith(
      "2026-2h",
      expect.objectContaining({
        id: "claim-slack-Fx1",
        amount: 23500,
        payMethod: "personal_card",
        // 명단에서 찾은 사람(ID)과 그 사람의 환급 계좌를 쓴다.
        claimantId: "person-1",
        claimantName: null,
        source: "Slack",
        bankAccount: "토스뱅크 1000-0000-0000",
      }),
    );
    expect(resolvePerson).toHaveBeenCalledWith({ name: "홍길동" }, "2026-10-06");
    expect(findRefundAccount).toHaveBeenCalledWith("person-1", null);
    expect(calls).toContain("functions.completeSuccess");
  });

  it("keeps the Slack name without spaces when the person is not in the directory", async () => {
    resolvePerson.mockResolvedValueOnce({ id: null, name: "홍길동" });
    findRefundAccount.mockResolvedValueOnce(null);
    await post(step("good"));
    expect(createClaim).toHaveBeenCalledWith(
      "2026-2h",
      expect.objectContaining({ claimantId: null, claimantName: "홍길동", bankAccount: null }),
    );
  });

  it("marks biz card claims as biz_card and keeps the Slack thread link", async () => {
    await post(step("good", { biz_card: "true", thread_link: "https://ghsnu.slack.com/archives/C1/p1700000000000100" }));
    expect(createClaim).toHaveBeenCalledWith(
      "2026-2h",
      expect.objectContaining({ payMethod: "biz_card", slackLink: "https://ghsnu.slack.com/archives/C1/p1700000000000100" }),
    );
    await post(step("good", { biz_card: ["법인카드"] }));
    expect(createClaim).toHaveBeenLastCalledWith("2026-2h", expect.objectContaining({ payMethod: "biz_card" }));
    // 실제 양식의 '청구 종류?' 드롭다운 두 선택지.
    await post(step("good", { biz_card: "학회카드 사용 후 내용 기록" }));
    expect(createClaim).toHaveBeenLastCalledWith("2026-2h", expect.objectContaining({ payMethod: "biz_card" }));
    await post(step("good", { biz_card: "개인카드 혹은 계좌이체 후 청구" }));
    expect(createClaim).toHaveBeenLastCalledWith("2026-2h", expect.objectContaining({ payMethod: "personal_card" }));
    await post(step("good", { biz_card: "법인계좌이체 후 내용 기록" }));
    expect(createClaim).toHaveBeenLastCalledWith("2026-2h", expect.objectContaining({ payMethod: "biz_transfer" }));
  });

  it("treats an unchecked box as a personal card and drops non-Slack links", async () => {
    await post(step("good", { biz_card: "false", thread_link: "javascript:alert(1)" }));
    expect(createClaim).toHaveBeenCalledWith("2026-2h", expect.objectContaining({ payMethod: "personal_card", slackLink: null }));
  });

  it("records the roll call's lists under the directory person", async () => {
    await post({
      type: "event_callback",
      event: {
        type: "function_executed",
        function: { callback_id: "record_roll_call" },
        function_execution_id: "Fx2",
        bot_access_token: "good",
        inputs: { project: "에듀세션", unexcused_late: ["U1"], excused_absent: ["U2"] },
      },
    });
    expect(recordRollCall).toHaveBeenCalledWith("Fx2", expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), "에듀세션", [
      { people: [{ id: "person-1", name: "김주형", email: null }], type: "absent", excuse: "excused" },
      { people: [], type: "late", excuse: "excused" },
      { people: [], type: "absent", excuse: "unexcused" },
      { people: [{ id: "person-1", name: "김주형", email: null }], type: "late", excuse: "unexcused" },
    ]);
    expect(calls).toContain("functions.completeSuccess");
  });

  it("rejects a forged event whose token Slack does not recognize", async () => {
    const res = await post(step("forged"));
    expect(res.status).toBe(401);
    expect(createClaim).not.toHaveBeenCalled();
  });
});
