// 프로젝트(= Notion Projects DB 한 행 = dh.past_projects 한 행)를 앱에서 만들고 고칠 때
// Notion 쪽에 쓰는 부분. 읽기는 whitepapers.ts가 한다. 만드는 경로는 dh/lib/projects.ts의
// createProject() 하나뿐이고, 이 파일은 그 안에서와 상세 화면의 수정(updateProject)에서만 쓴다.
//
// 쓰는 속성: Name(제목, "기업 (26.4Q)" / Side면 "(26.4Q-S)"), 분기("26-4Q"), 한줄설명,
// 기술분류(multi_select), PM·참여인원(People DB relation), 기업(Companies DB relation).
// "산업 분류"·"로고"는 기업 relation을 따라 끌어오는 rollup이라 프로젝트에선 못 쓴다 — 산업 분류는
// 연결된 Companies 페이지의 multi_select에 쓴다(writeCompanyIndustry). relation 이름·Companies DB는
// "산업 분류" rollup 설정에서 읽는다(companyLinkFromSchema).
import { ensurePeriodOption } from "./notionOptions";
import { callNotionRateLimited, getNotionClient } from "./notion";
import { memoryDelete, memoryGet, memorySet } from "./memoryCache";
import { listChildren, PROPERTY, projectsDatabaseId, sameNotionId, TEMPLATE_TITLE, type NotionBlock } from "./whitepapers";

// --- 순수 함수(테스트 대상) ---

// 2026, 4 → "26-4Q" (분기 속성 값 형식)
export function quarterLabel(year: number, quarter: number): string {
  return `${String(year % 100).padStart(2, "0")}-${quarter}Q`;
}

// "기업 (26.4Q)" / Side 프로젝트면 "기업 (26.4Q-S)". 기존 행들의 제목 형식이다(projectTextMatch.ts).
export function projectPageName(company: string, year: number, quarter: number, side = false): string {
  return `${company.trim()} (${String(year % 100).padStart(2, "0")}.${quarter}Q${side ? "-S" : ""})`;
}

// 제목 끝 "(…)"만 새 분기로 바꾼다. Side 표시(-S)는 side 인자로 정한다.
export function renamePageQuarter(name: string, year: number, quarter: number, side: boolean): string {
  return projectPageName(name.replace(/\s*\([^)]*\)\s*$/, ""), year, quarter, side);
}

export function isSideName(name: string): boolean {
  return /-S\)\s*$/.test(name);
}

export type ProjectPropertyInput = {
  name?: string;
  quarter?: string; // "26-4Q"
  oneLiner?: string | null;
  technology?: string[];
  pmIds?: string[];
  memberIds?: string[];
  // Companies DB 페이지 relation. property는 스키마에서 찾은 relation 이름("기업").
  company?: { property: string; pageId: string };
};

// propertyTypes: DB 스키마의 속성 이름 → 타입("select" 등). 분기처럼 select인지 글자인지
// 우리가 정할 수 없는 속성은 실제 타입에 맞춰 쓰고, DB에 없는 속성은 쓰지 않는다.
// 참여인원은 PM을 항상 포함한다 — 목록은 참여인원을 사람 목록으로, PM은 그중 표시로 읽는다.
export function toNotionProperties(
  input: ProjectPropertyInput,
  propertyTypes: Record<string, string>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const text = (content: string) => [{ type: "text", text: { content } }];
  const put = (property: string, value: string | string[]) => {
    const type = propertyTypes[property];
    const values = (Array.isArray(value) ? value : [value]).map((v) => v.trim()).filter(Boolean);
    if (type === "title") out[property] = { title: text(values.join(", ")) };
    else if (type === "rich_text") out[property] = { rich_text: values.length ? text(values.join(", ")) : [] };
    else if (type === "select") out[property] = { select: values[0] ? { name: values[0] } : null };
    else if (type === "multi_select") out[property] = { multi_select: values.map((name) => ({ name })) };
  };
  if (input.name !== undefined) out[PROPERTY.title] = { title: text(input.name.trim()) };
  if (input.quarter !== undefined) put(PROPERTY.quarter, input.quarter);
  if (input.oneLiner !== undefined) put(PROPERTY.oneLiner, input.oneLiner ?? "");
  if (input.technology !== undefined) put(PROPERTY.technology, input.technology);
  const relation = (ids: string[]) => ({ relation: [...new Set(ids)].map((id) => ({ id })) });
  if (input.pmIds !== undefined && propertyTypes[PROPERTY.pm] === "relation") out[PROPERTY.pm] = relation(input.pmIds);
  if (input.memberIds !== undefined && propertyTypes[PROPERTY.members] === "relation")
    out[PROPERTY.members] = relation([...(input.pmIds ?? []), ...input.memberIds]);
  if (input.company && propertyTypes[input.company.property] === "relation")
    out[input.company.property] = relation([input.company.pageId]);
  return out;
}

