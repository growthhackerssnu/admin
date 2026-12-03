import { z } from "zod";
import type { EngagementActivityType, EngagementSource, OutcomeStatus, PipelineStage, Prisma } from "@/generated/prisma";
import { ApiError } from "@/dh/lib/errors";
import { hasOpsRole, type MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { notionPageUrl, priorityKeys } from "./notionPipelineMap";
import { lostReasons } from "./sales";

type Tx = Prisma.TransactionClient;

// 컨택 단계. 기업 관리 보드의 단계에서 "발굴"(연락 전)만 뺀다.
export const engagementStages = ["contacted", "discussing", "won", "completed", "closed"] as const satisfies readonly PipelineStage[];
// 사람이 고르는 출처. 대협봇(outbound_bot)은 발송 기록에서만 생긴다.
export const manualSources = ["inbound", "referral", "repeat", "other"] as const satisfies readonly EngagementSource[];
// 사람이 남기는 활동. 단계 변경(stage_change)은 서버가 남긴다.
export const manualActivityTypes = ["note", "meeting", "call", "email"] as const satisfies readonly EngagementActivityType[];

/** 대협봇 작업의 수주 결과 → 컨택 단계. 결과 미기록(과거 발송)은 연락함으로 본다. */
export function outcomeStage(outcome: OutcomeStatus | null): PipelineStage {
  switch (outcome) {
    case "in_discussion": return "discussing";
    case "won": return "won";
    case "rejected":
    case "unresolved": return "closed";
    default: return "contacted";
  }
}

export type StageInput = {
  stage: PipelineStage | null;
  stageSetAt: Date | null;
  /** 대협봇 컨택만. 결과와 마지막 결과 기록 시각. */
  outreach?: { outcomeStatus: OutcomeStatus | null; lastOutcomeAt: Date | null } | null;
};

/**
 * 화면에 보일 단계. 직접 등록한 컨택은 저장한 단계 그대로다.
 * 대협봇 컨택은 사람이 바꾼 단계가 그 뒤 결과 기록보다 새로울 때만 쓰고, 아니면 결과로 계산한다.
 */
export function engagementStage({ stage, stageSetAt, outreach }: StageInput): PipelineStage {
  if (!outreach) return stage ?? "contacted";
  if (stage && stageSetAt && (!outreach.lastOutcomeAt || outreach.lastOutcomeAt <= stageSetAt)) return stage;
  return outcomeStage(outreach.outcomeStatus);
}

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => text(max).nullable().optional().transform((v) => (v ? v : null));
const dateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const id = z.string().min(1).max(100);

// 새 관계자(상대 담당자): 이름·직함·이메일·전화.
const newPersonInput = z
  .object({
    name: text(100).min(1),
    title: optionalText(100),
    email: z.string().trim().email().max(320).nullable().optional(),
    phone: optionalText(50),
  })
  .strict();

export const createEngagementInput = z
  .object({
    company: z.union([
      z.object({ id }).strict(),
      z.object({ name: text(200).min(1), description: text(1000).optional() }).strict(),
    ]),
    source: z.enum(manualSources),
    ownerId: id,
    counterpart: z
      .union([z.object({ contactId: id }).strict(), newPersonInput])
      .nullable()
      .optional(),
    startedAt: dateOnly,
    stage: z.enum(engagementStages).default("contacted"),
    targetQuarterId: id.nullable().optional(),
    nextAction: optionalText(500),
    nextActionDueDate: dateOnly.nullable().optional(),
    memo: optionalText(5000),
  })
  .strict();

export const updateEngagementInput = z
  .object({
    // 새 상대 담당자를 이 기업 관계자로 만들고 이 컨택의 상대 담당자로 정한다(컨택 상세에서 바로 추가).
    newCounterpart: newPersonInput.optional(),
    stage: z.enum(engagementStages).optional(),
    source: z.enum(manualSources).optional(),
    ownerId: id.optional(),
    // 담당자 여러 명(첫 사람이 대표). 주면 ownerId 대신 이것으로 바꾼다.
    ownerIds: z.array(id).min(1).max(10).optional(),
    counterpartContactId: id.nullable().optional(),
    targetQuarterId: id.nullable().optional(),
    startedAt: dateOnly.optional(),
    // PATCH라 빠진 항목은 그대로 둔다(빈 문자열·null은 지운다).
    nextAction: text(500).nullable().optional(),
    nextActionDueDate: dateOnly.nullable().optional(),
    // 노션 우선순위의 앞 글자("1"~"5", "-"). null은 지운다.
    priority: z.enum(priorityKeys as [string, ...string[]]).nullable().optional(),
    // 사전조사 담당자(회원). 노션 "사전조사 담당자"에서도 들어온다.
    researcherId: id.nullable().optional(),
    // 확정 뒤 모두싸인 계약·NDA 서명일. null은 지운다.
    contractSignedAt: dateOnly.nullable().optional(),
    // 무산 사유·재연락 시점. 무산 처리는 보통 POST /engagements/{id}/move로 한다(노션 최근 상태 머리말까지).
    lostReason: z.enum(lostReasons).nullable().optional(),
    recontactOn: dateOnly.nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "바꿀 항목이 없습니다.");

export const activityInput = z
  .object({
    type: z.enum(manualActivityTypes),
    body: optionalText(10000),
    occurredAt: z.string().datetime({ offset: true }),
    location: optionalText(500),
    ourAttendeeIds: z.array(id).max(30).default([]),
    theirAttendeeIds: z.array(id).max(30).default([]),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.type === "note" && !v.body) ctx.addIssue({ code: "custom", path: ["body"], message: "메모 내용을 입력해주세요." });
    if (v.type !== "meeting" && v.location)
      ctx.addIssue({ code: "custom", path: ["location"], message: "장소는 미팅에만 적습니다." });
  });

/** "2026-12-01" → 그날 0시(UTC, DB date 컬럼과 같은 값). */
export const parseDate = (value: string) => new Date(`${value}T00:00:00.000Z`);
export const formatDate = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);
/** 한국 시간 오늘 날짜(UTC 0시). 기한 지남 판단 기준이다. */
export const todayKst = (now = new Date()) => parseDate(new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10));

