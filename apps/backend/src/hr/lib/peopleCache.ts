// 그핵드인 프로필 읽기. 2026-12부터 원본은 hr.profiles(DB)다 — Notion People DB는 승인된 수정을
// 한 방향으로 복사해 두는 사본이다(editRequestApproval.ts). 처음 채우기는 scripts/hr/importProfiles.ts.
// 아래 Notion 읽기(readNotionPeople·readNotionPerson)는 그 가져오기와 프로필 사진 동기화에만 쓴다.
// hr.profiles가 비어 있으면(가져오기 전) 예전처럼 Notion에서 바로 읽는다.
//
// 프로필 사진은 더 이상 본문 블록을 따로 조회하지 않는다 — 2026-09-28
// 일회성 마이그레이션(prisma/migrateProfileImages.ts)으로 Supabase Storage에
// 옮기고 그 영구 URL을 Notion "Profile Image URL" 속성에 저장해뒀기 때문에,
// 다른 속성들과 완전히 동일하게 한 번의 query-data-source로 같이 온다.
// 예전엔 사람마다 get-block-children을 따로 불러야 해서(N+1) 캐시 만료 직후
// 첫 요청자가 약 100초를 기다렸는데(실측, worklog §39), 이 변경으로 그 문제
// 자체가 사라졌다(worklog §40~41).
import { prisma } from "@/lib/prisma";
import { versioned } from "@/lib/versionedCache";
import { CACHE_TTL_MS, memoryDelete, memoryGet, memorySet, singleFlight } from "./memoryCache";
import {
  callNotionRateLimited,
  extractMultiSelect,
  extractPropertyText,
  getNotionClient,
  richTextToPlain,
} from "./notion";
import { scheduleProfileImageSync, type ImageCandidate } from "./profileImageSync";
import { publicImageUrl } from "./profileImage";

// 기수 20 임시 제외 필터는 2026-09-30에 제거했다 — 사진이 없는 신입도
// profileImageUrl=null로 목록에 들어가고, 프론트가 기본 프로필을 그린다
// (profileImageSync.ts).

const PROPERTY = {
  cohort: "기수",
  name: "Name",
  department: "학과",
  studentId: "학번",
  jobField: "직무 계열",
  team: "소속팀",
  position: "직책",
  currentCareer: "현재 커리어",
  linkedin: "LinkedIn",
  profileImageUrl: "Profile Image URL",
  email: "이메일",
} as const;

// 본문에서 이 3개 heading_1 아래에 있는 내용만 프로필 상세에 쓴다(§12.3).
// heading 자체보다 위(프로필 사진 블록)나, 이 셋 다 아닌 heading 아래 내용은
// 무시한다.
const SECTION_HEADINGS = ["Careers", "Activities", "Projects"] as const;
type SectionName = (typeof SECTION_HEADINGS)[number];

export type PersonSummary = {
  notionPageId: string;
  name: string;
  cohort: number;
  department: string[];
  // 노션 "학번"(입학 연도 두 자리, 21 = 21학번). 비어 있으면 null.
  studentId: number | null;
  // 2026-09-30: Notion "직무 계열"이 select → multi_select로 바뀌어 배열이다.
  jobField: string[];
  team: string[];
  position: string | null;
  currentCareerOneLine: string | null;
  linkedin: string | null;
  profileImageUrl: string | null;
};

const studentIdOf = (props: Record<string, unknown>) =>
  (props[PROPERTY.studentId] as { number?: number | null } | undefined)?.number ?? null;

const SUMMARY_SELECT = {
  notionPageId: true,
  name: true,
  cohort: true,
  department: true,
  studentId: true,
  jobField: true,
  team: true,
  position: true,
  currentCareerOneLine: true,
  linkedin: true,
  profileImageUrl: true,
} as const;

// 주소의 ID는 대시가 빠져 올 수도 있다. DB 키는 Notion API가 주는 대시 있는 모양이다.
export function dashedId(id: string): string {
  const hex = id.replace(/-/g, "");
  return /^[0-9a-f]{32}$/i.test(hex)
    ? `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`.toLowerCase()
    : id;
}

