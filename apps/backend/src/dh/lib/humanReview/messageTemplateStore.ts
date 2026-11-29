import type { Prisma } from "@/generated/prisma";
import { SOCIETY_EMAIL, suggestTemplate, type TemplateKind } from "@/dh/lib/humanReview/messageTemplate";
import { currentOperatingCohort } from "@/nut/lib/attendance";
import { settingsFrom } from "@/pr/site";

type Tx = Prisma.TransactionClient;

const currentVersionInclude = {
  versions: {
    orderBy: { version: "desc" },
    take: 1,
    include: { createdBy: { select: { displayName: true } } },
  },
} satisfies Prisma.MessageTemplateInclude;

type TemplateRow = Prisma.MessageTemplateGetPayload<{ include: typeof currentVersionInclude }>;

export function serializeTemplate(row: TemplateRow) {
  // currentVersion이 0이면 아직 내용이 없는 빈 양식이다.
  const current = row.currentVersion > 0 ? row.versions[0] : undefined;
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    version: row.currentVersion,
    subject: current?.subject ?? "",
    body: current?.body ?? "",
    aiInstructions: (current?.aiInstructions ?? {}) as Record<string, string>,
    updatedAt: current ? current.createdAt.toISOString() : null,
    updatedBy: current?.createdBy?.displayName ?? null,
  };
}

export async function listTemplates(tx: Tx, kind?: TemplateKind) {
  return tx.messageTemplate.findMany({
    where: kind ? { kind } : undefined,
    include: currentVersionInclude,
    orderBy: [{ kind: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

export async function getTemplate(tx: Tx, id: string) {
  return tx.messageTemplate.findUnique({ where: { id }, include: currentVersionInclude });
}

// 메일 끝에 들어가는 발신 정보. 인수인계 기간엔 두 기수의 팀장이 함께 있어 운영 기수(/pr에서 정한 "운영 기수",
// 정한 적이 없으면 acting 중 가장 오래된 기수)의 팀장을 쓴다. 그 기수 팀장이 없으면 가장 최근 기수의 팀장.
// 전화번호는 노션 명단에서 동기화한 값이다.
export async function loadSender(tx: Tx) {
  const [rows, site, acting] = await Promise.all([
    tx.memberOpsRole.findMany({
      where: { opsRole: "external_lead", member: { active: true, role: "acting" } },
      orderBy: { cohort: { sort: "desc", nulls: "last" } },
      select: { cohort: true, member: { select: { displayName: true, claimedPersonEntry: { select: { phone: true } } } } },
    }),
    tx.prSiteContent.findUnique({ where: { key: "home" }, select: { data: true } }),
    tx.member.findMany({
      where: { active: true, role: "acting" },
      select: { claimedPersonEntry: { select: { cohortNormalized: true } } },
    }),
  ]);
  // 홈페이지와 같은 기준: 정한 운영 기수, 없으면 acting 중 가장 오래된 기수(새 기수는 선출만 됐고 임기 전), 그것도 없으면 날짜.
  const actingCohorts = acting.map((m) => Number(m.claimedPersonEntry?.cohortNormalized)).filter((c) => Number.isInteger(c) && c > 0);
  const operating =
    settingsFrom(site?.data).termCohort ?? (actingCohorts.length ? Math.min(...actingCohorts) : currentOperatingCohort());
  const row = pickSenderRow(rows, operating);
  return {
    leadName: row?.member.displayName ?? null,
    leadPhone: row?.member.claimedPersonEntry?.phone?.trim() || null,
    email: SOCIETY_EMAIL,
  };
}


/** rows: 최근 기수부터. 운영 기수의 팀장, 없으면 맨 앞(가장 최근 기수). */
export function pickSenderRow<T extends { cohort: number | null }>(rows: T[], operatingCohort: number) {
  return rows.find((row) => row.cohort === operatingCohort) ?? rows[0];
}

// 이 작업에 기본으로 쓸 양식. 과거 컨택은 직전 연락의 결과에 맞춰 고른다.
export async function suggestedTemplateId(
  tx: Tx,
  kind: TemplateKind,
  previousOutreachId: string | null,
): Promise<string | null> {
  const [templates, previous] = await Promise.all([
    tx.messageTemplate.findMany({
      where: { kind },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { id: true, key: true, currentVersion: true },
    }),
    previousOutreachId
      ? tx.outreach.findUnique({
          where: { id: previousOutreachId },
          select: {
            outcomeStatus: true,
            outcomeEvents: { where: { revisitCondition: { not: null } }, select: { id: true }, take: 1 },
          },
        })
      : null,
  ]);
  return suggestTemplate(
    templates,
    previous ? { outcome: previous.outcomeStatus, hasRevisitCondition: previous.outcomeEvents.length > 0 } : null,
  )?.id ?? null;
}
