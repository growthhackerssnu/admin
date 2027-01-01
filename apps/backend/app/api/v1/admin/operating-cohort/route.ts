import { z } from "zod";
import { inngest } from "@/dh/inngest/client";
import { prisma } from "@/lib/prisma";
import { withApiHandler } from "@/portal/lib/apiHandler";
import { requireAdmin } from "@/portal/lib/auth";
import { COHORT_SWITCH_EVENT, readCohortSwitch, startCohortSwitch } from "@/portal/lib/cohortSwitch";
import { ApiError, successBody } from "@/portal/lib/errors";
import { loadOperatingCohort } from "@/pr/site";

const serialize = async () => {
  const [cohort, sync] = await Promise.all([loadOperatingCohort(), readCohortSwitch()]);
  const { backup: _, ...status } = sync ?? { backup: null };
  return { cohort, notion: sync ? status : null };
};

// GET /api/v1/admin/operating-cohort — 지금 운영 기수와 마지막 Notion 전환의 진행 상태.
export const GET = withApiHandler(async (_req, { member, requestId }) => {
  requireAdmin(member);
  return { body: successBody(await serialize(), requestId) };
});

// PUT /api/v1/admin/operating-cohort { cohort } — 운영 기수를 바꾼다. 회원의 권한·직책은 그대로다(졸업은 PATCH /admin/members/role).
// 홈페이지 회장단·대협 발신자·모집 기수가 바로 따라 바뀌고, Notion 보기 필터와 회의록 템플릿은 뒤에서 바뀐다.
// 같은 기수를 다시 보내면 마지막 Notion 전환을 다시 돌린다(실패했을 때).
export const PUT = withApiHandler(async (req, { member, requestId }) => {
  requireAdmin(member);
  const parsed = z.object({ cohort: z.number().int().min(1).max(200) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "운영 기수를 확인하세요.");
  const to = parsed.data.cohort;
  const [current, last, acting] = await Promise.all([
    loadOperatingCohort(),
    readCohortSwitch(),
    prisma.member.count({ where: { active: true, role: "acting", claimedPersonEntry: { cohortNormalized: String(to) } } }),
  ]);
  if (!acting) throw new ApiError("VALIDATION_ERROR", `${to}기에 acting 회원이 없습니다.`);
  const from = current !== to ? current : last?.to === to ? last.from : null;
  if (from === null) throw new ApiError("VALIDATION_ERROR", `이미 ${to}기가 운영 기수입니다.`);

  await prisma.$transaction(async (tx) => {
    const rows = await tx.prSiteContent.findMany({ where: { key: { in: ["home", "home:draft"] } } });
    if (!rows.some((r) => r.key === "home")) throw new ApiError("VALIDATION_ERROR", "홈페이지 내용이 아직 없어 운영 기수를 저장할 수 없습니다.");
    for (const row of rows) await tx.prSiteContent.update({ where: { key: row.key }, data: { data: { ...(row.data as object), term: { cohort: to } } } });
  });
  await startCohortSwitch(from, to);
  await inngest.send({ name: COHORT_SWITCH_EVENT, data: { from, to } });
  return { body: successBody(await serialize(), requestId) };
});
