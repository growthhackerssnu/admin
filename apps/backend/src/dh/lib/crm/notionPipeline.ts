// 노션 "프로젝트 수주 현황" DB ↔ 컨택(dh.engagements) 양방향 동기화. 매핑·병합 규칙은 notionPipelineMap.ts.
//
//   노션 → 앱  syncFromNotion(): 10분마다(Inngest) + 기업 관리의 "노션에서 가져오기". 행마다 기업을 찾거나 만들고,
//              notion_page_id로 이어진 컨택을 찾거나(없으면 같은 기업의 연결 안 된 컨택을 잇거나) 새로 만든다.
//   앱 → 노션  pushEngagement(): 컨택·활동을 저장한 뒤 큐(queueNotionPush)로 비동기 실행. 이어진 행이면 같은 병합으로
//              맞추고, 없으면 대상(미팅 잡힘·논의 중 이상·인바운드/소개)일 때 행을 만든다. 실패는 notion_sync_error에 남긴다.
//
// 노션 키: NOTION_DH_PIPELINE_API_KEY(없으면 NOTION_API_KEY). DB: NOTION_DH_PIPELINE_DATABASE_ID(기본값은 대외협력팀의 DB).
import { versioned } from "@/lib/versionedCache";
import { Client } from "@notionhq/client";
import type { Prisma, PrismaClient } from "@/generated/prisma";
import { inngest } from "@/dh/inngest/client";
import { callNotionRateLimited } from "@/hr/lib/notion";
import { findCompanyPage } from "@/hr/lib/projectNotion";
import { changeEngagementStage, engagementInclude, engagementStage, stageInputOf, visibleEngagementWhere } from "./engagement";
import {
  cleanCompanyName,
  currentMeeting,
  emptyFields,
  matchCompany,
  matchMember,
  mergeFields,
  nameCandidates,
  notionFields,
  parseRow,
  parseSeason,
  parseSynced,
  planMeeting,
  seasonLabel,
  shouldCreateNotionRow,
  skipReason,
  statusToStage,
  syncKeys,
  toNotionProperties,
  unwrittenToNotion,
  type CompanyRef,
  type MeetingPlan,
  type MemberRef,
  type MergeResult,
  type PipelineRow,
  type SyncFields,
} from "./notionPipelineMap";

type Db = PrismaClient | Prisma.TransactionClient;
type Page = Parameters<typeof parseRow>[0];

export const DEFAULT_PIPELINE_DATABASE_ID = "3ae40bd1-0676-8010-9cea-f7731cddcdf7";
export const pipelineDatabaseId = () => process.env.NOTION_DH_PIPELINE_DATABASE_ID?.trim() || DEFAULT_PIPELINE_DATABASE_ID;
export const NOT_CONNECTED_MESSAGE =
  "노션 수주 현황 DB에 연결 안 됨 — 대외협력팀 페이지에서 연결(Connections)에 admin 연동을 추가하세요";

let cachedClient: Client | null = null;
function pipelineClient(): Client {
  if (cachedClient) return cachedClient;
  const auth = process.env.NOTION_DH_PIPELINE_API_KEY?.trim() || process.env.NOTION_API_KEY?.trim();
  if (!auth) throw new Error("NOTION_DH_PIPELINE_API_KEY 또는 NOTION_API_KEY가 설정되지 않았습니다.");
  cachedClient = new Client({ auth });
  return cachedClient;
}
export const notion = <T>(fn: (c: Client) => Promise<T>) => callNotionRateLimited(() => fn(pipelineClient()));

/** 노션 오류 → 사람이 읽을 문장. 연결 안 됨(404)은 설정 안내 문구. */
export function pipelineErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code;
  if (code === "object_not_found" || code === "restricted_resource" || code === "unauthorized") return NOT_CONNECTED_MESSAGE;
  if (code === "validation_error") return "노션 DB 속성 이름·형식이 바뀌었는지 확인해 주세요.";
  if (code === "rate_limited") return "노션 요청이 많아 잠시 뒤 다시 시도합니다.";
  return (err as Error)?.message?.slice(0, 300) || "노션에 쓰지 못했습니다.";
}

// --- 연결 상태 ---
export type PipelineStatus =
  | { connected: true; databaseId: string; title: string }
  | { connected: false; databaseId: string; message: string };
let statusCache: { at: number; value: PipelineStatus } | null = null;
let loggedDisconnected = false;

