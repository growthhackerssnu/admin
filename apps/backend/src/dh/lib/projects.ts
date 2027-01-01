import { z } from "zod";
import { Prisma, type OpsRole, type PastProject } from "@/generated/prisma";
import { ApiError } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";
import { hasOpsRole } from "@/portal/lib/opsRoles";
import { scheduleSlackGroups } from "@/portal/lib/slackGroups";
import { getPeopleList } from "@/hr/lib/peopleCache";
import { invalidateWhitepaperList } from "@/hr/lib/whitepapers";
import { adoptPlaceholder } from "@/nut/lib/contracts";
import { companyName as companyFromTitle } from "@/hr/lib/projectTextMatch";
import {
  archiveProjectPage,
  createProjectPage,
  findCompanyPage,
  writeCompanyIndustry,
  isSideName,
  notionErrorMessage,
  projectPageName,
  quarterLabel,
  readProjectPage,
  renamePageQuarter,
  updateProjectPage,
} from "@/hr/lib/projectNotion";

type Tx = Prisma.TransactionClient;

export const projectStatus = z.enum(["won", "in_progress", "completed", "cancelled"]);

const text = (max: number) => z.string().trim().max(max);

// 등록·수정에서 같이 쓰는 필드. 필수 여부는 호출하는 쪽에서 정한다.
export const projectFields = {
  title: text(300).min(1),
  year: z.number().int().min(2000).max(2100),
  quarter: z.number().int().min(1).max(4),
  status: projectStatus,
  summary: z.string().trim().max(5000).nullable(),
  ownerId: z.string().min(1).nullable(),
  contactId: z.string().min(1).nullable(),
  resultUrl: z.string().trim().url().max(2000).nullable(),
};

// 프로젝트 결과 링크는 사람이 입력한 외부 주소다. 화면에서 그대로 링크로 열 수 있으므로
// http(s)만 허용한다(javascript: 같은 스킴 차단).
export const httpUrl = (value: string | null | undefined) =>
  value === null || value === undefined || /^https?:\/\//i.test(value);