export function parseInput<T extends z.ZodTypeAny>(schema: T, value: unknown, message: string): z.output<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ApiError("VALIDATION_ERROR", issue?.code === "custom" ? issue.message : message, {
      fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [i.path.join(".") || "body", i.message])),
    });
  }
  return parsed.data;
}

type Member = Pick<MemberWithOpsRoles, "id" | "role" | "opsRoles">;
/** 활동 기록은 쓴 사람이나 관리자(admin·대외협력 팀장)만 고치고 지운다. 단계 변경 기록은 자동 이력이라 못 바꾼다. */
export function assertCanEditActivity(member: Member, activity: { authorId: string; type: EngagementActivityType }) {
  if (activity.type === "stage_change") throw new ApiError("STATE_CONFLICT", "단계 변경 기록은 고치거나 지울 수 없습니다.");
  const admin = member.role === "admin" || (member.role === "acting" && hasOpsRole(member, "external_lead"));
  if (!admin && activity.authorId !== member.id)
    throw new ApiError("FORBIDDEN", "작성자나 관리자만 고치거나 지울 수 있습니다.");
}

/**
 * 단계를 바꾸고 활동 기록에 단계 변경을 남긴다. 지금 보이는 단계와 같으면 아무것도 하지 않는다.
 * 반환값은 새 활동 기록(바뀌지 않았으면 null).
 */
export async function changeEngagementStage(
  tx: Tx,
  engagement: { id: string } & StageInput,
  to: PipelineStage,
  actorId: string,
  now = new Date(),
) {
  const from = engagementStage(engagement);
  if (from === to) return null;
  await tx.engagement.update({ where: { id: engagement.id }, data: { stage: to, stageSetAt: now, stageSetById: actorId } });
  return tx.engagementActivity.create({
    data: { engagementId: engagement.id, type: "stage_change", fromStage: from, toStage: to, occurredAt: now, authorId: actorId },
  });
}