/** DB를 읽을 수 있는지. 5분 캐시. 연결 안 됨은 프로세스당 한 번만 로그를 남긴다. */
export async function pipelineStatus(fresh = false): Promise<PipelineStatus> {
  if (!fresh && statusCache && Date.now() - statusCache.at < 5 * 60_000) return statusCache.value;
  const databaseId = pipelineDatabaseId();
  let value: PipelineStatus;
  try {
    const db = await notion((c) => c.databases.retrieve({ database_id: databaseId }));
    const title = ("title" in db ? db.title : []).map((t) => t.plain_text).join("") || "프로젝트 수주 현황";
    value = { connected: true, databaseId, title };
    loggedDisconnected = false;
  } catch (err) {
    value = { connected: false, databaseId, message: pipelineErrorMessage(err) };
    if (!loggedDisconnected) console.error("[notionPipeline] 수주 현황 DB에 연결하지 못했습니다", (err as { code?: string })?.code, (err as Error)?.message);
    loggedDisconnected = true;
  }
  statusCache = { at: Date.now(), value };
  return value;
}

export async function fetchPipelineRows(): Promise<Page[]> {
  const pages: Page[] = [];
  let cursor: string | undefined;
  do {
    const res = await notion((c) => c.databases.query({ database_id: pipelineDatabaseId(), start_cursor: cursor, page_size: 100 }));
    pages.push(...(res.results.filter((r) => "properties" in r) as unknown as Page[]));
    cursor = res.has_more ? (res.next_cursor ?? undefined) : undefined;
  } while (cursor);
  return pages;
}

// --- 앱 쪽 상태 ---
export const stateInclude = {
  ...engagementInclude,
  counterpartContact: {
    select: {
      id: true,
      name: true,
      title: true,
      phone: true,
      linkedinUrl: true,
      endpoints: { where: { channel: "linkedin" }, orderBy: { createdAt: "desc" }, take: 1, select: { address: true } },
    },
  },
  activities: { where: { type: "meeting" }, select: { id: true, occurredAt: true, updatedAt: true } },
} satisfies Prisma.EngagementInclude;
export type EngagementState = Prisma.EngagementGetPayload<{ include: typeof stateInclude }>;

export function appFields(e: EngagementState, now: Date): SyncFields {
  const cp = e.counterpartContact;
  return {
    stage: engagementStage(stageInputOf(e)),
    priority: (e.priority as SyncFields["priority"]) ?? null,
    quarter: e.targetQuarter ? seasonLabel(e.targetQuarter.year, e.targetQuarter.quarter) : null,
    meetingAt: currentMeeting(e.activities, now)?.occurredAt.toISOString() ?? null,
    projectKinds: e.projectKinds,
    notes: e.notes,
    latestStatus: e.latestStatus,
    phone: cp?.phone ?? null,
    linkedin: cp?.endpoints[0]?.address ?? cp?.linkedinUrl ?? null,
  };
}
const appEditedAt = (e: EngagementState) =>
  new Date(Math.max(+e.updatedAt, ...e.activities.map((a) => +a.updatedAt)));

// --- 계획(읽기만) ---
export type SyncContext = {
  db: Db;
  companies: CompanyRef[];
  members: MemberRef[];
  actorId: string;
  now: Date;
  /** 기업 relation 페이지 제목. 못 읽으면 null. */
  companyPageTitle: (pageId: string) => Promise<string | null>;
  /** 이번 실행에서 이미 노션 행에 이은 컨택(같은 컨택을 두 행에 잇지 않게). */
  claimed: Set<string>;
};

export type RowPlan =
  | { kind: "skip"; row: PipelineRow; reason: string }
  | {
      kind: "sync";
      row: PipelineRow;
      company: CompanyRef | { create: string };
      /** null이면 새로 만든다. */
      engagement: EngagementState | null;
      /** 연결 안 된 기존 컨택을 이번에 잇는다. */
      link: boolean;
      merge: MergeResult;
      meeting: MeetingPlan;
      attendeeIds: string[];
      /** 담당자들(첫 사람이 대표). 노션 참석자 → 없으면 사전조사 담당자 → 없으면 기본 담당자. */
      ownerIds: string[];
      ownerMatched: boolean;
      /** 노션 참석자가 지난번과 달라졌으면 담당자를 노션에 맞춘다. */
      ownersChanged: boolean;
      attendeeNotionIds: string[];
      startedAt: Date | null;
      /** 노션 사전조사 담당자 → 컨택 researcher_id. undefined면 그대로 둔다(노션 → 앱 한 방향). */
      researcherId: string | undefined;
      /** 노션 사전조사 담당자 id들. notion_synced_values.researchers에 남겨 다음 번에 바뀌었는지 가른다. */
      researcherNotionIds: string[];
    };