export type CompanyLink = { relation: string; databaseId: string; industryProperty: string };

type SchemaProperty = {
  type: string;
  multi_select?: { options?: { name: string }[] };
  relation?: { database_id?: string };
  rollup?: { relation_property_name?: string; rollup_property_name?: string };
};

// "산업 분류" rollup이 어느 relation(→ Companies DB)의 어느 속성을 끌어오는지 읽는다.
// rollup이 아니거나 relation을 못 찾으면 null(연결하지 않는다).
export function companyLinkFromSchema(properties: Record<string, SchemaProperty>): CompanyLink | null {
  const rollup = properties[PROPERTY.industry]?.rollup;
  const relation = rollup?.relation_property_name;
  const databaseId = relation ? properties[relation]?.relation?.database_id : undefined;
  if (!relation || !databaseId || !rollup?.rollup_property_name) return null;
  return { relation, databaseId, industryProperty: rollup.rollup_property_name };
}

// 이름 목록 합치기(앞뒤 공백·빈 값·중복 제거, 순서 유지).
export function mergeNames(...lists: string[][]): string[] {
  return [...new Set(lists.flat().map((v) => v.trim()).filter(Boolean))];
}

type RichTextItem = { plain_text?: string; href?: string | null; annotations?: Record<string, unknown> };

// 읽은 rich_text를 쓸 수 있는 형태로. 멘션·수식은 보이는 글자 그대로 옮긴다.
function writableRichText(items: unknown): unknown[] {
  return ((items ?? []) as RichTextItem[])
    .filter((t) => t.plain_text)
    .map((t) => ({
      type: "text",
      text: { content: t.plain_text, link: t.href ? { url: t.href } : null },
      ...(t.annotations ? { annotations: t.annotations } : {}),
    }));
}

const TEXT_BLOCKS = new Set([
  "paragraph", "heading_1", "heading_2", "heading_3", "heading_4", "bulleted_list_item", "numbered_list_item",
  "quote", "toggle", "to_do", "callout", "code",
]);

export type BlockPayload = { type: string; [key: string]: unknown };

// 템플릿 블록 하나를 새 페이지에 붙일 수 있는 형태로 바꾼다. 못 옮기는 블록(Notion에 올린
// 파일·이미지 — 만료 URL이라 다시 올려야 함, 하위 페이지·DB 등)은 null.
export function toBlockPayload(block: NotionBlock, children: BlockPayload[] = []): BlockPayload | null {
  const body = (block[block.type] ?? {}) as Record<string, unknown>;
  const withChildren = (value: Record<string, unknown>) =>
    ({ type: block.type, [block.type]: children.length ? { ...value, children } : value }) as BlockPayload;

  if (TEXT_BLOCKS.has(block.type)) {
    const value: Record<string, unknown> = { rich_text: writableRichText(body.rich_text) };
    if (typeof body.color === "string") value.color = body.color;
    if (block.type === "to_do") value.checked = Boolean(body.checked);
    if (block.type === "code") value.language = body.language ?? "plain text";
    if (block.type.startsWith("heading_") && body.is_toggleable) value.is_toggleable = true;
    if (block.type === "callout") {
      const icon = body.icon as { type?: string } | null;
      if (icon && icon.type !== "file") value.icon = icon;
    }
    return withChildren(value);
  }
  switch (block.type) {
    case "divider":
      return { type: "divider", divider: {} };
    case "table":
      if (!children.length) return null;
      return withChildren({
        table_width: body.table_width,
        has_column_header: Boolean(body.has_column_header),
        has_row_header: Boolean(body.has_row_header),
      });
    case "table_row":
      return { type: "table_row", table_row: { cells: ((body.cells ?? []) as unknown[]).map(writableRichText) } };
    case "column_list":
    case "column":
      // Notion은 빈 열·열 없는 묶음을 받지 않는다.
      return children.length ? withChildren({}) : null;
    case "image":
    case "bookmark":
    case "embed": {
      const external = (body.external as { url?: string } | undefined)?.url ?? (body.url as string | undefined);
      if (!external) return null;
      return block.type === "image"
        ? { type: "image", image: { type: "external", external: { url: external } } }
        : { type: block.type, [block.type]: { url: external } };
    }
    default:
      return null;
  }
}

