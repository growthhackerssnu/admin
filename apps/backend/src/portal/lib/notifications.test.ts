import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OpsRole } from "@/generated/prisma";

const db = vi.hoisted(() => ({
  nutClaim: { count: vi.fn() },
  editRequest: { count: vi.fn() },
  candidate: { count: vi.fn() },
  outreach: { count: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
const dueTodayCount = vi.fn(async (_ownerId?: string) => 5);
vi.mock("@/dh/lib/crm/salesRows", () => ({ dueTodayCount: (ownerId?: string) => dueTodayCount(ownerId) }));
vi.mock("@/nut/lib/financeRepository", () => ({ resolvePeriodId: async () => "2026-2" }));
vi.mock("@/pr/sitePublish", () => ({ pagesAwaitingPublish: async () => 1 }));
vi.mock("@/opsTasks/tasks", () => ({ dueSoonCounts: async () => ({}) }));
vi.mock("@/pr/projectRequests", () => ({
  loadProjectRequests: async () => [{ status: "pending" }, { status: "approved" }, { status: "pending" }],
}));
const { getNotificationCounts, notificationPlan } = await import("./notifications");

const member = (role: "admin" | "acting" | "alumni", ...opsRoles: OpsRole[]) =>
  ({ id: "me", role, opsRoles: opsRoles.map((opsRole) => ({ opsRole })) }) as unknown as Parameters<
    typeof notificationPlan
  >[0];

beforeEach(() => {
  db.nutClaim.count.mockResolvedValue(2);
  db.editRequest.count.mockResolvedValue(1);
  db.candidate.count.mockResolvedValue(4);
  db.outreach.count.mockResolvedValue(5);
});

describe("사이드바 알림", () => {
  it("정한다: role·직책별로 무엇을 세는지", () => {
    expect(notificationPlan(member("admin"))).toEqual({ claims: "all", approvals: true, external: "all" });
    expect(notificationPlan(member("acting", "treasurer"))).toEqual({ claims: "all", approvals: false, external: null });
    expect(notificationPlan(member("acting", "pr_member"))).toEqual({ claims: "mine", approvals: true, external: null });
    expect(notificationPlan(member("acting", "external_member"))).toEqual({ claims: "mine", approvals: false, external: "mine" });
    expect(notificationPlan(member("acting", "external_lead"))).toEqual({ claims: "mine", approvals: false, external: "mine" });
    expect(notificationPlan(member("alumni"))).toEqual({ claims: null, approvals: false, external: null });
  });

  it("admin은 전체를 센다", async () => {
    expect(await getNotificationCounts(member("admin"))).toEqual({ nut: 2, sitePublish: 4, dh: 4, dhSales: 5 });
    expect(db.nutClaim.count.mock.lastCall![0].where).toEqual({ periodId: "2026-2", status: { in: ["review", "approved"] } });
    expect(db.candidate.count.mock.lastCall![0].where.reviewOwnerId).toEqual({ not: null });
    expect(dueTodayCount.mock.lastCall![0]).toBeUndefined();
    // 본인이 낸 수정 요청은 스스로 승인할 수 없어 빠진다.
    expect(db.editRequest.count.mock.lastCall![0].where).toEqual({ status: "pending", requesterMemberId: { not: "me" } });
  });

  it("대외협력 팀원은 내게 배정된 것만, 청구서는 내가 낸 검토 대기만 센다", async () => {
    expect(await getNotificationCounts(member("acting", "external_member"))).toEqual({ nut: 2, dh: 4, dhSales: 5 });
    expect(db.nutClaim.count.mock.lastCall![0].where).toEqual({ periodId: "2026-2", status: "review", memberId: "me" });
    expect(db.candidate.count.mock.lastCall![0].where.reviewOwnerId).toBe("me");
    expect(dueTodayCount.mock.lastCall![0]).toBe("me");
  });

  it("알럼나이는 아무것도 세지 않는다", async () => {
    expect(await getNotificationCounts(member("alumni"))).toEqual({});
  });

  it("한 출처가 실패해도 나머지는 보여준다", async () => {
    db.editRequest.count.mockRejectedValue(new Error("down"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await getNotificationCounts(member("acting", "pr_member"))).toEqual({ nut: 2, sitePublish: 3 });
  });
});
