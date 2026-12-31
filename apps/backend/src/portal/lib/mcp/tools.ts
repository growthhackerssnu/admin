import { prisma } from "@/lib/prisma";
import { callNotionRateLimited, getNotionClient } from "@/hr/lib/notion";
import { DRIVE, driveToken } from "@/hr/lib/quests";
import { pdfToMarkdown } from "@/hr/lib/questMarkdown";
import { getFinanceOverview, resolvePeriodId } from "@/nut/lib/financeRepository";
import { engagementInclude, engagementStage, stageInputOf, visibleEngagementWhere } from "@/dh/lib/crm/engagement";
import { getAttendance } from "@/nut/lib/attendance";
import { peopleStats } from "./peopleStats";
import { findSimilarProjects, getProjectWhitepaper } from "./projects";
import { OPS_ROLE_LABEL, withoutLedTeamMember, type MemberWithOpsRoles } from "@/portal/lib/opsRoles";

// admin MCP 도구(읽기 전용). ghbot을 대신한다: admin DB(사람·기업·컨택·프로젝트·할 일·예산)와 노션·드라이브.
// 일부러 내보내지 않는 것: 리크루팅(지원자·점수), 기업 담당자 연락처(이메일·전화), 환급 계좌, AI 사용량.
// 결과에는 admin 화면 링크와 서로 이어지는 id를 같이 담는다(다음 도구 호출에 그대로 쓰게).

const APP = process.env.ADMIN_APP_URL ?? "https://admin.ghsnu.com";
const MAX_TEXT = 40_000;
const cut = (s: string | null | undefined, n: number) => (s && s.length > n ? s.slice(0, n) + "…" : (s ?? null));
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

type Args = Record<string, unknown>;
type Tool = {
  name: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[] };
  run: (args: Args, member: MemberWithOpsRoles) => Promise<unknown>;
};
const str = (description: string) => ({ type: "string", description });
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

class ToolError extends Error {}