// --- Notion 호출 ---

const SCHEMA_KEY = "projects-db-schema";
const TEMPLATE_KEY = "projects-db-template";
const LONG_TTL_MS = 60 * 60 * 1000;

export type ProjectsSchema = { types: Record<string, string>; technologyOptions: string[]; companyLink: CompanyLink | null };

export async function getProjectsSchema(): Promise<ProjectsSchema> {
  const cached = memoryGet<ProjectsSchema>(SCHEMA_KEY, LONG_TTL_MS);
  if (cached) return cached;
  const notion = getNotionClient();
  const db = await callNotionRateLimited(() => notion.databases.retrieve({ database_id: projectsDatabaseId() }));
  const properties = db.properties as Record<string, SchemaProperty>;
  const schema: ProjectsSchema = {
    types: Object.fromEntries(Object.entries(properties).map(([name, p]) => [name, p.type])),
    technologyOptions: (properties[PROPERTY.technology]?.multi_select?.options ?? []).map((o) => o.name),
    companyLink: companyLinkFromSchema(properties),
  };
  memorySet(SCHEMA_KEY, schema);
  return schema;
}

// --- Companies DB(기업 relation 대상) ---

const COMPANIES_SCHEMA_KEY = "companies-db-schema";
type CompaniesSchema = { link: CompanyLink; titleProperty: string; industryType: string | null; industryOptions: string[] };

// Companies DB의 제목 속성 이름과 산업 분류 선택지. 기업 relation이 없는 DB면 null.
export async function getCompaniesSchema(): Promise<CompaniesSchema | null> {
  const cached = memoryGet<CompaniesSchema>(COMPANIES_SCHEMA_KEY, LONG_TTL_MS);
  if (cached) return cached;
  const { companyLink } = await getProjectsSchema();
  if (!companyLink) return null;
  const notion = getNotionClient();
  const db = await callNotionRateLimited(() => notion.databases.retrieve({ database_id: companyLink.databaseId }));
  const properties = db.properties as Record<string, SchemaProperty>;
  const industry = properties[companyLink.industryProperty];
  const schema: CompaniesSchema = {
    link: companyLink,
    titleProperty: Object.entries(properties).find(([, p]) => p.type === "title")?.[0] ?? "Name",
    industryType: industry?.type ?? null,
    industryOptions: (industry?.multi_select?.options ?? []).map((o) => o.name),
  };
  memorySet(COMPANIES_SCHEMA_KEY, schema);
  return schema;
}

// 새 산업 분류 이름을 쓰면 Notion이 옵션을 만든다 — 다음 폼에서 바로 보이게 스키마 캐시를 비운다.
export function forgetCompaniesSchema(): void {
  memoryDelete(COMPANIES_SCHEMA_KEY);
}

// 기업 이름(+별칭)으로 Companies 페이지를 찾는다. 제목이 정확히 같은 첫 페이지.
// create=true면 없을 때 이름만 넣어 새로 만든다. 못 찾고 안 만들면 null.
// property는 프로젝트 쪽 relation 이름 — 그대로 ProjectPropertyInput.company로 넘기면 된다.
export async function findCompanyPage(
  names: string[],
  create: boolean,
): Promise<{ property: string; pageId: string; created: boolean } | null> {
  const schema = await getCompaniesSchema();
  const candidates = mergeNames(names);
  if (!schema || !candidates.length) return null;
  const notion = getNotionClient();
  for (const name of candidates) {
    const found = await callNotionRateLimited(() =>
      notion.databases.query({
        database_id: schema.link.databaseId,
        filter: { property: schema.titleProperty, title: { equals: name } },
        page_size: 1,
      }),
    );
    if (found.results[0]) return { property: schema.link.relation, pageId: found.results[0].id, created: false };
  }
  if (!create) return null;
  const page = await callNotionRateLimited(() =>
    notion.pages.create({
      parent: { database_id: schema.link.databaseId },
      properties: { [schema.titleProperty]: { title: [{ type: "text", text: { content: candidates[0] as string } }] } },
    }),
  );
  return { property: schema.link.relation, pageId: page.id, created: true };
}

