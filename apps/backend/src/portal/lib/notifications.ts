import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { canReviewEditRequests } from "@/hr/lib/auth";
import { canEditFinance } from "@/nut/lib/respond";
import { resolvePeriodId } from "@/nut/lib/financeRepository";
import { loadProjectRequests } from "@/pr/projectRequests";
import { pagesAwaitingPublish } from "@/pr/sitePublish";
import { hasOpsRole, type MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { dueSoonCounts } from "@/opsTasks/tasks";
import { recruitTodo } from "@/hr/lib/recruit";

// 사이드바 알림 배지. "이 사람이 지금 처리해야 할 일"을 사이드바 화면(AppKey)별 개수로 센다.
// 화면 키는 packages/ui-shell의 AppKey와 같다(nut·sitePublish·dh·dhSales·팀 홈 dhHome 등).
// admin은 모든 계정의 알림을 본다 — "내게 배정된 것" 대신 전체 개수.
// 누가 무엇을 보는지는 notificationPlan 한 곳에서 정하고, 실제 세기는 getNotificationCounts가 한다.

export type NotificationKey = "nut" | "sitePublish" | "dh" | "dhSales" | "dhHome" | "hrHome" | "prHome" | "nutHome" | "recruit";
export type NotificationCounts = Partial<Record<NotificationKey, number>>;

type Scope = "all" | "mine" | null;

export type NotificationPlan = {
  // 청구서: all = 처리할 청구서 전부(검토·승인 대기), mine = 내가 낸 청구서 중 검토 대기. NUT 화면의 청구서 탭 배지와 같은 규칙.
  claims: Scope;
  // 승인 요청(그핵드인 수정 요청 + 프로젝트 공개 소개 요청). 본인이 낸 수정 요청은 스스로 승인할 수 없어 뺀다.
  approvals: boolean;
  // 대협봇: all = 담당자가 있는 모든 작업, mine = 내게 배정된 작업.
  external: Scope;
};

export function notificationPlan(member: MemberWithOpsRoles): NotificationPlan {
  const isAdmin = member.role === "admin";
  const acting = member.role === "acting";
  return {
    claims: canEditFinance(member) ? "all" : acting ? "mine" : null,
    approvals: canReviewEditRequests(member),
    external: isAdmin ? "all" : acting && hasOpsRole(member, "external_lead", "external_member") ? "mine" : null,
  };
}

// 실패한 출처는 0으로 두고 기록만 한다 — 알림 하나 때문에 사이드바 전체가 비지 않게.
async function safe(label: string, run: () => Promise<number>): Promise<number> {
  try {
    return await run();
  } catch (err) {
    console.error(`[notifications] ${label} 개수를 세지 못했습니다.`, err);
    return 0;
  }
}

// 발송했거나 결과가 기록된 연락 업무. 이런 업무가 있으면 후보는 회신 대기 이후 단계다(stage.ts companyStage).
const sentOutreach: Prisma.OutreachWhereInput = { OR: [{ sendStatus: "sent" }, { outcomeStatus: { not: null } }] };

export async function getNotificationCounts(member: MemberWithOpsRoles): Promise<NotificationCounts> {
  const plan = notificationPlan(member);
  const counts: NotificationCounts = {};
  const jobs: Promise<void>[] = [];
  const put = (key: NotificationKey, label: string, run: () => Promise<number>) =>
    jobs.push(safe(label, run).then((n) => void (counts[key] = (counts[key] ?? 0) + n)));

  if (plan.claims) {
    const claims = plan.claims;
    // NUT 화면이 처음 여는 반기(지금 반기)와 같은 반기만 센다 — 사이드바 숫자와 청구서 탭 숫자가 같게.
    put("nut", "청구서", async () =>
      prisma.nutClaim.count({
        where:
          claims === "all"
            ? { periodId: await resolvePeriodId(null), status: { in: ["review", "approved"] } }
            : { periodId: await resolvePeriodId(null), status: "review", memberId: member.id },
      }),
    );
  }

  if (plan.approvals) {
    // 미리보기·공개(예전 승인 요청을 합쳤다): 프로필 변경 + 프로젝트 변경 + 공개 대기 중인 페이지 변경.
    put("sitePublish", "그핵드인 수정 요청", () =>
      prisma.editRequest.count({ where: { status: "pending", requesterMemberId: { not: member.id } } }),
    );
    put("sitePublish", "페이지 공개 대기", () => pagesAwaitingPublish());
    put("sitePublish", "프로젝트 소개 요청", async () =>
      (await loadProjectRequests()).filter((r) => r.status === "pending").length,
    );
  }

  if (plan.external) {
    const owner = plan.external === "all" ? { not: null } : member.id;
    // 신규 기업 발굴: 담당자 차례인 후보 — 검토 중(조사 완료, 아직 판단 전)과 발송 준비(승인, 아직 안 보냄).
    put("dh", "대협봇 담당 후보", () =>
      prisma.candidate.count({
        where: {
          reviewOwnerId: owner,
          autoExcludedAt: null,
          outreaches: { none: sentOutreach },
          OR: [
            { researchStatus: "ready", reviewStatus: { in: ["unreviewed", "reviewing"] } },
            { reviewStatus: "approved" },
          ],
        },
      }),
    );
    // 수주 관리 배지는 "할 일"을 없애면서 뺐다(2026-12-03).
  }

  // 지원자 검토: 내게 배정된 서류 문제를 아직 다 안 매긴 지원자 + 오늘 내 면접인데 점수를 안 낸 지원자
  // (리크루팅 기간이 아니면 늘 0이라 0이면 키를 넣지 않는다)
  if (member.role === "acting")
    jobs.push(
      safe("지원자 검토", async () => {
        const t = await recruitTodo(member);
        return t.document + t.interviewToday;
      }).then((n) => void (n && (counts.recruit = n))),
    );

  // 팀 홈: 1주일 안에 해야 하는(지난 것 포함) 내 업무. 관리자 계정은 담당자가 될 수 없어 보통 0이다.
  jobs.push(
      safe("팀 홈 1주일 안 할 일", async () => {
        Object.assign(counts, await dueSoonCounts(member));
        return 0;
      }).then(() => undefined),
    );

  await Promise.all(jobs);
  return counts;
}