export async function planRow(ctx: SyncContext, row: PipelineRow): Promise<RowPlan> {
  const reason = skipReason(row);
  if (reason) return { kind: "skip", row, reason };
  const linked = await ctx.db.engagement.findUnique({ where: { notionPageId: row.pageId }, include: stateInclude });
  let company: CompanyRef | { create: string };
  let engagement: EngagementState | null = linked;
  if (linked) company = { id: linked.company.id, name: linked.company.name, aliases: [] };
  else {
    const relationTitles = (await Promise.all(row.companyPageIds.map(ctx.companyPageTitle))).filter((t): t is string => Boolean(t));
    const names = [...relationTitles.flatMap(nameCandidates), ...nameCandidates(row.title)];
    const found = matchCompany(names, ctx.companies);
    company = found ?? { create: cleanCompanyName(relationTitles[0] ?? row.title) };
    if (found && !found.id.startsWith("new:")) {
      const open = (
        await ctx.db.engagement.findMany({
          where: { companyId: found.id, notionPageId: null, ...visibleEngagementWhere },
          include: stateInclude,
          orderBy: [{ startedAt: "desc" }, { id: "desc" }],
        })
      ).filter((e) => !ctx.claimed.has(e.id));
      // 같은 수주 시즌의 컨택(대협봇 포함)을 먼저, 없으면 분기 없이 직접 등록한 컨택을 잇는다.
      engagement =
        open.find((e) => e.targetQuarter && row.seasons.includes(seasonLabel(e.targetQuarter.year, e.targetQuarter.quarter))) ??
        open.find((e) => !e.targetQuarter && !e.outreachId) ??
        null;
    }
  }
  if (engagement) ctx.claimed.add(engagement.id);
  const link = Boolean(engagement && !linked);
  const app = engagement ? appFields(engagement, ctx.now) : emptyFields;
  const base = linked ? parseSynced(linked.notionSyncedValues) : null;
  const merge = mergeFields(base, app, notionFields(row), row.lastEditedAt, engagement ? appEditedAt(engagement) : new Date(0));
  const meeting = merge.toApp.meetingAt ? planMeeting(engagement?.activities ?? [], merge.toApp.meetingAt, ctx.now) : { kind: "none" as const };
  const attendeeIds = [...new Set(row.attendees.map((u) => matchMember(u, ctx.members)).filter((id): id is string => Boolean(id)))];
  // 담당자 = 미팅 참석자 모두(사전조사 담당자와는 다른 역할). 참석자가 없을 때만 사전조사 담당자.
  const researcherUser = row.researchers.map((u) => matchMember(u, ctx.members)).find(Boolean);
  const ownerIds = attendeeIds.length ? attendeeIds : researcherUser ? [researcherUser] : [];
  const attendeeNotionIds = row.attendees.map((u) => u.id).sort();
  const prevAttendees = (linked?.notionSyncedValues as { attendees?: string[] } | null)?.attendees;
  const ownersChanged =
    attendeeIds.length > 0 && (!prevAttendees || [...prevAttendees].sort().join() !== attendeeNotionIds.join());
  // 사전조사 담당자: 노션 사람 → 회원. 노션 쪽이 지난번과 달라졌을 때만 옮긴다(앱에서 바꾼 값을 매번 덮지 않게).
  // 노션 사람 칸은 노션 사용자 id가 있어야 써서 앱 → 노션으로는 쓰지 않는다. 노션에서 지운 값은 앱에 남긴다.
  const researcherNotionIds = row.researchers.map((u) => u.id).sort();
  const prevResearchers = (linked?.notionSyncedValues as { researchers?: string[] } | null)?.researchers;
  const researcherChanged = !prevResearchers || [...prevResearchers].sort().join() !== researcherNotionIds.join();
  const researcherMatch = row.researchers.map((u) => matchMember(u, ctx.members)).find(Boolean) ?? undefined;
  const researcherId = researcherChanged && researcherMatch && researcherMatch !== engagement?.researcherId ? researcherMatch : undefined;
  const startedAt =
    row.firstReplyAt && (!engagement || row.firstReplyAt < engagement.startedAt) ? row.firstReplyAt : null;
  return {
    kind: "sync",
    row,
    company,
    engagement,
    link,
    merge,
    meeting,
    attendeeIds,
    ownerIds: ownerIds.length ? ownerIds : [ctx.actorId],
    ownerMatched: ownerIds.length > 0,
    ownersChanged,
    attendeeNotionIds,
    startedAt,
    researcherId,
    researcherNotionIds,
  };
}