// Companies 페이지의 산업 분류(multi_select)를 쓴다. merge면 지금 값에 더하고(removed는 뺀다), 아니면 바꾼다.
// 없는 이름은 Notion이 옵션으로 만든다. 기업에 남은 최종 값을 돌려준다(쓸 수 없는 DB면 null).
export async function writeCompanyIndustry(pageId: string, names: string[], merge: boolean, removed: string[] = []): Promise<string[] | null> {
  const schema = await getCompaniesSchema();
  if (!schema || schema.industryType !== "multi_select") return null;
  const notion = getNotionClient();
  const property = schema.link.industryProperty;
  let current: string[] = [];
  if (merge) {
    const page = await callNotionRateLimited(() => notion.pages.retrieve({ page_id: pageId }));
    const value = ("properties" in page ? page.properties[property] : undefined) as { multi_select?: { name: string }[] } | undefined;
    current = (value?.multi_select ?? []).map((o) => o.name);
  }
  const next = mergeNames(current.filter((name) => !removed.includes(name)), names);
  if (merge && next.length === current.length && next.every((name) => current.includes(name))) return current;
  await callNotionRateLimited(() =>
    notion.pages.update({
      page_id: pageId,
      properties: { [property]: { multi_select: next.map((name) => ({ name })) } },
    }),
  );
  if (next.some((name) => !schema.industryOptions.includes(name))) forgetCompaniesSchema();
  return next;
}

// 템플릿 행("백서 템플릿")의 본문을 새 페이지에 붙일 블록으로. Notion은 한 요청에 두 단계까지만
// 중첩을 받으므로 그 아래(4단계 이상)는 버린다.
// ponytail: 프로세스당 1시간 캐시. 템플릿을 고쳐도 최대 1시간 뒤에 반영된다.
async function templateBlocks(): Promise<BlockPayload[]> {
  const cached = memoryGet<BlockPayload[]>(TEMPLATE_KEY, LONG_TTL_MS);
  if (cached) return cached;
  const notion = getNotionClient();
  const found = await callNotionRateLimited(() =>
    notion.databases.query({
      database_id: projectsDatabaseId(),
      filter: { property: PROPERTY.title, title: { equals: TEMPLATE_TITLE } },
      page_size: 1,
    }),
  );
  const template = found.results[0];
  if (!template) return [];
  const convert = async (blockId: string, depth: number): Promise<BlockPayload[]> => {
    const out: BlockPayload[] = [];
    for (const block of await listChildren(blockId)) {
      const children = block.has_children && depth < 2 ? await convert(block.id, depth + 1) : [];
      const payload = toBlockPayload(block, children);
      if (payload) out.push(payload);
    }
    return out;
  };
  const blocks = await convert(template.id, 0);
  memorySet(TEMPLATE_KEY, blocks);
  return blocks;
}

// Notion 오류를 사람이 읽을 한국어로. 원인 코드는 서버 로그에 남긴다.
export function notionErrorMessage(err: unknown, action: string): string {
  const code = (err as { code?: string })?.code;
  console.error(`[projectNotion] ${action} 실패`, code, (err as Error)?.message);
  if (code === "object_not_found" || code === "restricted_resource")
    return `노션에서 ${action}하지 못했습니다. 프로젝트 DB에 연동 권한이 있는지 확인해 주세요.`;
  if (code === "validation_error")
    return `노션에서 ${action}하지 못했습니다. 노션 DB 속성 이름·형식이 바뀌었는지 확인해 주세요.`;
  if (code === "rate_limited") return `노션 요청이 많아 ${action}하지 못했습니다. 잠시 뒤 다시 시도해 주세요.`;
  return `노션에서 ${action}하지 못했습니다. 잠시 뒤 다시 시도해 주세요.`;
}

// 새 프로젝트 페이지를 만들고 템플릿 본문을 붙인다. 본문 복사가 실패해도 페이지는 남기고
// templateCopied=false로 알린다(속성은 이미 다 들어가 있다).
// 새 기술분류 이름을 쓰면 Notion이 옵션을 만든다 — 다음 폼에서 보이게 스키마 캐시를 비운다.
function forgetNewTechnology(technology: string[] | undefined, known: string[]): void {
  if (technology?.some((name) => name.trim() && !known.includes(name.trim()))) memoryDelete(SCHEMA_KEY);
}

