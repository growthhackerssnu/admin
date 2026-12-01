import { z } from "zod";
import { Prisma, type OutcomeStatus, type PipelineStage } from "@/generated/prisma";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { successBody } from "@/dh/lib/listup/errors";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import {
  contactedThisQuarter,
  isRecontactCandidate,
  pipelineStage,
  pipelineStages,
  type PipelineInput,
} from "@/dh/lib/humanReview/pipeline";
import { ApiError } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";
import { memberPeople } from "@/hr/lib/memberPhotos";

const queryInput = z.object({
  query: z.string().trim().max(200).optional(),
  ownerId: z.string().min(1).optional(),
  industry: z.string().min(1).max(200).optional(),
  // 상단 숫자 카드: 프로젝트한 기업 · 이번 분기 연락 중 · 재수주 후보.
  focus: z.enum(["projects", "active", "recontact"]).optional(),
  // 기업 하나의 단계만(기업 상세 서랍의 "기업 단계").
  companyId: z.string().min(1).optional(),
  // 한 열만 더 불러올 때.
  stage: z.enum(pipelineStages).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

type Row = {
  id: string;
  name: string;
  description: string | null;
  pipeline_stage: PipelineStage | null;
  pipeline_stage_set_at: Date | null;
  pipeline_stage_set_by_id: string | null;
  owner_id: string | null;
  outcome: OutcomeStatus | null;
  sent_at: Date | null;
  event_at: Date | null;
  project_created_at: Date | null;
  engagement_stage: PipelineStage | null;
  engagement_stage_set_at: Date | null;
  engagement_owner_id: string | null;
};

const maxDate = (...dates: (Date | null)[]) =>
  dates.reduce<Date | null>((max, d) => (d && (!max || d > max) ? d : max), null);

// GET /pipeline — 기업 단계(예전 기업 관리 보드; 지금은 기업 상세 서랍의 기업 단계가 companyId로 읽는다). 연락·프로젝트 기록이 있거나 사람이 보드에 올린 기업만 단계별로 묶는다.
// 검색어가 있으면 연락한 적 없는 후보(발굴)도 이름·소개로 찾아 보여 준다.
// ponytail: 대상이 수백 곳이라 한 번에 읽고 단계·필터·열 페이지를 메모리에서 계산한다. 수천 곳이 되면 단계를 SQL로 옮긴다.
export const GET = withListupApiHandler(async (req, { member }) => {
  requireExternalReader(member);
  const parsed = queryInput.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "조회 조건이 올바르지 않습니다.");
  const q = parsed.data;

  const like = q.query ? `%${q.query.replace(/[\\%_]/g, "\\$&")}%` : null;
  const where = q.companyId
    ? Prisma.sql`c.id = ${q.companyId}`
    : like
    ? Prisma.sql`(c.name ILIKE ${like} OR c.product ILIKE ${like})`
    : Prisma.sql`(ls.sent_at IS NOT NULL OR pc.company_id IS NOT NULL OR c.pipeline_stage IS NOT NULL OR eg.company_id IS NOT NULL)`;
  const rows = await prisma.$queryRaw<Row[]>(Prisma.sql`
    WITH ls AS (
      SELECT DISTINCT ON (o.company_id) o.company_id, o.owner_id, o.outcome_status, s.sent_at
      FROM "dh"."outreaches" o
      JOIN "dh"."sent_messages" s ON s.outreach_id = o.id
      ORDER BY o.company_id, s.sent_at DESC, s.id DESC
    ), ev AS (
      SELECT o.company_id, MAX(e.recorded_at) AS at
      FROM "dh"."outreach_outcome_events" e
      JOIN "dh"."outreaches" o ON o.id = e.outreach_id
      WHERE e.source IN ('manual', 'send_record')
      GROUP BY o.company_id
    ), pc AS (
      SELECT company_id, MAX(created_at) AS created_at FROM "dh"."past_projects" GROUP BY company_id
    ), eg AS (
      -- 사람이 단계를 정한 가장 최근 컨택(직접 등록한 컨택은 항상 단계가 있다).
      SELECT DISTINCT ON (company_id) company_id, stage, stage_set_at, owner_id
      FROM "dh"."engagements"
      WHERE stage IS NOT NULL AND stage_set_at IS NOT NULL
      ORDER BY company_id, stage_set_at DESC, id DESC
    )
    SELECT c.id, c.name, c.product AS description, c.pipeline_stage, c.pipeline_stage_set_at, c.pipeline_stage_set_by_id,
           ls.owner_id, ls.outcome_status AS outcome, ls.sent_at, ev.at AS event_at, pc.created_at AS project_created_at,
           eg.stage AS engagement_stage, eg.stage_set_at AS engagement_stage_set_at, eg.owner_id AS engagement_owner_id
    FROM "dh"."companies" c
    LEFT JOIN ls ON ls.company_id = c.id
    LEFT JOIN ev ON ev.company_id = c.id
    LEFT JOIN pc ON pc.company_id = c.id
    LEFT JOIN eg ON eg.company_id = c.id
    WHERE ${where}
    ORDER BY (ls.sent_at IS NULL AND pc.company_id IS NULL AND eg.company_id IS NULL), c.name
    LIMIT 2000`);

  const ids = rows.map((r) => r.id);
  const projects = ids.length
    ? await prisma.pastProject.findMany({
        where: { companyId: { in: ids } },
        select: { companyId: true, status: true, year: true, quarter: true, industryCategory: true, ownerId: true },
      })
    : [];
  const byCompany = new Map<string, typeof projects>();
  for (const p of projects) byCompany.set(p.companyId, [...(byCompany.get(p.companyId) ?? []), p]);

  const now = new Date();
  const cards = rows.map((row) => {
    const own = (byCompany.get(row.id) ?? []).sort((a, b) => (b.year ?? 0) * 4 + (b.quarter ?? 0) - ((a.year ?? 0) * 4 + (a.quarter ?? 0)));
    const input: PipelineInput = {
      lastSend: row.sent_at ? { at: row.sent_at, outcome: row.outcome } : null,
      projects: own,
      lastActivityAt: maxDate(row.sent_at, row.event_at, row.project_created_at),
      override: row.pipeline_stage && row.pipeline_stage_set_at ? { stage: row.pipeline_stage, setAt: row.pipeline_stage_set_at } : null,
      engagement:
        row.engagement_stage && row.engagement_stage_set_at
          ? { stage: row.engagement_stage, setAt: row.engagement_stage_set_at }
          : null,
    };
    const { stage, auto, overridden } = pipelineStage(input);
    // 보드에서 옮긴 단계가 이겼을 때만 "직접 옮김"으로 보여 준다. 컨택 단계는 컨택에서 바꾼 것이다.
    const boardMove = Boolean(input.override && (!input.engagement || input.engagement.setAt <= input.override.setAt));
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      stage,
      autoStage: auto,
      override: overridden && boardMove ? { setAt: row.pipeline_stage_set_at!.toISOString(), setById: row.pipeline_stage_set_by_id } : null,
      ownerId: row.owner_id ?? row.engagement_owner_id ?? own.find((p) => p.ownerId)?.ownerId ?? null,
      lastTouchAt: maxDate(row.sent_at, row.event_at, row.engagement_stage_set_at)?.toISOString() ?? null,
      projectCount: own.length,
      industry: own.find((p) => p.industryCategory)?.industryCategory ?? null,
      recontact: isRecontactCandidate(input, now),
      active: contactedThisQuarter(input, now) && (stage === "contacted" || stage === "discussing"),
    };
  });

  const filtered = cards.filter((c) => (!q.ownerId || c.ownerId === q.ownerId) && (!q.industry || c.industry === q.industry));
  const summary = {
    projects: filtered.filter((c) => c.projectCount > 0).length,
    active: filtered.filter((c) => c.active).length,
    recontact: filtered.filter((c) => c.recontact).length,
  };
  const focused = filtered.filter((c) =>
    q.focus === "projects" ? c.projectCount > 0 : q.focus === "active" ? c.active : q.focus === "recontact" ? c.recontact : true);
  const touched = (c: (typeof cards)[number]) => (c.lastTouchAt ? Date.parse(c.lastTouchAt) : 0);
  const people = [...new Set(focused.flatMap((c) => [c.ownerId, c.override?.setById].filter((id): id is string => Boolean(id))))];
  const [owners, photos] = await Promise.all([
    prisma.member.findMany({ where: { id: { in: people } }, select: { id: true, displayName: true } }),
    memberPeople(people),
  ]);
  const name = new Map(owners.map((m) => [m.id, m.displayName]));
  const photo = (id: string) => photos.get(id)?.photo ?? null;
  const stages = (q.stage ? [q.stage] : pipelineStages).map((stage) => {
    const column = focused.filter((c) => c.stage === stage).sort((a, b) => touched(b) - touched(a) || a.name.localeCompare(b.name, "ko"));
    const page = column.slice(q.offset, q.offset + q.limit);
    return {
      stage,
      count: column.length,
      hasMore: q.offset + page.length < column.length,
      cards: page.map(({ ownerId, override, active: _active, ...card }) => ({
        ...card,
        owner: ownerId ? { id: ownerId, name: name.get(ownerId) ?? "담당자 미확인", photo: photo(ownerId) } : null,
        override: override
          ? { setAt: override.setAt, setBy: override.setById ? { id: override.setById, name: name.get(override.setById) ?? "" } : null }
          : null,
      })),
    };
  });
  return {
    body: successBody({
      stages,
      summary,
      industries: [...new Set(cards.flatMap((c) => (c.industry ? [c.industry] : [])))].sort((a, b) => a.localeCompare(b, "ko")),
    }),
  };
});