// --- 적용(앱 쓰기) ---
async function quarterId(tx: Prisma.TransactionClient, label: string) {
  const season = parseSeason(label);
  if (!season) return null;
  const row = await tx.targetQuarter.upsert({ where: { year_quarter: season }, create: season, update: {}, select: { id: true } });
  return row.id;
}

/** 상대 담당자의 전화·링크드인을 맞춘다. 상대 담당자가 없으면 "담당자"를 만들어 잇는다. */
async function applyContact(
  tx: Prisma.TransactionClient,
  engagementId: string,
  companyId: string,
  current: EngagementState["counterpartContact"],
  phone: string | null | undefined,
  linkedin: string | null | undefined,
) {
  if (!phone && !linkedin) return;
  let contactId = current?.id;
  if (!contactId) {
    contactId = (await tx.contact.create({ data: { companyId, name: "담당자", phone: phone ?? null }, select: { id: true } })).id;
    await tx.engagement.update({ where: { id: engagementId }, data: { counterpartContactId: contactId } });
  } else if (phone) await tx.contact.update({ where: { id: contactId }, data: { phone } });
  if (linkedin) {
    const exists = await tx.contactEndpoint.findFirst({ where: { companyId, channel: "linkedin", address: linkedin } });
    if (!exists)
      await tx.contactEndpoint.create({
        data: { companyId, contactId, channel: "linkedin", address: linkedin, discoveryMethod: "user_provided", ownershipStatus: "supported" },
      });
  }
}

export async function applyPlan(
  tx: Prisma.TransactionClient,
  plan: Extract<RowPlan, { kind: "sync" }>,
  ctx: Pick<SyncContext, "actorId" | "now">,
  syncError: string | null = null,
): Promise<{ engagementId: string; companyId: string }> {
  const { row, merge } = plan;
  const toApp = merge.toApp;
  const companyId =
    "id" in plan.company
      ? plan.company.id
      : (await tx.company.create({ data: { name: plan.company.create }, select: { id: true } })).id;
  let engagementId: string;
  if (!plan.engagement) {
    engagementId = (
      await tx.engagement.create({
        data: {
          companyId,
          // 노션만으로는 인바운드·소개를 가를 수 없어 기타로 둔다. 같은 시즌 대협봇 컨택이 있으면 위에서 그 컨택을 이었다.
          source: "other",
          ownerId: plan.ownerIds[0]!,
          coOwnerIds: plan.ownerIds.slice(1),
          stage: toApp.stage ?? "contacted",
          stageSetAt: ctx.now,
          stageSetById: ctx.actorId,
          startedAt: plan.startedAt ?? row.createdAt,
          createdById: ctx.actorId,
          notionPageId: row.pageId,
          researcherId: plan.researcherId ?? null,
        },
        select: { id: true },
      })
    ).id;
  } else {
    engagementId = plan.engagement.id;
    if (plan.link) await tx.engagement.update({ where: { id: engagementId }, data: { notionPageId: row.pageId } });
    // 처음엔 노션에 사람이 없어 기본 담당자로 들어갔다가 나중에 노션에 담당자가 채워지면 따라간다.
    // 노션 참석자가 바뀌면(처음 동기화 포함) 담당자를 참석자로 맞춘다. 앱에서 바꾼 담당자는 참석자가 다시 바뀔 때까지 둔다.
    // 처음엔 노션에 사람이 없어 기본 담당자로 들어갔다가 나중에 사전조사 담당자가 채워져도 따라간다.
    if (
      plan.ownersChanged ||
      (plan.ownerMatched && plan.engagement.ownerId === ctx.actorId && plan.ownerIds[0] !== ctx.actorId)
    )
      await tx.engagement.update({
        where: { id: engagementId },
        data: { ownerId: plan.ownerIds[0]!, coOwnerIds: plan.ownerIds.slice(1) },
      });
    if (toApp.stage) await changeEngagementStage(tx, { id: engagementId, ...stageInputOf(plan.engagement) }, toApp.stage, ctx.actorId, ctx.now);
  }
  await applyContact(tx, engagementId, companyId, plan.engagement?.counterpartContact ?? null, toApp.phone, toApp.linkedin);
  if (plan.meeting.kind === "create")
    await tx.engagementActivity.create({
      data: {
        engagementId,
        type: "meeting",
        body: "노션 미팅",
        occurredAt: plan.meeting.at,
        ourAttendeeIds: plan.attendeeIds,
        authorId: ctx.actorId,
      },
    });
  else if (plan.meeting.kind === "update")
    await tx.engagementActivity.update({
      where: { id: plan.meeting.id },
      data: { occurredAt: plan.meeting.at, ...(plan.attendeeIds.length ? { ourAttendeeIds: plan.attendeeIds } : {}) },
    });
  await tx.engagement.update({
    where: { id: engagementId },
    data: {
      ...(toApp.priority !== undefined ? { priority: toApp.priority } : {}),
      ...(toApp.projectKinds !== undefined ? { projectKinds: toApp.projectKinds } : {}),
      ...(toApp.notes !== undefined ? { notes: toApp.notes } : {}),
      ...(toApp.latestStatus !== undefined ? { latestStatus: toApp.latestStatus } : {}),
      ...(toApp.quarter ? { targetQuarterId: await quarterId(tx, toApp.quarter) } : {}),
      ...(plan.startedAt && plan.engagement ? { startedAt: plan.startedAt } : {}),
      ...(plan.researcherId && plan.engagement ? { researcherId: plan.researcherId } : {}),
      notionSyncedValues: { ...merge.synced, researchers: plan.researcherNotionIds, attendees: plan.attendeeNotionIds } as unknown as Prisma.InputJsonValue,
      notionSyncedAt: ctx.now,
      notionSyncError: syncError,
    },
  });
  return { engagementId, companyId };
}