/** 단계 계산에 필요한 outreach 정보까지 함께 읽는 include. */
export const engagementInclude = {
  outreach: {
    select: {
      outcomeStatus: true,
      outcomeEvents: { select: { recordedAt: true }, orderBy: { recordedAt: "desc" }, take: 1 },
    },
  },
  counterpartContact: { select: { id: true, name: true, title: true } },
  targetQuarter: { select: { id: true, year: true, quarter: true } },
  company: { select: { id: true, name: true } },
  researcher: { select: { id: true, displayName: true } },
} satisfies Prisma.EngagementInclude;
export type EngagementRow = Prisma.EngagementGetPayload<{ include: typeof engagementInclude }>;

export const stageInputOf = (row: EngagementRow): StageInput => ({
  stage: row.stage,
  stageSetAt: row.stageSetAt,
  outreach: row.outreach
    ? { outcomeStatus: row.outreach.outcomeStatus, lastOutcomeAt: row.outreach.outcomeEvents[0]?.recordedAt ?? null }
    : null,
});

// 대협봇 컨택은 발송 기록이 있는 작업만 보인다(발송을 취소하면 기록이 지워져 다시 발송할 때까지 숨는다).
export const visibleEngagementWhere: Prisma.EngagementWhereInput = {
  OR: [{ outreachId: null }, { outreach: { sentMessages: { some: {} } } }],
};

/** 대표 담당자 + 함께 맡는 담당자(중복 없이, 대표가 먼저). */
export const ownerIdsOf = (row: { ownerId: string; coOwnerIds?: string[] | null }) => [...new Set([row.ownerId, ...(row.coOwnerIds ?? [])])];

/** 이 사람이 맡은 컨택(대표든 함께든). */
export const ownedBy = (memberId: string): Prisma.EngagementWhereInput => ({
  OR: [{ ownerId: memberId }, { coOwnerIds: { has: memberId } }],
});