/** 목록·상세 메모리 캐시를 비운다(이 인스턴스만 — 다른 인스턴스는 5분 안에 맞춰진다). */
export function invalidatePeople(...notionPageIds: string[]): void {
  memoryDelete("list", ...notionPageIds.map(dashedId));
}

// 명단 전체(300명 가까이)를 읽을 때마다 다시 받지 않게, DB가 계산한 지문이 바뀌었을 때만 받는다(egress 절약).
const profilesVersion = async () =>
  (await prisma.$queryRaw<{ v: string | null }[]>`SELECT md5(string_agg(md5(p::text), '' ORDER BY p.notion_page_id)) AS v FROM hr.profiles p`)[0]?.v ?? "";
const readProfileSummaries = (): Promise<PersonSummary[]> =>
  versioned("hr:profiles", profilesVersion, () =>
    prisma.profile.findMany({ select: SUMMARY_SELECT, orderBy: [{ cohort: "asc" }, { name: "asc" }] }),
  );
/** 검색용 경력 글(사람 ID → 글). */
export const getCareersTexts = (): Promise<Map<string, string>> =>
  versioned("hr:careers", profilesVersion, async () => {
    const rows = await prisma.profile.findMany({ select: { notionPageId: true, careersText: true } });
    return new Map(rows.map((r) => [r.notionPageId, r.careersText]));
  });

/** fresh: 이 인스턴스 메모리(5분)를 건너뛰고 DB에서 읽는다 — 다른 Cloud Run 인스턴스에서 승인된 수정도 바로 보이게(홈페이지). */
export async function getPeopleList({ fresh = false } = {}): Promise<PersonSummary[]> {
  if (fresh) {
    const list = await readProfileSummaries();
    if (list.length) return list;
  }
  const inMemory = memoryGet<PersonSummary[]>("list");
  if (inMemory) return inMemory;

  return singleFlight("list", async () => {
    const list = await readProfileSummaries();
    // 아직 importProfiles를 안 돌린 환경: 예전처럼 Notion에서 읽는다.
    if (list.length === 0) return (await readNotionPeople()).list;
    memorySet("list", list);
    schedulePhotoScan();
    return list;
  });
}

// 프로필 사진은 아직 Notion 본문에 올린 사진을 옮겨 오는 방식이다(profileImageSync.ts). 그 후보(페이지 수정 시각)를
// 얻으려고 목록을 다시 만들 때마다(5분에 한 번 이하) 뒤에서 Notion 목록을 한 번 읽는다. 응답은 기다리지 않는다.
let photoScanAt = 0;
function schedulePhotoScan() {
  if (Date.now() - photoScanAt < CACHE_TTL_MS) return;
  photoScanAt = Date.now();
  void readNotionPeople()
    .then(({ imageCandidates }) => scheduleProfileImageSync(imageCandidates))
    .catch((error) => console.error("[people] 사진 확인용 Notion 목록 읽기 실패", error));
}