/**
 * 노션에 먼저 쓰고 앱에 반영한다. 노션 쓰기가 실패해도(또는 write=false) 앱 쪽(toApp)은 반영하되, 쓰지 못한 필드의
 * 기준은 노션 값으로 둔다(unwrittenToNotion). 앱 값을 기준으로 남기면 재시도·다음 동기화가 앱 값을 노션 값으로 되돌린다.
 */
async function syncPlan(db: PrismaClient, plan: Extract<RowPlan, { kind: "sync" }>, ctx: Pick<SyncContext, "actorId" | "now">, write: boolean) {
  let notionError: unknown = null;
  if (write) await writeNotion(plan.row, plan.merge.toNotion, plan.merge.synced, ctx.now).catch((err) => { notionError = err; });
  const applied = write && !notionError ? plan : { ...plan, merge: unwrittenToNotion(plan.merge, notionFields(plan.row)) };
  const syncError = notionError ? pipelineErrorMessage(notionError) : null;
  const result = await db.$transaction((tx) => applyPlan(tx, applied, ctx, syncError), { timeout: 30_000 });
  return { ...result, notionError };
}

async function writeNotion(row: PipelineRow, fields: Partial<SyncFields>, synced: SyncFields, now: Date) {
  if (!Object.keys(fields).length) return;
  const hasFutureMeeting = Boolean(synced.meetingAt && new Date(synced.meetingAt) > now);
  const properties = toNotionProperties(fields, { hasFutureMeeting, hasMeeting: Boolean(synced.meetingAt), currentSeasons: row.seasons });
  await notion((c) => c.pages.update({ page_id: row.pageId, properties: properties as never }));
}

// --- 노션 → 앱 전체 ---
// 노션에 사람이 없을 때 담당자: 운영 기수(acting 중 가장 오래된 기수)의 대외협력 팀장. 관리자 서비스 계정은 마지막 수단.
export async function defaultActorId(db: Db): Promise<string> {
  const leads = await db.member.findMany({
    where: { active: true, role: "acting", opsRoles: { some: { opsRole: "external_lead" } } },
    select: { id: true, opsRoles: { where: { opsRole: "external_lead" }, select: { cohort: true } } },
  });
  const acting = await db.member.findMany({
    where: { active: true, role: "acting" },
    select: { claimedPersonEntry: { select: { cohortNormalized: true } } },
  });
  const cohorts = acting.map((m) => Number(m.claimedPersonEntry?.cohortNormalized)).filter((c) => Number.isInteger(c) && c > 0);
  const operating = cohorts.length ? Math.min(...cohorts) : null;
  const pick = (cohort: number | null) => leads.find((l) => l.opsRoles.some((r) => r.cohort === cohort));
  const lead =
    (operating !== null ? pick(operating) : undefined) ??
    leads.sort((a, b) => (b.opsRoles[0]?.cohort ?? 0) - (a.opsRoles[0]?.cohort ?? 0))[0] ??
    (await db.member.findFirst({ where: { active: true, role: "admin" }, orderBy: { createdAt: "asc" }, select: { id: true } }));
  if (!lead) throw new Error("노션 동기화에 쓸 회원(대외협력 팀장·관리자)이 없습니다.");
  return lead.id;
}