export function serializeEngagement(row: EngagementRow, names: Map<string, string>) {
  return {
    id: row.id,
    company: row.company,
    source: row.source,
    outreachId: row.outreachId,
    stage: engagementStage(stageInputOf(row)),
    owner: { id: row.ownerId, name: names.get(row.ownerId) ?? "담당자 미확인" },
    owners: ownerIdsOf(row).map((id) => ({ id, name: names.get(id) ?? "담당자 미확인" })),
    counterpart: row.counterpartContact,
    targetQuarter: row.targetQuarter ? `${row.targetQuarter.year}-Q${row.targetQuarter.quarter}` : null,
    targetQuarterId: row.targetQuarterId,
    startedAt: row.startedAt.toISOString(),
    nextAction: row.nextAction,
    nextActionDueDate: formatDate(row.nextActionDueDate),
    priority: row.priority,
    projectKinds: row.projectKinds,
    notes: row.notes,
    latestStatus: row.latestStatus,
    notionUrl: row.notionPageId ? notionPageUrl(row.notionPageId) : null,
    preResearch: row.preResearch ?? null,
    preResearchAt: row.preResearchAt?.toISOString() ?? null,
    notionSyncError: row.notionSyncError,
    researcher: row.researcher ? { id: row.researcher.id, name: row.researcher.displayName } : null,
    lostReason: row.lostReason,
    recontactOn: formatDate(row.recontactOn),
    contractSignedAt: formatDate(row.contractSignedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

type ActivityRow = Prisma.EngagementActivityGetPayload<object>;
export function serializeActivity(row: ActivityRow, names: Map<string, string>, contacts: Map<string, string>) {
  return {
    id: row.id,
    engagementId: row.engagementId,
    type: row.type,
    body: row.body,
    occurredAt: row.occurredAt.toISOString(),
    location: row.location,
    ourAttendees: row.ourAttendeeIds.map((id) => ({ id, name: names.get(id) ?? "알 수 없음" })),
    theirAttendees: row.theirAttendeeIds.map((id) => ({ id, name: contacts.get(id) ?? "알 수 없음" })),
    fromStage: row.fromStage,
    toStage: row.toStage,
    author: { id: row.authorId, name: names.get(row.authorId) ?? "알 수 없음" },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** 회원 id → 이름. 없는 id는 빠진다. */
export async function memberNames(db: Tx, ids: Iterable<string>) {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map<string, string>();
  const rows = await db.member.findMany({ where: { id: { in: unique } }, select: { id: true, displayName: true } });
  return new Map(rows.map((m) => [m.id, m.displayName]));
}

/** 참석자·담당자 id가 실제 회원·이 기업의 상대 담당자인지 확인한다(id 목록이라 DB가 검사하지 않는다). */
/**
 * 지금 대외협력 팀(팀장 포함)의 활동 회원. 직책은 core.member_ops_roles에 있고 alumni로 내리면 지워지므로
 * "활동 중 + 대외협력 팀장·팀원 직책"이 곧 지금 팀이다. GET /members?team=external(담당자 고르기 목록)과
 * 컨택 담당자·사전조사 담당자 저장 검사가 이 조건 하나를 같이 쓴다.
 */
export const externalTeamWhere: Prisma.MemberWhereInput = {
  active: true,
  opsRoles: { some: { opsRole: { in: ["external_lead", "external_member"] } } },
};

/**
 * 지금 대외협력팀장(재수주·이전 시즌에서 넘어온 컨택의 기본 담당자). 팀장 권한이 여럿이면(다음 기수 팀장이 미리 있는 때)
 * 기수가 가장 앞선 사람 — 지금 운영 기수의 팀장이다.
 */
export async function externalLeadId(db: Pick<Tx, "member" | "peopleDirectory">): Promise<string | null> {
  const leads = await db.member.findMany({
    where: { active: true, opsRoles: { some: { opsRole: "external_lead" } } },
    select: { id: true, displayName: true },
  });
  if (leads.length <= 1) return leads[0]?.id ?? null;
  const cohorts = await db.peopleDirectory.findMany({
    where: { claimedByMemberId: { in: leads.map((l) => l.id) } },
    select: { claimedByMemberId: true, cohort: true },
  });
  const cohortOf = (id: string) => Number(cohorts.find((c) => c.claimedByMemberId === id)?.cohort.match(/\d+/)?.[0] ?? Infinity);
  return [...leads].sort((a, b) => cohortOf(a.id) - cohortOf(b.id) || a.displayName.localeCompare(b.displayName, "ko"))[0]!.id;
}

/** 담당자·사전조사 담당자로 새로 고른 사람이 모두 지금 대외협력 팀원(팀장 포함)인지 확인한다. */
export async function assertExternalTeam(db: Pick<Tx, "member">, memberIds: string[]) {
  const ids = [...new Set(memberIds)];
  if (!ids.length) return;
  const count = await db.member.count({ where: { id: { in: ids }, ...externalTeamWhere } });
  if (count !== ids.length)
    throw new ApiError("VALIDATION_ERROR", "지금 활동 중인 대외협력 팀원(팀장 포함)만 담당자로 정할 수 있습니다.");
}

export async function assertPeople(
  db: Tx,
  companyId: string,
  { memberIds = [], contactIds = [] }: { memberIds?: string[]; contactIds?: string[] },
) {
  const [members, contacts] = await Promise.all([
    memberIds.length ? db.member.count({ where: { id: { in: [...new Set(memberIds)] } } }) : 0,
    contactIds.length ? db.contact.count({ where: { id: { in: [...new Set(contactIds)] }, companyId } }) : 0,
  ]);
  if (members !== new Set(memberIds).size) throw new ApiError("VALIDATION_ERROR", "회원을 다시 선택해주세요.");
  if (contacts !== new Set(contactIds).size) throw new ApiError("VALIDATION_ERROR", "상대 담당자를 다시 선택해주세요.");
}

/** 기업에 새 관계자를 만든다(이메일이 있으면 연락처도). 컨택 만들기·고치기가 같이 쓴다. */
export async function createCounterpartContact(
  tx: Prisma.TransactionClient,
  companyId: string,
  person: z.infer<typeof newPersonInput>,
) {
  const contact = await tx.contact.create({
    data: { companyId, name: person.name, title: person.title, phone: person.phone },
  });
  const address = person.email?.toLowerCase();
  // 같은 주소가 이미 이 기업에 있으면(다른 관계자 것일 수도 있다) 새로 만들지 않는다.
  if (address && !(await tx.contactEndpoint.findFirst({ where: { companyId, channel: "email", address } })))
    await tx.contactEndpoint.create({
      data: { companyId, contactId: contact.id, channel: "email", address, discoveryMethod: "user_provided", ownershipStatus: "supported" },
    });
  return contact;
}