export function serializeProject(row: PastProject) {
  return {
    id: row.id,
    companyId: row.companyId,
    // Projects 앱(/projects/:notionPageId) 백서와 같은 Notion Projects DB 행이다. 직접 등록한 행은 null.
    notionPageId: row.notionPageId,
    title: row.title,
    year: row.year,
    quarter: row.quarter,
    status: row.status,
    summary: row.summary,
    ownerId: row.ownerId,
    contactId: row.contactId,
    resultUrl: row.resultUrl,
    sourceOutreachId: row.sourceOutreachId,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const projectOrderBy = [
  { year: { sort: "desc", nulls: "last" } },
  { quarter: { sort: "desc", nulls: "last" } },
  { createdAt: "desc" },
  { id: "desc" },
] satisfies Prisma.PastProjectOrderByWithRelationInput[];

// 담당자와 관계자는 사람이 고른 값이므로 실제로 있는 활성 회원 / 같은 기업 관계자인지 확인한다.
export async function assertProjectRefs(
  tx: Tx,
  companyId: string,
  refs: { ownerId?: string | null; contactId?: string | null },
) {
  if (refs.ownerId) {
    const owner = await tx.member.findFirst({ where: { id: refs.ownerId, active: true }, select: { id: true } });
    if (!owner) throw new ApiError("VALIDATION_ERROR", "담당자를 찾지 못했습니다.", { fieldErrors: { ownerId: "없는 회원" } });
  }
  if (refs.contactId) {
    const contact = await tx.contact.findFirst({ where: { id: refs.contactId, companyId }, select: { id: true } });
    if (!contact)
      throw new ApiError("VALIDATION_ERROR", "이 기업의 관계자가 아닙니다.", { fieldErrors: { contactId: "다른 기업의 관계자" } });
  }
}

// 수주에서 이어진 프로젝트의 진행 분기는 그 수주 작업의 회차 분기와 같아야 한다.
// 회차가 연결되지 않은 과거 수주는 비교할 근거가 없어 입력값을 그대로 받는다.
export function assertQuarterMatchesSource(
  source: { acquisitionRound: { targetQuarter: { year: number; quarter: number } } | null },
  year: number,
  quarter: number,
) {
  const expected = source.acquisitionRound?.targetQuarter;
  if (expected && (expected.year !== year || expected.quarter !== quarter))
    throw new ApiError("VALIDATION_ERROR", "수주 작업의 목표 분기와 다른 진행 분기는 근거 없이 입력할 수 없습니다.", {
      details: { expectedYear: expected.year, expectedQuarter: expected.quarter },
    });
}

const names = z.array(z.string().trim().min(1).max(100)).max(30);
const personIds = z.array(z.string().min(1).max(64)).max(50);

// 두 화면(프로젝트 탭 "프로젝트 만들기", 기업 관리 "협업 추가")이 같은 폼으로 보내는 같은 본문.
// POST /api/v1/whitepapers와 POST /api/v1/projects가 이것 하나로 검사한다.
/** 기업 영문명(companies.name_en) */
export const companyNameEn = z.string().trim().max(80).regex(/[A-Za-z0-9]/, "영문명은 영문으로 적어 주세요.").regex(/^[\x20-\x7e]+$/, "영문명은 영문으로 적어 주세요.");

export const createProjectBody = z.object({
  company: z.union([
    z.object({ id: z.string().min(1) }).strict(),
    z.object({ name: z.string().trim().min(1).max(200), description: z.string().trim().max(1000).optional() }).strict(),
  ]),
  // 기업 영문명. 배포 직후 열려 있던 옛 화면은 안 보내므로 여기서는 선택이고, 폼이 필수로 받는다.
  nameEn: companyNameEn.optional(),
  pageName: z.string().trim().max(200).optional(),
  title: projectFields.title, // 한줄설명
  year: projectFields.year,
  quarter: projectFields.quarter,
  side: z.boolean().optional(),
  status: projectFields.status,
  summary: projectFields.summary.optional(),
  resultUrl: projectFields.resultUrl.optional(),
  ownerId: projectFields.ownerId.optional(),
  contactId: projectFields.contactId.optional(),
  technology: names.optional(),
  industry: names.optional(),
  industryRemoved: names.optional(),
  imageId: z.string().uuid().optional(),
  pmIds: personIds.optional(),
  memberIds: personIds.optional(),
  sourceOutreachId: z.string().min(1).optional(),
  expectedSourceOutreachVersion: z.number().int().positive().optional(),
}).strict();

// ---------------------------------------------------------------------------
// 프로젝트를 새로 만드는 경로는 이 함수 하나뿐이다. 프로젝트 = Notion Projects DB 한 페이지 =
// dh.past_projects 한 행(notionPageId로 1:1). 대협 "협업 추가"(POST /api/v1/projects)와
// 프로젝트 탭 "프로젝트 만들기"(POST /api/v1/whitepapers)가 모두 이걸 부른다.
//
// 순서: 확인(읽기만) → Notion 페이지 생성(백서 템플릿 본문 복사) → DB 트랜잭션(다시 확인 +
// 새 기업 + 프로젝트 행). DB가 실패하거나(멱등 재생 경합 포함) 행이 남지 않았으면 방금 만든
// Notion 페이지를 휴지통으로 보내 반쪽 상태를 남기지 않는다. 끝나면 백서 목록 캐시를 비운다.
// ---------------------------------------------------------------------------

export type CreateProjectInput = {
  company: { id: string } | { name: string; description?: string };
  title: string; // 한줄설명. past_projects.title과 Notion "한줄설명"
  year: number;
  quarter: number;
  side?: boolean;
  nameEn?: string; // 기업 영문명(companies.name_en)
  pageName?: string; // Notion 제목. 없으면 "기업 (26.4Q)"
  technology?: string[];
  // 산업 분류는 기업의 값이다(Notion에선 기업 DB rollup). 기업의 지금 값에 더하고, 폼에서 뺀 것은 뺀다.
  industry?: string[];
  industryRemoved?: string[];
  imageId?: string; // 썸네일: POST /api/v1/whitepapers/images가 준 id
  pmIds?: string[];
  memberIds?: string[];
  status?: z.infer<typeof projectStatus> | null;
  summary?: string | null;
  ownerId?: string | null;
  contactId?: string | null;
  resultUrl?: string | null;
  sourceOutreachId?: string;
  expectedSourceOutreachVersion?: number;
};

const duplicateSource = (projectId: string) =>
  new ApiError("ALREADY_EXISTS", "이 수주 작업에서 이미 프로젝트가 등록됐습니다.", { details: { projectId } });

// 기업·수주 출처·담당자 확인. Notion을 만들기 전(prisma)과 트랜잭션 안(tx)에서 두 번 부른다.
// 새 기업이면 companyId 없이 이름만 돌려준다(만들기는 트랜잭션 안에서만).
async function checkCreateInput(
  db: Tx,
  input: CreateProjectInput,
): Promise<{ companyId: string | null; companyName: string; aliases: string[] }> {
  let companyId: string | null = null;
  let companyName: string;
  let aliases: string[] = [];
  if ("id" in input.company) {
    const company = await db.company.findUnique({ where: { id: input.company.id }, select: { id: true, name: true, aliases: true } });
    if (!company) throw new ApiError("VALIDATION_ERROR", "기업을 찾지 못했습니다.", { fieldErrors: { company: "없는 기업" } });
    companyId = company.id;
    companyName = company.name;
    aliases = company.aliases;
  } else {
    // 이름이 같은 기업을 자동으로 합치지 않는다. 후보를 돌려주고 사람이 고르게 한다.
    const same = await db.company.findMany({
      where: { name: { equals: input.company.name, mode: "insensitive" } },
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
      take: 10,
    });
    if (same.length)
      throw new ApiError("ALREADY_EXISTS", "같은 이름의 기업이 이미 있습니다. 기존 기업을 선택하세요.", {
        details: { candidateCompanyIds: same.map((company) => company.id) },
      });
    if (input.contactId)
      throw new ApiError("VALIDATION_ERROR", "이 기업의 관계자가 아닙니다.", { fieldErrors: { contactId: "다른 기업의 관계자" } });
    companyName = input.company.name;
  }

  if (input.sourceOutreachId) {
    const source = await db.outreach.findUnique({
      where: { id: input.sourceOutreachId },
      select: {
        id: true, companyId: true, version: true, outcomeStatus: true,
        acquisitionRound: { select: { targetQuarter: { select: { year: true, quarter: true } } } },
        sourcedProject: { select: { id: true } },
      },
    });
    if (!source) throw new ApiError("VALIDATION_ERROR", "수주 작업을 찾지 못했습니다.", { fieldErrors: { sourceOutreachId: "없는 작업" } });
    if (source.sourcedProject) throw duplicateSource(source.sourcedProject.id);
    if (source.outcomeStatus !== "won")
      throw new ApiError("STATE_CONFLICT", "수주 완료로 기록된 작업만 출처로 쓸 수 있습니다.");
    if (source.companyId !== companyId)
      throw new ApiError("VALIDATION_ERROR", "수주 작업의 기업과 다른 기업입니다.", { fieldErrors: { company: "수주 기업과 다름" } });
    if (source.version !== input.expectedSourceOutreachVersion)
      throw new ApiError("VERSION_CONFLICT", "수주 작업이 변경됐습니다. 다시 조회하세요.");
    assertQuarterMatchesSource(source, input.year, input.quarter);
  }
  await assertProjectRefs(db, companyId ?? "", input);
  return { companyId, companyName, aliases };
}

const sameIdKey = (id: string) => id.replace(/-/g, "");

// PM·참여인원은 그핵드인 명단(Notion People DB)에 있는 사람만 연결한다.
export async function assertKnownPeople(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const known = new Set((await getPeopleList()).map((p) => sameIdKey(p.notionPageId)));
  if (ids.some((id) => !known.has(sameIdKey(id))))
    throw new ApiError("VALIDATION_ERROR", "그핵드인 명단에 없는 사람이 있습니다. 목록에서 다시 골라 주세요.");
}

const joinOrNull = (values?: string[]) => (values?.length ? values.join(", ") : null);

/**
 * commit: DB 쓰기(write)를 트랜잭션으로 감싸 실행하는 호출부의 방법. 대협 경로는 멱등 키
 * 저장과 같은 트랜잭션(withIdempotency), 프로젝트 탭은 prisma.$transaction을 넘긴다.
 */
export async function createProject<R>(
  input: CreateProjectInput,
  actor: { id: string },
  commit: (write: (tx: Tx) => Promise<PastProject>) => Promise<R>,
): Promise<{ result: R; templateCopied: boolean }> {
  const people = [...(input.pmIds ?? []), ...(input.memberIds ?? [])];
  const [{ companyName, aliases }] = await Promise.all([checkCreateInput(prisma, input), assertKnownPeople(people)]);

  // Notion 기업 relation(산업 분류·로고 rollup의 출처). Companies 페이지를 이름으로 찾고 없으면 만든다.
  // Notion이 실패해도 프로젝트는 만든다 — 연결은 scripts/dh/linkProjectCompanies.ts로 다시 잇는다.
  const companyPage = await findCompanyPage([companyName, ...aliases], true).catch((err) => {
    console.error("[createProject] 노션 기업 페이지 찾기 실패 — 기업 연결 없이 만든다", err);
    return null;
  });

  let page: Awaited<ReturnType<typeof createProjectPage>>;
  try {
    page = await createProjectPage({
      name: input.pageName?.trim() || projectPageName(companyName, input.year, input.quarter, input.side),
      quarter: quarterLabel(input.year, input.quarter),
      oneLiner: input.title,
      technology: input.technology ?? [],
      pmIds: input.pmIds ?? [],
      memberIds: input.memberIds ?? [],
      ...(companyPage ? { company: companyPage } : {}),
    }, input.imageId);
  } catch (err) {
    throw new ApiError("SERVICE_UNAVAILABLE", notionErrorMessage(err, "프로젝트 페이지를 만들"));
  }

  const write = async (tx: Tx) => {
    const { companyId: existingId } = await checkCreateInput(tx, input);
    const companyId =
      existingId ??
      (await tx.company.create({
        data: { name: companyName, product: "description" in input.company ? (input.company.description ?? null) : null },
      })).id;
    // 영문명은 기업의 값이다. 이미 있으면(재수주) 그대로 두고, 고치기는 프로젝트 상세에서 한다.
    if (input.nameEn) await tx.company.updateMany({ where: { id: companyId, nameEn: null }, data: { nameEn: input.nameEn } });
    return tx.pastProject.create({
      data: {
        companyId,
        notionPageId: page.id,
        notionUrl: page.url || null,
        title: input.title,
        year: input.year,
        quarter: input.quarter,
        technologyCategory: joinOrNull(input.technology),
        industryCategory: joinOrNull(input.industry),
        status: input.status ?? null,
        summary: input.summary ?? null,
        ownerId: input.ownerId ?? null,
        contactId: input.contactId ?? null,
        resultUrl: input.resultUrl ?? null,
        sourceOutreachId: input.sourceOutreachId ?? null,
        createdById: actor.id,
        updatedById: actor.id,
      },
    });
  };

  const discardPage = () =>
    archiveProjectPage(page.id).catch((err) => console.error("[createProject] 노션 페이지 되돌리기 실패", page.id, err));
  let result: R;
  try {
    result = await commit(write);
  } catch (err) {
    await discardPage();
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002" && input.sourceOutreachId) {
      // 같은 수주 작업으로 동시에 두 번 등록하면 늦은 쪽이 unique에 걸린다. 먼저 만든 프로젝트를 알려 준다.
      const existing = await prisma.pastProject.findUnique({ where: { sourceOutreachId: input.sourceOutreachId }, select: { id: true } });
      if (existing) throw duplicateSource(existing.id);
    }
    throw err;
  }
  // 멱등 재생 경합이면 commit이 먼저 끝난 요청의 응답을 돌려주고 우리 행은 롤백됐을 수 있다.
  const saved = await prisma.pastProject.findUnique({ where: { notionPageId: page.id }, select: { id: true, companyId: true } });
  if (!saved) await discardPage();
  else {
    if (companyPage)
      await writeCompanyIndustry(companyPage.pageId, input.industry ?? [], true, input.industryRemoved)
        .then((industry) => industry && syncCompanyIndustry(saved.companyId, industry))
        .catch((err) => console.error("[createProject] 기업 산업 분류 맞추기 실패", companyPage.pageId, err));
    // 이름이 같은 더미에 적어 둔 수입 계획이 있으면 이 프로젝트의 금액으로 옮긴다.
    await adoptPlaceholder(saved.id, { side: input.side ?? false, memberCount: new Set(people).size || null }).catch((err) =>
      console.error("[createProject] 더미 수입 계획 옮기기 실패", saved.id, err),
    );
  }
  await invalidateWhitepaperList().catch((err) => console.error("[createProject] 백서 캐시 비우기 실패", err));
  scheduleSlackGroups(); // 새 프로젝트의 Slack 그룹
  return { result, templateCopied: page.templateCopied };
}

// 산업 분류는 기업의 값이라 그 기업의 프로젝트 행 전부를 같은 값으로 맞춘다(목록 필터·검색이 이 열을 읽는다).
// version은 올리지 않는다 — 다른 프로젝트를 고치던 사람의 저장이 충돌로 막히지 않게.
async function syncCompanyIndustry(companyId: string, industry: string[]) {
  await prisma.pastProject.updateMany({ where: { companyId }, data: { industryCategory: joinOrNull(industry) } });
}

// 프로젝트 상세에서 고치는 값. 분기는 year·quarter를 함께 보낸다.
export type UpdateProjectInput = {
  nameEn?: string; // 연결된 기업의 영문명
  pmIds?: string[];
  memberIds?: string[];
  oneLiner?: string;
  technology?: string[];
  industry?: string[]; // 연결된 Companies 페이지의 산업 분류를 이 값으로 바꾼다
  year?: number;
  quarter?: number;
  side?: boolean;
  companyId?: string; // 연결된 대협 기업을 바꾼다(Notion 기업 relation도 같이)
};

type Actor = { id: string; role: string; opsRoles: readonly { opsRole: OpsRole }[] };

// 누가 고칠 수 있나: 관리자, 대외협력 팀장(프로젝트·기업 정보 담당), 그 프로젝트의 PM·참여인원인
// 운영진(acting). 알럼나이는 본인 프로젝트여도 못 고친다 — 지난 기수 기록은 운영진이 관리한다.
export function canEditProject(member: Omit<Actor, "id">, viewerPersonId: string | null, page: { pmIds: string[]; memberIds: string[] }): boolean {
  if (member.role === "admin") return true;
  if (member.role !== "acting") return false;
  if (hasOpsRole(member, "external_lead")) return true;
  return Boolean(viewerPersonId && [...page.pmIds, ...page.memberIds].some((id) => sameIdKey(id) === sameIdKey(viewerPersonId)));
}

/** 무산된 프로젝트의 Notion 페이지 id(하이픈 뺀 모양). 홈페이지 숫자·수주 목표·목록 표시에 쓴다. */
export async function cancelledProjectPages(): Promise<Set<string>> {
  const rows = await prisma.pastProject.findMany({ where: { status: "cancelled", notionPageId: { not: null } }, select: { notionPageId: true } });
  return new Set(rows.map((r) => r.notionPageId!.replace(/-/g, "")));
}

/**
 * 무산 처리·되돌리기. 무산 프로젝트는 상세 페이지(주소) 말고는 어디에도 보이지 않는다(getWhitepaperList).
 * 무산을 풀면 상태를 비운다(예전 값을 모르니 '상태 모름' = 진행으로 본다).
 * 권한은 프로젝트를 만드는 사람과 같다(관리자·대외협력 팀장): 수주 목표·홈페이지 숫자·NUT에 걸린다.
 */
export async function setProjectCancelled(notionPageId: string, cancelled: boolean, actor: Actor) {
  if (!canCancelProject(actor)) throw new ApiError("FORBIDDEN", "관리자, 대외협력 팀장과 회장만 무산 처리할 수 있습니다.");
  const dashed = notionPageId.includes("-")
    ? notionPageId
    : notionPageId.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  const row = await prisma.pastProject.findFirst({ where: { notionPageId: { in: [notionPageId, dashed] } }, select: { id: true, status: true } });
  if (!row) throw new ApiError("NOT_FOUND", "대협 프로젝트 행이 없어 무산 처리할 수 없습니다.");
  if ((row.status === "cancelled") === cancelled) return;
  // NUT 금액(계약)도 같이 취소한다: 무산 프로젝트는 프로젝트 탭에서 빠지니 총무가 따로 정리할 곳이 없다.
  // 무산을 풀면 프로젝트 상태 '모름'에 맞는 계약 상태(진행)로 돌린다.
  await prisma.$transaction([
    prisma.pastProject.update({
      where: { id: row.id },
      data: { status: cancelled ? "cancelled" : null, updatedById: actor.id, version: { increment: 1 } },
    }),
    prisma.nutProjectContract.updateMany({ where: { pastProjectId: row.id }, data: { status: cancelled ? "cancelled" : "active" } }),
  ]);
}

// 만들기는 대협 경로와 같은 권한(관리자·대외협력 팀장)이다 — 경로가 하나이니 권한도 하나.
/** 무산 처리·취소: 관리자(마스터 포함)와, 운영 기수의 대외협력 팀장·회장(Jay 2026-12-13). */
export function canCancelProject(member: Omit<Actor, "id">): boolean {
  return member.role === "admin" || (member.role === "acting" && hasOpsRole(member, "external_lead", "president"));
}

export function canCreateProject(member: Omit<Actor, "id">): boolean {
  return member.role === "admin" || (member.role === "acting" && hasOpsRole(member, "external_lead"));
}

export async function updateProject(notionPageId: string, input: UpdateProjectInput, actor: Actor, viewerPersonId: string | null): Promise<void> {
  if ((input.year === undefined) !== (input.quarter === undefined))
    throw new ApiError("VALIDATION_ERROR", "분기는 연도와 분기를 함께 보내야 합니다.");
  let page: Awaited<ReturnType<typeof readProjectPage>>;
  try {
    page = await readProjectPage(notionPageId);
  } catch (err) {
    throw new ApiError("SERVICE_UNAVAILABLE", notionErrorMessage(err, "프로젝트를 읽"));
  }
  if (!page) throw new ApiError("NOT_FOUND", "프로젝트를 찾지 못했습니다.");
  if (!canEditProject(actor, viewerPersonId, page))
    throw new ApiError("FORBIDDEN", "이 프로젝트의 PM·참여인원(운영진), 대외협력 팀장, 관리자만 고칠 수 있습니다.");
  await assertKnownPeople([...(input.pmIds ?? []), ...(input.memberIds ?? [])]);

  const year = input.year;
  const quarter = input.quarter;
  const quarterChanged = year !== undefined && quarter !== undefined;
  // 기업을 바꾸면 그 기업의 Notion 페이지로 relation을 바꾼다(없으면 만든다).
  const newCompany = input.companyId
    ? await prisma.company.findUnique({ where: { id: input.companyId }, select: { id: true, name: true, aliases: true } })
    : null;
  if (input.companyId && !newCompany) throw new ApiError("VALIDATION_ERROR", "대협 기업 목록에 없는 기업입니다.");
  // 기업 relation이 비어 있으면(옛 행) 이번에 잇는다. 대협 행의 기업 이름 → 없으면 제목 "기업 (분기)".
  let companyLink: Awaited<ReturnType<typeof findCompanyPage>> = null;
  if (newCompany) {
    companyLink = await findCompanyPage([newCompany.name, ...newCompany.aliases], true).catch((err) => {
      throw new ApiError("SERVICE_UNAVAILABLE", notionErrorMessage(err, "기업 페이지를 찾"));
    });
  } else if (!page.companyIds.length) {
    const row = await prisma.pastProject.findUnique({
      where: { notionPageId: page.id },
      select: { company: { select: { name: true, aliases: true } } },
    });
    const names = row ? [row.company.name, ...row.company.aliases] : [companyFromTitle(page.name)];
    companyLink = await findCompanyPage(names, true).catch((err) => {
      if (input.industry !== undefined) throw new ApiError("SERVICE_UNAVAILABLE", notionErrorMessage(err, "기업 페이지를 찾"));
      console.error("[updateProject] 노션 기업 연결 실패 — 건너뛴다", err);
      return null;
    });
  }
  // 영문명은 기업의 값이라 대협 기업에 쓴다(Notion에는 칸이 없다).
  if (input.nameEn !== undefined) {
    const companyId = newCompany?.id ?? (await prisma.pastProject.findUnique({ where: { notionPageId: page.id }, select: { companyId: true } }))?.companyId;
    if (!companyId) throw new ApiError("VALIDATION_ERROR", "연결된 기업이 없어 영문명을 쓸 수 없습니다. 기업부터 연결하세요.");
    await prisma.company.update({ where: { id: companyId }, data: { nameEn: input.nameEn } });
  }
  const companyPageId = newCompany ? companyLink?.pageId : (page.companyIds[0] ?? companyLink?.pageId);
  if (input.industry !== undefined && !companyPageId)
    throw new ApiError("VALIDATION_ERROR", "이 프로젝트에 연결된 노션 기업을 찾지 못해 산업 분류를 쓸 수 없습니다.");
  let companyIndustry: string[] | null = null;
  try {
    await updateProjectPage(page.id, {
      ...(companyLink ? { company: companyLink } : {}),
      ...(quarterChanged
        ? {
            quarter: quarterLabel(year, quarter),
            name: renamePageQuarter(page.name, year, quarter, input.side ?? isSideName(page.name)),
          }
        : {}),
      oneLiner: input.oneLiner,
      technology: input.technology,
      pmIds: input.pmIds,
      // PM만 바꿔도 참여인원에 PM이 들어가게 지금 참여인원을 기준으로 맞춘다.
      memberIds: input.memberIds ?? (input.pmIds ? page.memberIds : undefined),
    });
    if (input.industry !== undefined && companyPageId) {
      await writeCompanyIndustry(companyPageId, input.industry, false);
      companyIndustry = input.industry;
    } else if (newCompany && companyPageId) {
      // 기업을 바꾸면 산업 분류도 새 기업의 것을 따른다(더할 것 없이 지금 값만 읽는다).
      companyIndustry = await writeCompanyIndustry(companyPageId, [], true);
    }
  } catch (err) {
    throw new ApiError("SERVICE_UNAVAILABLE", notionErrorMessage(err, "프로젝트를 고치"));
  }

  // 대협 쪽 행도 같은 값으로 맞춘다. 아직 가져오지 않은(행이 없는) 옛 프로젝트면 건너뛴다.
  const data: Prisma.PastProjectUpdateManyMutationInput = {
    ...(input.oneLiner !== undefined ? { title: input.oneLiner } : {}),
    ...(input.technology !== undefined ? { technologyCategory: joinOrNull(input.technology) } : {}),
    ...(companyIndustry ? { industryCategory: joinOrNull(companyIndustry) } : {}),
    ...(quarterChanged ? { year, quarter } : {}),
    ...(newCompany ? { companyId: newCompany.id } : {}),
  };
  const updated = Object.keys(data).length
    ? await prisma.pastProject.updateMany({
        where: { notionPageId: page.id },
        data: { ...data, updatedById: actor.id, version: { increment: 1 } },
      })
    : null;
  // 대협 행이 없던 옛 프로젝트에 기업을 이으면 행을 새로 만든다(기업 관리에 협업으로 보이게).
  if (newCompany && updated?.count === 0)
    await prisma.pastProject.create({
      data: {
        companyId: newCompany.id,
        notionPageId: page.id,
        title: input.oneLiner ?? page.name,
        ...(quarterChanged ? { year, quarter } : {}),
        createdById: actor.id,
        updatedById: actor.id,
      },
    });
  if (companyIndustry) {
    const row = await prisma.pastProject.findUnique({ where: { notionPageId: page.id }, select: { companyId: true } });
    if (row?.companyId) await syncCompanyIndustry(row.companyId, companyIndustry);
  }
  await invalidateWhitepaperList().catch((err) => console.error("[updateProject] 백서 캐시 비우기 실패", err));
}