// 기업 5천여 곳의 이름표. 10분마다 통째로 받지 않게, DB가 계산한 지문이 바뀌었을 때만 받는다(egress 절약).
// 지문은 내용 전체로 만든다 — 하나라도 옛 이름표면 같은 기업을 또 만들 수 있다.
async function readCompanyNames(db: Db) {
  const rows = await versioned(
    "dh:company-names",
    async () =>
      (await db.$queryRaw<{ v: string | null }[]>`
        SELECT md5(string_agg(md5(ROW(c.id, c.name, c.aliases)::text), '' ORDER BY c.id)) AS v FROM dh.companies c`)[0]?.v ?? "",
    () => db.company.findMany({ select: { id: true, name: true, aliases: true } }),
  );
  return [...rows]; // 동기화가 새 기업을 덧붙이므로 복사본을 준다
}

export async function buildContext(db: Db, opts: { actorId?: string; offline?: boolean } = {}): Promise<SyncContext> {
  const [companies, members, actorId] = await Promise.all([
    readCompanyNames(db),
    db.member.findMany({ where: { active: true }, select: { id: true, email: true, displayName: true } }),
    opts.actorId ?? defaultActorId(db),
  ]);
  const titles = new Map<string, Promise<string | null>>();
  return {
    db,
    companies,
    members,
    actorId,
    now: new Date(),
    claimed: new Set(),
    companyPageTitle: (pageId) => {
      if (opts.offline) return Promise.resolve(null);
      if (!titles.has(pageId))
        titles.set(
          pageId,
          notion((c) => c.pages.retrieve({ page_id: pageId }))
            .then((page) => {
              const props = ("properties" in page ? page.properties : {}) as Record<string, { type: string; title?: { plain_text: string }[] }>;
              const title = Object.values(props).find((p) => p.type === "title")?.title?.map((t) => t.plain_text).join("").trim();
              return title || null;
            })
            .catch(() => null),
        );
      return titles.get(pageId)!;
    },
  };
}

export type SyncSummary = {
  rows: number;
  skipped: { title: string; reason: string }[];
  companiesCreated: string[];
  engagementsCreated: string[];
  engagementsLinked: string[];
  engagementsUpdated: string[];
  /** 노션 성사 여부 → 단계 개수("미팅 예정 → discussing": 3) */
  stageMapping: Record<string, number>;
  meetings: { created: string[]; moved: string[] };
  notionUpdates: string[];
  /** 노션 행이 휴지통에 있어 같은 기업·시즌의 다른 컨택으로 합친 것 */
  engagementsMerged: string[];
  ownersUnmatched: string[];
  errors: { title: string; message: string }[];
  plans: RowPlan[];
};

/**
 * 노션의 모든 행을 앱에 맞춘다. apply=false면 읽기만 하고 할 일을 돌려준다(dry-run).
 * writeNotion=false면 앱 쪽만 쓴다(스냅샷으로 가져올 때).
 */
export async function syncFromNotion(
  db: PrismaClient,
  opts: { apply: boolean; writeNotion?: boolean; actorId?: string; pages?: Page[]; offline?: boolean },
): Promise<SyncSummary> {
  const pages = opts.pages ?? (await fetchPipelineRows());
  const ctx = await buildContext(db, { actorId: opts.actorId, offline: opts.offline });
  const s: SyncSummary = {
    rows: pages.length, skipped: [], companiesCreated: [], engagementsCreated: [], engagementsLinked: [], engagementsUpdated: [],
    stageMapping: {}, meetings: { created: [], moved: [] }, notionUpdates: [], engagementsMerged: [], ownersUnmatched: [], errors: [], plans: [],
  };
  for (const page of pages) {
    const row = parseRow(page);
    try {
      const plan = await planRow(ctx, row);
      s.plans.push(plan);
      if (plan.kind === "skip") {
        s.skipped.push({ title: row.title, reason: plan.reason });
        continue;
      }
      const name = "id" in plan.company ? plan.company.name : plan.company.create;
      const key = `${row.status ?? "(없음)"} → ${statusToStage(row.status) ?? "(그대로)"}`;
      s.stageMapping[key] = (s.stageMapping[key] ?? 0) + 1;
      if (!("id" in plan.company)) s.companiesCreated.push(name);
      if (!plan.engagement) s.engagementsCreated.push(name);
      else if (plan.link) s.engagementsLinked.push(`${name} (${plan.engagement.source})`);
      else if (Object.keys(plan.merge.toApp).length) s.engagementsUpdated.push(`${name}: ${Object.keys(plan.merge.toApp).join(", ")}`);
      if (plan.meeting.kind === "create") s.meetings.created.push(`${name} ${plan.meeting.at.toISOString()}`);
      if (plan.meeting.kind === "update") s.meetings.moved.push(`${name} → ${plan.meeting.at.toISOString()}`);
      if (Object.keys(plan.merge.toNotion).length) s.notionUpdates.push(`${name}: ${Object.keys(plan.merge.toNotion).join(", ")}`);
      if (!plan.ownerMatched && !plan.engagement) s.ownersUnmatched.push(name);
      if (!opts.apply) {
        if (!("id" in plan.company)) ctx.companies.push({ id: `new:${name}`, name, aliases: [] });
        continue;
      }
      const result = await syncPlan(db, plan, ctx, opts.writeNotion !== false);
      if (!("id" in plan.company)) ctx.companies.push({ id: result.companyId, name, aliases: [] });
      if (result.notionError) throw result.notionError;
    } catch (err) {
      s.errors.push({ title: row.title, message: pipelineErrorMessage(err) });
      console.error("[notionPipeline] 행 동기화 실패", row.pageId, err);
    }
  }
  // 스냅샷(pages)으로 가져올 때는 지금 노션에 무엇이 남아 있는지 알 수 없어 하지 않는다.
  if (opts.apply && !opts.pages)
    s.engagementsMerged = await mergeTrashedDuplicates(db, pages.map((p) => p.id)).catch((err) => {
      console.error("[notionPipeline] 지운 행의 컨택을 합치지 못했습니다", err);
      return [];
    });
  return s;
}