export async function readNotionPeople(): Promise<{ list: PersonSummary[]; imageCandidates: ImageCandidate[] }> {
  const databaseId = process.env.NOTION_PEOPLE_DATABASE_ID;
  if (!databaseId) {
    throw new Error("NOTION_PEOPLE_DATABASE_ID가 설정되지 않았습니다.");
  }
  const notion = getNotionClient();

  const people: PersonSummary[] = [];
  const imageCandidates: ImageCandidate[] = [];
  let cursor: string | undefined;
  do {
    const page = await callNotionRateLimited(() =>
      notion.databases.query({ database_id: databaseId, start_cursor: cursor, page_size: 100 }),
    );

    for (const row of page.results) {
      if (!("properties" in row)) continue;
      const props = row.properties as Record<string, unknown>;

      const cohortText = extractPropertyText(props[PROPERTY.cohort]);
      const name = extractPropertyText(props[PROPERTY.name]);
      const cohort = cohortText ? Number(cohortText) : NaN;
      // 이름·기수가 없으면 아직 정보가 안 채워진 자리표시자 행일 가능성이 커서
      // 건너뛴다 — 검색/필터 대상에 빈 카드가 섞이는 걸 방지.
      if (!name || !Number.isFinite(cohort)) continue;

      const profileImageUrl = publicImageUrl(extractPropertyText(props[PROPERTY.profileImageUrl]));
      // 전원이 후보다 — 실제로 Notion 블록을 확인할지는 profileImageSync가 확인 기록을
      // 보고 정한다(사진이 없는 신규 등록 + 이미 있는 사람의 교체 감지).
      if ("last_edited_time" in row) {
        imageCandidates.push({
          notionPageId: row.id,
          name,
          lastEditedTime: row.last_edited_time,
          hasImageUrl: Boolean(profileImageUrl),
        });
      }

      people.push({
        notionPageId: row.id,
        name,
        cohort,
        department: extractMultiSelect(props[PROPERTY.department]),
        studentId: studentIdOf(props),
        jobField: extractMultiSelect(props[PROPERTY.jobField]),
        team: extractMultiSelect(props[PROPERTY.team]),
        position: extractPropertyText(props[PROPERTY.position]),
        currentCareerOneLine: extractPropertyText(props[PROPERTY.currentCareer]),
        linkedin: extractPropertyText(props[PROPERTY.linkedin]),
        profileImageUrl,
      });
    }

    cursor = page.has_more ? (page.next_cursor ?? undefined) : undefined;
  } while (cursor);

  return { list: people, imageCandidates };
}

export type PersonDetail = PersonSummary & {
  email: string | null;
  // Careers/Activities/Projects 섹션. Notion block content를 그대로 저장하지
  // 않고 일반 텍스트로 변환해서 저장한다 — 수정 폼이 이 섹션을 "일반 텍스트
  // 입력창"으로 편집하게 설계했으므로(§12.3, 2026-09-28 결정), 조회 화면도
  // 같은 표현을 그대로 보여주면 된다(별도 블록 렌더러가 필요 없음).
  careersText: string;
  activitiesText: string;
  projectsText: string;
};

const DETAIL_SELECT = { ...SUMMARY_SELECT, email: true, careersText: true, activitiesText: true, projectsText: true } as const;

export async function getPersonDetail(id: string): Promise<PersonDetail | null> {
  const notionPageId = dashedId(id);
  const inMemory = memoryGet<PersonDetail>(notionPageId);
  if (inMemory) return inMemory;

  return singleFlight(notionPageId, async () => {
    // DB가 명단이다 — 없으면 없는 사람이다. 가져오기 전(표가 비어 있음)에만 예전처럼 Notion에서 읽는다.
    const detail =
      (await prisma.profile.findUnique({ where: { notionPageId }, select: DETAIL_SELECT })) ??
      ((await prisma.profile.count()) > 0 ? null : await readNotionPerson(notionPageId));
    if (detail) memorySet(notionPageId, detail);
    return detail;
  });
}

/** Notion 페이지 하나를 hr.profiles로 가져온다(이미 있으면 덮어쓴다). 그핵드인 사람이 아니면 null. 가져오기 스크립트 전용. */
export async function importProfileFromNotion(notionPageId: string): Promise<PersonDetail | null> {
  const detail = await readNotionPerson(notionPageId);
  if (!detail) return null;
  await prisma.profile.upsert({ where: { notionPageId: detail.notionPageId }, create: { ...detail, publishedAt: new Date() }, update: detail }); // Notion에서 가져온 사람은 이미 홈페이지에 있던 사람
  invalidatePeople(detail.notionPageId);
  return detail;
}