export const TOOLS: Tool[] = [
  {
    name: "search_people",
    description:
      "그로스해커스 회원(액팅·알럼나이) 프로필 찾기. 이름·학과·팀·직무·경력·활동 글에서 찾는다. 예: '토스', 'DS팀', '김민수'. 연락처는 주지 않는다.",
    inputSchema: { type: "object", properties: { query: str("찾을 말"), cohort: { type: "number", description: "기수(선택)" } }, required: ["query"] },
    async run(args) {
      const q = text(args.query);
      if (!q) throw new ToolError("query를 적으세요.");
      const like = { contains: q, mode: "insensitive" as const };
      // "DS"·"HR"처럼 짧은 말은 긴 글(경력·활동) 안의 아무 글자와도 겹친다 — 이름·팀·직무에서만 찾는다.
      const short = q.length <= 3;
      const rows = await prisma.profile.findMany({
        where: {
          ...(typeof args.cohort === "number" ? { cohort: args.cohort } : {}),
          OR: [
            { name: like },
            { team: { has: q.toUpperCase() } },
            { jobField: { has: q } },
            { department: { has: q } },
            ...(short
              ? []
              : [{ position: like }, { currentCareerOneLine: like }, { careersText: like }, { activitiesText: like }, { projectsText: like }]),
          ],
        },
        orderBy: [{ cohort: "desc" }, { name: "asc" }],
        take: 20,
      });
      return rows.map((p) => ({
        name: p.name,
        cohort: p.cohort,
        department: p.department,
        team: p.team,
        position: p.position,
        jobField: p.jobField,
        currentCareer: p.currentCareerOneLine,
        careers: cut(p.careersText, 400),
        linkedin: p.linkedin,
        url: `${APP}/hr/people/${p.notionPageId}`,
      }));
    },
  },
  {
    name: "people_stats",
    description:
      "회원 분포(인원수만): 직무 계열·학과·팀·기수별로 몇 명인지. 전체를 빠짐없이 센 값이라 '알럼나이 직무 분포', '15기 이후 학과별 인원' 같은 질문은 search_people로 세지 말고 이걸 쓴다. 비어 있는 사람 수(missing)를 답에 꼭 밝힌다.",
    inputSchema: {
      type: "object",
      properties: {
        group: { type: "string", enum: ["alumni", "acting", "all"], description: "알럼나이·액팅·전체(기본 all)" },
        cohortFrom: { type: "number", description: "이 기수부터(선택)" },
        cohortTo: { type: "number", description: "이 기수까지(선택)" },
      },
    },
    async run(args) {
      const group = args.group ?? "all";
      if (group !== "alumni" && group !== "acting" && group !== "all") throw new ToolError("group은 alumni, acting, all 중 하나입니다.");
      const cohort = (v: unknown) => (typeof v === "number" ? v : undefined);
      const [profiles, claimed] = await Promise.all([
        prisma.profile.findMany({ select: { notionPageId: true, cohort: true, jobField: true, department: true, team: true } }),
        prisma.peopleDirectory.findMany({
          where: { claimedByMemberId: { not: null } },
          select: { notionPageId: true, cohortNormalized: true, claimedBy: { select: { role: true, active: true } } },
        }),
      ]);
      const accounts = claimed.flatMap((c) =>
        c.claimedBy ? [{ notionPageId: c.notionPageId, cohort: Number(c.cohortNormalized) || 0, role: c.claimedBy.role, active: c.claimedBy.active }] : [],
      );
      return { ...peopleStats(profiles, accounts, { group, cohortFrom: cohort(args.cohortFrom), cohortTo: cohort(args.cohortTo) }), url: `${APP}/hr/directory` };
    },
  },
  {
    name: "get_company",
    description:
      "기업 하나의 대외협력 기록: 컨택(단계·담당자·다음 할 일·최근 상태), 미팅 사전조사, 최근 활동(메일·미팅·메모), 함께 한 프로젝트. 이름 일부로 찾는다.",
    inputSchema: { type: "object", properties: { name: str("기업 이름(일부도 됨)") }, required: ["name"] },
    async run(args) {
      const q = text(args.name);
      if (!q) throw new ToolError("name을 적으세요.");
      const matches = await prisma.company.findMany({
        where: { OR: [{ name: { contains: q, mode: "insensitive" } }, { legalName: { contains: q, mode: "insensitive" } }, { aliases: { has: q } }] },
        select: { id: true, name: true },
        orderBy: { updatedAt: "desc" },
        take: 8,
      });
      if (!matches.length) return { found: false, message: `'${q}' 기업을 찾지 못했습니다.` };
      const best = matches.find((m) => m.name.toLowerCase() === q.toLowerCase()) ?? matches[0]!;
      const c = await prisma.company.findUniqueOrThrow({
        where: { id: best.id },
        select: {
          id: true,
          name: true,
          websiteUrl: true,
          product: true,
          domain: true,
          pipelineStage: true,
          permanentlyExcluded: true,
          permanentlyExcludedReason: true,
          pastProjects: { select: { id: true, title: true, year: true, quarter: true, status: true, notionUrl: true }, orderBy: [{ year: "desc" }, { quarter: "desc" }] },
        },
      });
      const engagements = await prisma.engagement.findMany({
        where: { companyId: c.id },
        orderBy: { startedAt: "desc" },
        include: {
          owner: { select: { displayName: true } },
          activities: { orderBy: { occurredAt: "desc" }, take: 10, include: { author: { select: { displayName: true } } } },
        },
      });
      return {
        found: true,
        otherMatches: matches.filter((m) => m.id !== c.id).map((m) => m.name),
        company: { id: c.id, name: c.name, website: c.websiteUrl, product: c.product, domain: c.domain, stage: c.pipelineStage, excluded: c.permanentlyExcluded ? (c.permanentlyExcludedReason ?? true) : false },
        engagements: engagements.map((e) => {
          const pre = e.preResearch as (Record<string, unknown> & { notionBlockIds?: unknown }) | null;
          if (pre) delete pre.notionBlockIds;
          return {
            id: e.id,
            url: `${APP}/dh/sales/deal?company=${encodeURIComponent(c.id)}&id=${encodeURIComponent(e.id)}`,
            stage: e.stage,
            owner: e.owner.displayName,
            startedAt: day(e.startedAt),
            nextAction: e.nextAction,
            nextActionDue: day(e.nextActionDueDate),
            latestStatus: e.latestStatus,
            notes: cut(e.notes, 1500),
            projectKinds: e.projectKinds,
            lostReason: e.lostReason,
            recontactOn: day(e.recontactOn),
            notionPage: e.notionPageId ? `https://www.notion.so/${e.notionPageId.replace(/-/g, "")}` : null,
            preResearch: pre,
            recentActivities: e.activities.map((a) => ({
              type: a.type,
              at: a.occurredAt.toISOString(),
              by: a.author.displayName,
              body: cut(a.body, 600),
              ...(a.toStage ? { stage: `${a.fromStage ?? "-"} → ${a.toStage}` } : {}),
            })),
          };
        }),
        pastProjects: c.pastProjects,
      };
    },
  },
  {
    name: "list_projects",
    description: "기업과 한 프로젝트의 수주 기록(기업·분기·담당·상태) 목록. 연도·기업명으로 거른다. 프로젝트 내용(무엇을 어떻게 했는지)은 find_similar_projects·get_project_whitepaper를 쓴다.",
    inputSchema: { type: "object", properties: { query: str("기업·제목·분야(선택)"), year: { type: "number", description: "연도(선택)" } } },
    async run(args) {
      const q = text(args.query);
      const like = { contains: q, mode: "insensitive" as const };
      const rows = await prisma.pastProject.findMany({
        where: {
          ...(typeof args.year === "number" ? { year: args.year } : {}),
          ...(q ? { OR: [{ title: like }, { technologyCategory: like }, { industryCategory: like }, { company: { name: like } }] } : {}),
        },
        include: { company: { select: { id: true, name: true } }, owner: { select: { displayName: true } } },
        orderBy: [{ year: "desc" }, { quarter: "desc" }],
        take: 40,
      });
      return rows.map((p) => ({
        id: p.id,
        company: p.company.name,
        companyId: p.company.id,
        title: p.title,
        year: p.year,
        quarter: p.quarter,
        technology: p.technologyCategory,
        industry: p.industryCategory,
        status: p.status,
        owner: p.owner?.displayName ?? null,
        notion: p.notionUrl,
        result: p.resultUrl,
      }));
    },
  },
  {
    name: "my_tasks",
    description: "내가 맡은 컨택의 다음 할 일과 재연락 날짜.",
    inputSchema: { type: "object", properties: {} },
    async run(_args, member) {
      const mine = { OR: [{ ownerId: member.id }, { coOwnerIds: { has: member.id } }] };
      const [recontacts, deals] = await Promise.all([
        prisma.engagement.findMany({
          where: { ...mine, recontactOn: { not: null } },
          include: { company: { select: { id: true, name: true } } },
          orderBy: { recontactOn: "asc" },
          take: 30,
        }),
        prisma.engagement.findMany({
          where: { ...mine, nextAction: { not: null }, stage: { notIn: ["completed", "closed"] } },
          include: { company: { select: { id: true, name: true } } },
          orderBy: { nextActionDueDate: { sort: "asc", nulls: "last" } },
          take: 30,
        }),
      ]);
      return {
        me: member.displayName,
        recontacts: recontacts.map((e) => ({
          company: e.company.name,
          on: day(e.recontactOn),
          url: `${APP}/dh/sales/deal?company=${encodeURIComponent(e.company.id)}&id=${encodeURIComponent(e.id)}`,
        })),
        dealNextActions: deals.map((e) => ({
          company: e.company.name,
          nextAction: e.nextAction,
          due: day(e.nextActionDueDate),
          stage: e.stage,
          url: `${APP}/dh/sales/deal?company=${encodeURIComponent(e.company.id)}&id=${encodeURIComponent(e.id)}`,
        })),
      };
    },
  },
  {
    name: "budget_status",
    description: "이번 반기 예산 현황(회장·부회장·총무·관리자만): 수입·지출 계획과 실제, 지금 기준 예상 잔액과 예산안 대비 차이 풀이, 대분류별 예산·쓴 돈.",
    inputSchema: { type: "object", properties: {} },
    async run(_args, member) {
      if (member.role !== "admin" && !member.opsRoles.some((r) => ["president", "vice_president", "treasurer"].includes(r.opsRole))) throw new ToolError("예산은 회장·부회장·총무·관리자만 볼 수 있습니다.");
      const o = await getFinanceOverview(await resolvePeriodId(null), { memberId: member.id, canEdit: false });
      return {
        period: o.period,
        currentCash: o.currentCash,
        reservedForPreviousBudget: o.overlap,
        plan: o.plan,
        actual: o.actual,
        projectedClosing: o.projection.closing,
        bridge: o.projection.bridge,
        expenseCategories: o.budgetTree
          .filter((n) => n.parentId === null && n.kind === "expense")
          .map((n) => ({ name: n.name, budget: n.budget, spent: n.spent, remaining: n.remaining })),
        url: `${APP}/nut`,
      };
    },
  },
  {
    name: "search_notion",
    description: "노션 워크스페이스에서 페이지 제목으로 찾기(회의록·인수인계·가이드 등). 본문은 fetch_notion_page로 읽는다.",
    inputSchema: { type: "object", properties: { query: str("찾을 말") }, required: ["query"] },
    async run(args) {
      const q = text(args.query);
      const res = await callNotionRateLimited(() => getNotionClient().search({ query: q, page_size: 20, filter: { property: "object", value: "page" } }));
      return res.results.map((p) => {
        const page = p as { id: string; url?: string; last_edited_time?: string; properties?: Record<string, { type: string; title?: { plain_text: string }[] }> };
        const title = Object.values(page.properties ?? {}).find((v) => v.type === "title")?.title?.map((t) => t.plain_text).join("") ?? "";
        return { id: page.id, title, url: page.url, edited: page.last_edited_time };
      });
    },
  },
  {
    name: "fetch_notion_page",
    description: "노션 페이지 본문을 글자로 읽는다(하위 블록 2단계까지).",
    inputSchema: { type: "object", properties: { page_id: str("페이지 id 또는 노션 URL") }, required: ["page_id"] },
    async run(args) {
      const id = text(args.page_id).match(/[0-9a-f]{32}|[0-9a-f-]{36}/i)?.[0];
      if (!id) throw new ToolError("page_id를 확인하세요.");
      return { id, text: (await notionText(id, 0)).slice(0, MAX_TEXT) };
    },
  },
  {
    name: "search_drive",
    description: "구글 드라이브(그로스해커스 공유 폴더)에서 파일 이름·본문으로 찾기. 같은 이름의 기수별 사본이 많으니 최근 것이 위에 온다. 본문은 read_drive_file로.",
    inputSchema: { type: "object", properties: { query: str("찾을 말") }, required: ["query"] },
    async run(args) {
      const q = text(args.query).replace(/\\/g, "").replace(/'/g, "\\'");
      if (!q) throw new ToolError("query를 적으세요.");
      const params = new URLSearchParams({
        q: `(name contains '${q}' or fullText contains '${q}') and trashed = false`,
        pageSize: "20",
        orderBy: "modifiedTime desc",
        fields: "files(id,name,mimeType,modifiedTime,webViewLink)",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
      });
      const res = await fetch(`${DRIVE}?${params}`, { headers: { Authorization: `Bearer ${await driveToken()}` } });
      if (!res.ok) throw new ToolError(`드라이브 검색 실패(HTTP ${res.status})`);
      return ((await res.json()) as { files: unknown[] }).files;
    },
  },
  {
    name: "read_drive_file",
    description: "드라이브 파일을 글자로 읽는다. 구글 문서·슬라이드는 글자, 스프레드시트는 CSV(첫 시트), PDF는 글자.",
    inputSchema: { type: "object", properties: { file_id: str("파일 id") }, required: ["file_id"] },
    async run(args) {
      const id = text(args.file_id);
      if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) throw new ToolError("file_id를 확인하세요.");
      const token = await driveToken();
      const auth = { headers: { Authorization: `Bearer ${token}` } };
      const meta = await fetch(`${DRIVE}/${id}?fields=name,mimeType,webViewLink&supportsAllDrives=true`, auth);
      if (!meta.ok) throw new ToolError(`파일을 열 수 없습니다(HTTP ${meta.status}).`);
      const { name, mimeType, webViewLink } = (await meta.json()) as { name: string; mimeType: string; webViewLink: string };
      const exportAs: Record<string, string> = {
        "application/vnd.google-apps.document": "text/plain",
        "application/vnd.google-apps.presentation": "text/plain",
        "application/vnd.google-apps.spreadsheet": "text/csv",
      };
      let body: string;
      if (exportAs[mimeType]) {
        const r = await fetch(`${DRIVE}/${id}/export?mimeType=${encodeURIComponent(exportAs[mimeType])}`, auth);
        if (!r.ok) throw new ToolError(`내보내기 실패(HTTP ${r.status})`);
        body = await r.text();
      } else if (mimeType === "application/pdf" || /^text\//.test(mimeType)) {
        const r = await fetch(`${DRIVE}/${id}?alt=media&supportsAllDrives=true`, auth);
        if (!r.ok) throw new ToolError(`내려받기 실패(HTTP ${r.status})`);
        body = mimeType === "application/pdf" ? await pdfToMarkdown(new Uint8Array(await r.arrayBuffer())) : await r.text();
      } else {
        return { name, mimeType, url: webViewLink, text: null, message: "글자로 읽을 수 없는 형식입니다. 링크로 여세요." };
      }
      return { name, mimeType, url: webViewLink, text: body.slice(0, MAX_TEXT) };
    },
  },
  {
    name: "list_deals",
    description:
      "수주(대외협력 컨택) 목록과 단계별 개수. 분기('27-1Q'처럼)·단계·담당자로 거른다. 예: '27-1Q 수주 예정 기업', '논의 중인 곳', '김지원이 맡은 컨택'. 단계: contacted(연락함, 답 기다림) discussing(논의 중) won(수주 확정) completed(완료) closed(무산). '수주 예정'은 보통 discussing·won이다 — countByStage로 전체 규모를 함께 말한다.",
    inputSchema: {
      type: "object",
      properties: {
        quarter: str("목표 분기, 예: 27-1Q(선택)"),
        stage: { type: "string", enum: ["candidate", "contacted", "discussing", "won", "completed", "closed"], description: "단계(선택). 없으면 완료·무산을 뺀 진행 중 전부" },
        owner: str("담당자 이름(선택)"),
      },
    },
    async run(args) {
      const q = text(args.quarter).match(/(\d{2,4})\D*([1-4])\s*Q/i);
      const year = q ? (q[1]!.length === 2 ? 2000 + Number(q[1]) : Number(q[1])) : null;
      const stage = text(args.stage);
      const owner = text(args.owner);
      const rows = await prisma.engagement.findMany({
        where: {
          // 수주 관리 화면과 같은 범위(발송 취소한 대협봇 컨택은 숨김).
          AND: [visibleEngagementWhere],
          ...(q ? { targetQuarter: { year: year!, quarter: Number(q[2]) } } : {}),
          ...(owner ? { owner: { displayName: { contains: owner } } } : {}),
        },
        include: { ...engagementInclude, owner: { select: { displayName: true } } },
        orderBy: { startedAt: "desc" },
        take: 1000,
      });
      // 단계는 화면과 같은 규칙으로(대협봇 컨택은 수주 결과에서 계산).
      const ORDER = ["won", "discussing", "contacted", "candidate", "completed", "closed"];
      const all = rows
        .map((e) => ({ e, stage: engagementStage(stageInputOf(e)) }))
        .sort((a, b) => ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage));
      const byStage = all.reduce<Record<string, number>>((acc, d) => ((acc[d.stage] = (acc[d.stage] ?? 0) + 1), acc), {});
      const picked = all.filter((d) => (stage ? d.stage === stage : d.stage !== "completed" && d.stage !== "closed"));
      return {
        countByStage: byStage,
        shown: Math.min(picked.length, 150),
        total: picked.length,
        deals: picked.slice(0, 150).map(({ e, stage: st }) => ({
          company: e.company.name,
          quarter: e.targetQuarter ? `${String(e.targetQuarter.year).slice(2)}-${e.targetQuarter.quarter}Q` : null,
          stage: st,
          source: e.source,
          owner: e.owner.displayName,
          startedAt: day(e.startedAt),
          nextAction: e.nextAction,
          nextActionDue: day(e.nextActionDueDate),
          latestStatus: e.latestStatus,
          url: `${APP}/dh/sales/deal?company=${encodeURIComponent(e.company.id)}&id=${encodeURIComponent(e.id)}`,
        })),
      };
    },
  },
  {
    name: "upcoming_schedule",
    description: "앞으로 며칠(기본 7일) 동안의 기업 미팅(참석자·장소·사전조사 한 줄). 예: '이번 주 미팅', '내일 미팅'.",
    inputSchema: { type: "object", properties: { days: { type: "number", description: "며칠 앞까지(기본 7, 최대 60)" } } },
    async run(args) {
      const days = Math.min(60, Math.max(1, typeof args.days === "number" ? args.days : 7));
      const from = new Date(Date.now() - 2 * 60 * 60 * 1000);
      const to = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
      const meetings = await prisma.engagementActivity.findMany({
        where: { type: "meeting", occurredAt: { gte: from, lte: to } },
        include: { engagement: { include: { company: { select: { id: true, name: true } } } } },
        orderBy: { occurredAt: "asc" },
      });
      const ids = [...new Set(meetings.flatMap((m) => m.ourAttendeeIds))];
      const names = new Map((await prisma.member.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } })).map((m) => [m.id, m.displayName]));
      return {
        companyMeetings: meetings.map((m) => ({
          at: m.occurredAt.toISOString(),
          company: m.engagement.company.name,
          location: m.location,
          attendees: m.ourAttendeeIds.map((id) => names.get(id) ?? id),
          note: cut(m.body, 300),
          preResearch: (m.engagement.preResearch as { oneLiner?: string } | null)?.oneLiner ?? null,
          url: `${APP}/dh/sales/deal?company=${encodeURIComponent(m.engagement.company.id)}&id=${encodeURIComponent(m.engagementId)}`,
        })),
      };
    },
  },
  {
    name: "attendance",
    description: "출석체크 기록(지각·결석·퀘스트 미제출)과 사람별 벌점·벌금 합계. 최근 것이 먼저. 예: '가장 최근에 지각한 사람', '이번 쿼터 벌금 많은 사람', '김주형 출석 기록'.",
    inputSchema: {
      type: "object",
      properties: {
        quarter: str("쿼터, 예: 26-4Q(선택, 없으면 지금 쿼터)"),
        name: str("사람 이름(선택)"),
        type: { type: "string", enum: ["late", "absent", "quest"], description: "late 지각 · absent 결석 · quest 퀘스트 미제출(선택)" },
      },
    },
    async run(args) {
      const data = await getAttendance(text(args.quarter) || null, null);
      const name = text(args.name);
      const type = text(args.type);
      const records = data.records
        .filter((r) => (!name || r.name.includes(name)) && (!type || r.type === type))
        .sort((a, b) => b.date.localeCompare(a.date));
      // 사람별 합계는 사람(그핵드인 페이지·이메일)으로 묶는다(동명이인). 이름은 보여 주기만 한다.
      const totals = new Map<string, { name: string; points: number; fine: number; count: number }>();
      for (const r of data.records) {
        if (r.cleared) continue;
        const key = r.personId ?? r.email ?? r.name;
        const t = totals.get(key) ?? { name: r.name, points: 0, fine: 0, count: 0 };
        t.points += r.penalty.points ?? 0;
        t.fine += r.penalty.fine ?? 0;
        t.count += 1;
        totals.set(key, t);
      }
      return {
        quarter: data.quarter,
        clearedThrough: data.clearedThrough,
        records: records.slice(0, 60).map((r) => ({ date: r.date, name: r.name, type: r.type, excuse: r.excuse, minutesLate: r.minutesLate, rule: r.penalty.label, points: r.penalty.points, fine: r.penalty.fine, project: r.project, note: r.note, cleared: r.cleared })),
        totals: [...totals.values()].sort((a, b) => b.points - a.points || b.fine - a.fine),
        url: `${APP}/nut/attendance?quarter=${encodeURIComponent(data.quarter.key)}`,
      };
    },
  },
  {
    name: "list_members",
    description: "지금 운영진(액팅) 명단과 직책·팀. 예: 'HR팀 누구야', '대외협력 팀장', '회장단'. 연락처는 주지 않는다.",
    inputSchema: { type: "object", properties: { query: str("이름·직책·팀(선택), 예: HR, 팀장, 김") } },
    async run(args) {
      const q = text(args.query).toLowerCase();
      const rows = await prisma.member.findMany({
        where: { active: true, master: false, role: { in: ["acting", "admin"] } },
        select: { id: true, displayName: true, role: true, opsRoles: true, claimedPersonEntry: { select: { cohort: true } } },
        orderBy: { displayName: "asc" },
      });
      const out = rows
        .filter((m) => m.role === "acting")
        .map((m) => ({
          name: m.displayName,
          cohort: m.claimedPersonEntry?.cohort ?? null,
          roles: withoutLedTeamMember(m.opsRoles).map((r) => OPS_ROLE_LABEL[r.opsRole]),
        }))
        .filter((m) => !q || `${m.name} ${m.roles.join(" ")}`.toLowerCase().includes(q));
      return { count: out.length, members: out };
    },
  },
  {
    name: "find_similar_projects",
    description:
      "비슷한 과거 프로젝트(백서) 찾기. 주제·업종·데이터·기법을 적으면 백서 제목·분류·본문에서 찾아 관련 높은 순으로 주고(matches), 전체 프로젝트 목록(allProjects)도 함께 준다 — 단어가 안 겹쳐도 allProjects에서 뜻이 비슷한 것을 골라라. 고른 것은 get_project_whitepaper로 자세히 읽는다. 예: '이커머스 이탈 예측', 'LLM 챗봇', '추천 시스템', '광고 성과 분석'.",
    inputSchema: { type: "object", properties: { topic: str("주제·업종·데이터·기법") }, required: ["topic"] },
    async run(args) {
      const topic = text(args.topic);
      if (!topic) throw new ToolError("topic을 적으세요.");
      return findSimilarProjects(topic);
    },
  },
  {
    name: "get_project_whitepaper",
    description: "과거 프로젝트 백서 전체(배경·문제·데이터·분석 방법·결과·배운 점)와 PM·참여자(물어볼 사람). id(find_similar_projects 결과) 또는 제목.",
    inputSchema: { type: "object", properties: { project: str("프로젝트 id 또는 제목") }, required: ["project"] },
    async run(args) {
      const project = text(args.project);
      if (!project) throw new ToolError("project를 적으세요.");
      return getProjectWhitepaper(project);
    },
  },
];