// imageId(notionUpload.ts)가 있으면 본문 맨 앞에 넣는다 — 맨 앞 이미지가 썸네일이다. 이미지를 못 넣으면
// 이미지 없는 프로젝트를 조용히 남기지 않고, 방금 만든 페이지를 되돌리고 실패로 알린다.
export async function createProjectPage(
  input: ProjectPropertyInput,
  imageId?: string,
): Promise<{ id: string; url: string; templateCopied: boolean }> {
  if (input.quarter) await ensurePeriodOption(projectsDatabaseId(), PROPERTY.quarter, input.quarter);
  const notion = getNotionClient();
  const { types, technologyOptions } = await getProjectsSchema();
  const page = await callNotionRateLimited(() =>
    notion.pages.create({
      parent: { database_id: projectsDatabaseId() },
      properties: toNotionProperties(input, types) as Parameters<typeof notion.pages.create>[0]["properties"],
    }),
  );
  forgetNewTechnology(input.technology, technologyOptions);
  if (imageId) {
    const image = { type: "image", image: { type: "file_upload", file_upload: { id: imageId } } };
    try {
      await callNotionRateLimited(() =>
        notion.blocks.children.append({
          block_id: page.id,
          // SDK 2.3 타입에는 file_upload가 없다.
          children: [image] as unknown as Parameters<typeof notion.blocks.children.append>[0]["children"],
        }),
      );
    } catch (err) {
      await archiveProjectPage(page.id).catch((e) => console.error("[projectNotion] 페이지 되돌리기 실패", page.id, e));
      throw err;
    }
  }
  let templateCopied = true;
  try {
    const blocks = await templateBlocks();
    for (let i = 0; i < blocks.length; i += 100) {
      const chunk = blocks.slice(i, i + 100);
      await callNotionRateLimited(() =>
        notion.blocks.children.append({
          block_id: page.id,
          children: chunk as Parameters<typeof notion.blocks.children.append>[0]["children"],
        }),
      );
    }
  } catch (err) {
    console.error("[projectNotion] 백서 템플릿 본문 복사 실패 — 속성만 있는 페이지로 둔다", err);
    templateCopied = false;
  }
  return { id: page.id, url: "url" in page ? page.url : "", templateCopied };
}

export async function updateProjectPage(pageId: string, input: ProjectPropertyInput): Promise<void> {
  if (input.quarter) await ensurePeriodOption(projectsDatabaseId(), PROPERTY.quarter, input.quarter);
  const notion = getNotionClient();
  const { types, technologyOptions } = await getProjectsSchema();
  const properties = toNotionProperties(input, types);
  if (!Object.keys(properties).length) return;
  await callNotionRateLimited(() =>
    notion.pages.update({
      page_id: pageId,
      properties: properties as Parameters<typeof notion.pages.update>[0]["properties"],
    }),
  );
  forgetNewTechnology(input.technology, technologyOptions);
}

// DB 저장이 실패했을 때 방금 만든 페이지를 되돌린다(Notion 휴지통으로).
export async function archiveProjectPage(pageId: string): Promise<void> {
  const notion = getNotionClient();
  await callNotionRateLimited(() => notion.pages.update({ page_id: pageId, archived: true }));
}

// 수정 권한 판단과 쓰기 전 확인용. Projects DB의 페이지가 아니면 null.
export async function readProjectPage(
  pageId: string,
): Promise<{ id: string; name: string; pmIds: string[]; memberIds: string[]; companyIds: string[]; lastEditedTime: string | null } | null> {
  const notion = getNotionClient();
  const page = await callNotionRateLimited(() => notion.pages.retrieve({ page_id: pageId })).catch((err: unknown) => {
    if ((err as { code?: string })?.code === "object_not_found") return null;
    throw err;
  });
  if (!page || !("properties" in page)) return null;
  const parent = page.parent as { type: string; database_id?: string };
  if (parent.type !== "database_id" || !sameNotionId(parent.database_id, projectsDatabaseId())) return null;
  const props = page.properties as Record<string, { type?: string; relation?: { id: string }[]; title?: { plain_text?: string }[] }>;
  const ids = (p?: { relation?: { id: string }[] }) => (p?.relation ?? []).map((r) => r.id);
  return {
    id: page.id,
    name: (props[PROPERTY.title]?.title ?? []).map((t) => t.plain_text ?? "").join(""),
    pmIds: ids(props[PROPERTY.pm]),
    memberIds: ids(props[PROPERTY.members]),
    companyIds: ids(props[(await getProjectsSchema()).companyLink?.relation ?? "기업"]),
    lastEditedTime: "last_edited_time" in page ? page.last_edited_time : null,
  };
}