/**
 * 노션에서 겹친 행을 지우면(휴지통) 그 행의 컨택도 합친다: 같은 기업·시즌에 노션 행이 살아 있는 컨택이 딱 하나 있을 때만
 * 활동을 그쪽으로 옮기고 지운다. 짝이 없으면 실수로 지운 행일 수 있어 그대로 둔다. 대협봇 컨택은 발송 기록이 걸려 있어 두고,
 * 목록에 안 보이는 것만으로는 지웠다고 보지 않고 페이지가 휴지통에 있는지 한 번 더 확인한다.
 */
export async function mergeTrashedDuplicates(db: PrismaClient, livePageIds: string[]): Promise<string[]> {
  if (!livePageIds.length) return [];
  const missing = await db.engagement.findMany({
    where: { AND: [{ notionPageId: { not: null } }, { notionPageId: { notIn: livePageIds } }], outreachId: null, targetQuarterId: { not: null } },
    include: { company: { select: { name: true } } },
  });
  const merged: string[] = [];
  for (const gone of missing) {
    const keeps = await db.engagement.findMany({
      where: { companyId: gone.companyId, targetQuarterId: gone.targetQuarterId, notionPageId: { in: livePageIds } },
    });
    if (keeps.length !== 1) continue;
    const page = await notion((c) => c.pages.retrieve({ page_id: gone.notionPageId! })).catch(() => null);
    if (!page || !("archived" in page) || !page.archived) continue;
    const keep = keeps[0]!;
    await db.$transaction(async (tx) => {
      // 단계 변경 기록은 지운 컨택의 흐름이라 옮기지 않는다(남는 컨택의 단계 날짜가 섞인다).
      await tx.engagementActivity.updateMany({ where: { engagementId: gone.id, type: { not: "stage_change" } }, data: { engagementId: keep.id } });
      await tx.engagementActivity.deleteMany({ where: { engagementId: gone.id } });
      // 앱에만 있는 값은 남는 컨택이 비어 있을 때만 채운다. 노션과 맞추는 값은 남은 노션 행을 따른다.
      await tx.engagement.update({
        where: { id: keep.id },
        data: {
          ...(keep.nextAction || !gone.nextAction ? {} : { nextAction: gone.nextAction, nextActionDueDate: gone.nextActionDueDate }),
          ...(keep.contractSignedAt || !gone.contractSignedAt ? {} : { contractSignedAt: gone.contractSignedAt }),
          ...(keep.counterpartContactId || !gone.counterpartContactId ? {} : { counterpartContactId: gone.counterpartContactId }),
          ...(keep.preResearch || !gone.preResearch ? {} : { preResearch: gone.preResearch, preResearchAt: gone.preResearchAt }),
        },
      });
      await tx.engagement.delete({ where: { id: gone.id } });
    });
    merged.push(`${gone.company.name}: ${gone.id} → ${keep.id}`);
  }
  return merged;
}