type Block = { id: string; type: string; has_children?: boolean } & Record<string, unknown>;
async function notionText(blockId: string, depth: number): Promise<string> {
  const lines: string[] = [];
  let cursor: string | undefined;
  do {
    const page = await callNotionRateLimited(() => getNotionClient().blocks.children.list({ block_id: blockId, start_cursor: cursor, page_size: 100 }));
    for (const raw of page.results) {
      const b = raw as unknown as Block;
      const data = b[b.type] as { rich_text?: { plain_text: string }[]; title?: string; checked?: boolean } | undefined;
      const t = data?.rich_text?.map((r) => r.plain_text).join("") ?? (b.type === "child_page" ? `[하위 페이지] ${data?.title ?? ""} (${b.id})` : "");
      const prefix = { heading_1: "# ", heading_2: "## ", heading_3: "### ", heading_4: "#### ", bulleted_list_item: "- ", numbered_list_item: "1. ", to_do: data?.checked ? "[x] " : "[ ] ", quote: "> " }[b.type] ?? "";
      if (t) lines.push("  ".repeat(depth) + prefix + t);
      if (b.has_children && depth < 2 && b.type !== "child_page" && b.type !== "child_database") lines.push(await notionText(b.id, depth + 1));
    }
    cursor = page.has_more ? (page.next_cursor ?? undefined) : undefined;
  } while (cursor && lines.join("\n").length < MAX_TEXT);
  return lines.filter(Boolean).join("\n");
}

/** tools/call 하나. 도구 오류는 isError 결과로(프로토콜 오류가 아니라). */
export async function callTool(name: string, args: Args, member: MemberWithOpsRoles) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { content: [{ type: "text", text: `없는 도구: ${name}` }], isError: true };
  try {
    const result = await tool.run(args ?? {}, member);
    return { content: [{ type: "text", text: JSON.stringify(result, null, 1) }] };
  } catch (error) {
    if (!(error instanceof ToolError)) console.error(`[mcp] ${name}`, error);
    return { content: [{ type: "text", text: error instanceof ToolError ? error.message : "도구 실행 중 오류가 났습니다." }], isError: true };
  }
}