export async function readNotionPerson(notionPageId: string): Promise<PersonDetail | null> {
  const notion = getNotionClient();

  const page = await callNotionRateLimited(() => notion.pages.retrieve({ page_id: notionPageId })).catch(
    (err: unknown) => {
      // 없는 페이지 ID로 들어오면 Notion이 404를 준다 — 그대로 null 처리.
      if ((err as { code?: string })?.code === "object_not_found") return null;
      throw err;
    },
  );
  if (!page || !("properties" in page)) return null;
  const props = page.properties as Record<string, unknown>;

  const cohortText = extractPropertyText(props[PROPERTY.cohort]);
  const name = extractPropertyText(props[PROPERTY.name]);
  const cohort = cohortText ? Number(cohortText) : NaN;
  if (!name || !Number.isFinite(cohort)) return null;

  const sections = await fetchSections(notionPageId);

  return {
    notionPageId: page.id,
    name,
    cohort,
    department: extractMultiSelect(props[PROPERTY.department]),
    studentId: studentIdOf(props),
    jobField: extractMultiSelect(props[PROPERTY.jobField]),
    team: extractMultiSelect(props[PROPERTY.team]),
    position: extractPropertyText(props[PROPERTY.position]),
    currentCareerOneLine: extractPropertyText(props[PROPERTY.currentCareer]),
    linkedin: extractPropertyText(props[PROPERTY.linkedin]),
    profileImageUrl: publicImageUrl(extractPropertyText(props[PROPERTY.profileImageUrl])),
    email: extractPropertyText(props[PROPERTY.email]),
    careersText: sections.Careers,
    activitiesText: sections.Activities,
    projectsText: sections.Projects,
  };
}

// 본문 블록을 페이지네이션하며 순회해서, "Careers"/"Activities"/"Projects"
// heading_1 아래에 있는 문단·목록 블록만 일반 텍스트로 모은다. 프로필 사진
// 블록(맨 앞)처럼 인식 못 하는 heading 아래 내용은 버린다.
async function fetchSections(pageId: string): Promise<Record<SectionName, string>> {
  const notion = getNotionClient();
  const lines: Record<SectionName, string[]> = { Careers: [], Activities: [], Projects: [] };
  let current: SectionName | null = null;

  let cursor: string | undefined;
  do {
    const page = await callNotionRateLimited(() =>
      notion.blocks.children.list({ block_id: pageId, start_cursor: cursor, page_size: 100 }),
    );

    for (const block of page.results) {
      if (!("type" in block)) continue;
      const b = block as { type: string } & Record<string, unknown>;

      if (b.type === "heading_1") {
        const heading = richTextToPlain((b.heading_1 as { rich_text?: unknown })?.rich_text);
        current = (SECTION_HEADINGS as readonly string[]).includes(heading) ? (heading as SectionName) : null;
        continue;
      }
      if (!current) continue;

      const line = blockToLine(b);
      if (line !== null) lines[current].push(line);
    }

    cursor = page.has_more ? (page.next_cursor ?? undefined) : undefined;
  } while (cursor);

  return {
    Careers: lines.Careers.join("\n"),
    Activities: lines.Activities.join("\n"),
    Projects: lines.Projects.join("\n"),
  };
}

// bulleted_list_item은 "- "(마크다운 대시) 접두사로 표현한다 — Notion 자체가
// "-"+스페이스를 불릿으로 자동변환하는 마크다운 단축키를 쓰고, 나중에 승인
// write-back에서 텍스트를 다시 블록으로 되돌릴 때도 "줄이 '-'로 시작하면
// bulleted_list_item, 아니면 paragraph"라는 규칙을 그대로 재사용할 수 있다
// (2026-09-28 결정, 이전엔 "•" 기호를 썼는데 타이핑하기 불편해서 정정).
function blockToLine(block: { type: string } & Record<string, unknown>): string | null {
  if (block.type === "bulleted_list_item") {
    return `- ${richTextToPlain((block.bulleted_list_item as { rich_text?: unknown })?.rich_text)}`;
  }
  if (block.type === "paragraph") {
    return richTextToPlain((block.paragraph as { rich_text?: unknown })?.rich_text);
  }
  // 다른 블록 타입(표, 콜아웃 등)은 지금 데이터엔 없는 것으로 확인됐고
  // (§12.2 설계 당시 전수 조사), 나오면 일단 무시한다 — 과설계 방지.
  return null;
}