// --- 앱 → 노션(컨택 한 건) ---
async function findUnlinkedRow(db: Db, names: string[]): Promise<Page | null> {
  for (const name of names) {
    const res = await notion((c) =>
      c.databases.query({ database_id: pipelineDatabaseId(), filter: { property: "Name", title: { equals: name } }, page_size: 5 }),
    );
    for (const page of res.results as unknown as Page[]) {
      if (!(await db.engagement.findUnique({ where: { notionPageId: page.id }, select: { id: true } }))) return page;
    }
  }
  return null;
}

/**
 * 컨택 한 건을 노션에 맞춘다. 이어진 행이 있으면 병합(양쪽 반영), 없으면 대상일 때 같은 기업 행을 찾아 잇거나 새로 만든다.
 * 실패하면 notion_sync_error에 사유를 남기고 다시 던진다(큐가 재시도한다).
 */
export async function pushEngagement(db: PrismaClient, engagementId: string): Promise<"synced" | "created" | "skipped"> {
  try {
    const state = await db.engagement.findUnique({ where: { id: engagementId }, include: stateInclude });
    if (!state) return "skipped";
    const now = new Date();
    const app = appFields(state, now);
    const hasFutureMeeting = Boolean(app.meetingAt && new Date(app.meetingAt) > now);
    if (!state.notionPageId && !shouldCreateNotionRow({ stage: app.stage!, source: state.source, hasFutureMeeting })) return "skipped";
    // 연결이 안 돼 있으면 재시도해도 소용없다 — 사유만 남기고 끝낸다(설정에서 연결하면 다음 동기화가 맞춘다).
    const status = await pipelineStatus();
    if (!status.connected) {
      await db.engagement.update({ where: { id: state.id }, data: { notionSyncError: status.message } });
      return "skipped";
    }
    let page: Page | null = null;
    if (state.notionPageId) page = (await notion((c) => c.pages.retrieve({ page_id: state.notionPageId! }))) as unknown as Page;
    else {
      const company = await db.company.findUniqueOrThrow({ where: { id: state.companyId }, select: { name: true, aliases: true } });
      page = await findUnlinkedRow(db, [company.name, ...company.aliases]);
      if (!page) {
        const filled = Object.fromEntries(syncKeys.filter((k) => app[k] != null && !(Array.isArray(app[k]) && !app[k].length)).map((k) => [k, app[k]]));
        const companyPage = await findCompanyPage([company.name, ...company.aliases], true).catch((err) => {
          console.error("[notionPipeline] Companies 페이지를 찾지 못했습니다", (err as Error)?.message);
          return null;
        });
        const props = (companyPageId: string | null) =>
          toNotionProperties(filled, { hasFutureMeeting, hasMeeting: Boolean(app.meetingAt), title: company.name, companyPageId }) as never;
        const created = await notion((c) => c.pages.create({ parent: { database_id: pipelineDatabaseId() }, properties: props(companyPage?.pageId ?? null) })).catch(
          (err) => {
            // 이 연동이 Companies DB를 못 보면 기업 relation만 빼고 다시 만든다.
            if (companyPage && (err as { code?: string })?.code === "validation_error")
              return notion((c) => c.pages.create({ parent: { database_id: pipelineDatabaseId() }, properties: props(null) }));
            throw err;
          },
        );
        await db.engagement.update({
          where: { id: state.id },
          data: { notionPageId: created.id, notionSyncedValues: app as unknown as Prisma.InputJsonValue, notionSyncedAt: now, notionSyncError: null },
        });
        return "created";
      }
    }
    const ctx = await buildContext(db);
    ctx.claimed.add(state.id);
    const row = parseRow(page);
    if (!state.notionPageId) await db.engagement.update({ where: { id: state.id }, data: { notionPageId: row.pageId } });
    const plan = await planRow(ctx, row);
    if (plan.kind === "skip") return "skipped";
    const { notionError } = await syncPlan(db, plan, ctx, true);
    if (notionError) throw notionError;
    return "synced";
  } catch (err) {
    await db.engagement
      .update({ where: { id: engagementId }, data: { notionSyncError: pipelineErrorMessage(err) } })
      .catch(() => undefined);
    throw err;
  }
}

/** 저장 직후 부른다. 큐에 넣고, 큐를 못 쓰면 이 프로세스에서 바로 실행한다. 사용자 요청을 막지 않는다. */
export async function queueNotionPush(engagementId: string): Promise<void> {
  try {
    await inngest.send({ name: "dh/engagement.notion-push", data: { engagementId } });
  } catch (error) {
    console.error("[notionPipeline] 큐에 넣지 못해 바로 실행합니다", error);
    const { prisma } = await import("@/lib/prisma");
    void pushEngagement(prisma, engagementId).catch(() => undefined);
  }
}
