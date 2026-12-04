import { prisma } from "@/lib/prisma";
import { callNotionRateLimited, getNotionClient } from "@/hr/lib/notion";
import { DRIVE, driveToken } from "@/hr/lib/quests";
import { pdfToMarkdown } from "@/hr/lib/questMarkdown";
import { getFinanceOverview, resolvePeriodId } from "@/nut/lib/financeRepository";
import { canUseHome } from "@/opsTasks/rules";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";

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
    description: "그로스해커스가 기업과 한 프로젝트 목록(최근 순). 기업명·프로젝트 제목·분야로 거르거나 연도로 거른다.",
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
    description: "나에게 배정된 끝나지 않은 업무·일정·회의, 그리고 내가 맡은 컨택의 다음 할 일.",
    inputSchema: { type: "object", properties: {} },
    async run(_args, member) {
      const [tasks, deals] = await Promise.all([
        prisma.opsTask.findMany({
          where: { assigneeIds: { has: member.id }, status: { not: "done" } },
          orderBy: [{ startsAt: { sort: "asc", nulls: "last" } }],
          take: 50,
        }),
        prisma.engagement.findMany({
          where: { OR: [{ ownerId: member.id }, { coOwnerIds: { has: member.id } }], nextAction: { not: null }, stage: { notIn: ["completed", "closed"] } },
          include: { company: { select: { id: true, name: true } } },
          orderBy: { nextActionDueDate: { sort: "asc", nulls: "last" } },
          take: 30,
        }),
      ]);
      return {
        me: member.displayName,
        tasks: tasks.map((t) => ({ title: t.title, kind: t.kind, status: t.status, teams: t.teams, category: t.category, starts: t.startsAt?.toISOString() ?? null, ends: t.endsAt?.toISOString() ?? null, allDay: t.allDay })),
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
      if (!canUseHome(member.role, member.opsRoles.map((r) => r.opsRole), "NUT")) throw new ToolError("예산은 회장·부회장·총무·관리자만 볼 수 있습니다.");
      const o = await getFinanceOverview(await resolvePeriodId(null), { memberId: member.id, canEdit: false });
      return {
        period: o.period,
        currentCash: o.currentCash,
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
      const prefix = { heading_1: "# ", heading_2: "## ", heading_3: "### ", bulleted_list_item: "- ", numbered_list_item: "1. ", to_do: data?.checked ? "[x] " : "[ ] ", quote: "> " }[b.type] ?? "";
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
