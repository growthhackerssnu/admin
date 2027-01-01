// 홈페이지(ghsnu.com/PROJECT)에 공개된 프로젝트 소개 — 저장해 둔 복사본을 읽는다.
//
// 백서(Notion)는 내부 문서라 alumni는 본인이 참여한 것만 보지만, 홈페이지에 공개된 소개는
// 누구에게나 보여준다. 서버가 홈페이지를 주기적으로 읽지 않는다: 일회성 스크립트
// (npm run public-projects:import, scripts/hr/importPublicProjects.ts)가 한 번 복사해서
// ../data/publicProjects.json에 Notion 프로젝트 ID별로 저장하고, 이미지(썸네일·본문)도
// Supabase Storage로 옮겨둔다.
//
// 2026-11-28부터 PR팀이 /pr 탭에서 직접 고친다. 고친 목록은 pr.site_content("projects" 키)에 통째로
// 저장되고, 그게 있으면 JSON 파일 대신 그것을 읽는다(파일은 처음 한 번의 초기값). 홈페이지(/site)와
// 프로젝트 앱이 같은 목록을 읽으므로 /pr에서 고치면 둘 다 바뀐다.
// 프로젝트 참여자는 프로젝트 앱에서 수정 요청을 올리고, PR팀이 /pr에서 승인하면 여기로 들어온다
// (src/pr/projectRequests.ts).
import { z } from "zod";
import data from "../data/publicProjects.json";
import { prisma } from "@/lib/prisma";
import { readSiteContent } from "@/lib/siteContent";
import { getThumbnails } from "./whitepaperThumbnails";

// 홈페이지 상세 페이지 본문을 순서대로 줄인 형태.
export type PublicBlock =
  | { type: "heading"; text: string } // "프로젝트 소개"·"진행 프로세스"·"PM 소회" 같은 구역 제목
  | { type: "text"; text: string; bold?: true; list?: true; quote?: true }
  | { type: "image"; url: string }
  | { type: "mermaid"; code: string }; // 다이어그램. 홈페이지가 그로스해커스 색으로 그린다(public/site/assets/diagram.js)

export type PublicProjectRecord = {
  notionPageId: string;
  sourceUrl: string; // 원본 홈페이지 상세 페이지
  label: string; // 홈페이지 목록의 라벨, 예: "25-3Q Side | 1SelfWorld"
  nameKo: string | null;
  nameEn: string | null;
  headline: string[]; // 프로젝트 제목(여러 줄일 수 있음)
  thumbnailUrl: string | null; // 기업 로고(Storage 복사본)
  blocks: PublicBlock[];
};

// 저장·요청 API가 같이 쓰는 검증(PUT /site, POST /whitepapers/:id/public-intro).
// notionPageId는 연결한 백서 ID(없으면 /pr 화면이 만든 "pr-..." ID — 프로젝트 앱에는 안 붙는다).
const publicBlockSchema = z.union([
  z.object({ type: z.literal("heading"), text: z.string() }),
  z.object({ type: z.literal("text"), text: z.string(), bold: z.literal(true).optional(), list: z.literal(true).optional(), quote: z.literal(true).optional() }),
  z.object({ type: z.literal("image"), url: z.string() }),
  z.object({ type: z.literal("mermaid"), code: z.string() }),
]);
export const publicProjectSchema = z.object({
  notionPageId: z.string().min(1),
  sourceUrl: z.string(),
  label: z.string().min(1, "프로젝트 이름(라벨)을 적어 주세요."),
  nameKo: z.string().nullable(),
  nameEn: z.string().nullable(),
  headline: z.array(z.string()),
  thumbnailUrl: z.string().nullable(),
  blocks: z.array(publicBlockSchema),
});

export type PublicProjectsFile = {
  importedAt: string | null;
  projects: PublicProjectRecord[];
};

const STORE_KEY = "projects";
const fileProjects = (data as unknown as PublicProjectsFile).projects;
export const normalizeId = (id: string) => id.replace(/-/g, "");

// 여러 요청이 매번 DB를 읽지 않게 잠깐(1분) 기억한다. 저장하면 바로 비운다(다른 인스턴스는 1분 안에 따라온다).
let cached: { at: number; records: PublicProjectRecord[] } | null = null;
const CACHE_MS = 60_000;

/**
 * 백서에서 가져온 썸네일(…/whitepapers/{페이지 id}-{올린 때}.jpg)은 저장된 주소 대신 그 백서의 지금 썸네일을 쓴다.
 * 백서 썸네일은 모양을 바꾸면 새 주소로 다시 만들어지는데, 소개 요청·공개본에는 고를 때의 주소가 남아
 * 늦게 승인하면 옛 모양이 홈페이지와 어드민에 되살아난다. 직접 올린 이미지와 홈페이지에서 옮긴 로고는 그대로 둔다.
 */
export function followWhitepaperThumbnails(
  records: PublicProjectRecord[],
  thumbnails: Record<string, { url: string | null; photo?: boolean }>,
): PublicProjectRecord[] {
  const current = new Map(Object.entries(thumbnails).map(([id, rec]) => [normalizeId(id), rec]));
  return records.map((record) => {
    const pageId = /\/whitepapers\/([0-9a-f-]{36})-[0-9a-z]+\.jpg/.exec(record.thumbnailUrl ?? "")?.[1];
    const now = pageId ? current.get(normalizeId(pageId)) : undefined;
    return now?.url && !now.photo && now.url !== record.thumbnailUrl ? { ...record, thumbnailUrl: now.url } : record;
  });
}

// fresh: 고쳐서 다시 저장하기 직전엔 캐시를 건너뛴다(다른 인스턴스에서 막 저장한 걸 덮지 않게).
export async function loadPublicProjects(fresh = false): Promise<PublicProjectRecord[]> {
  if (!fresh && cached && Date.now() - cached.at < CACHE_MS) return cached.records;
  const [row, thumbnails] = await Promise.all([
    readSiteContent(STORE_KEY),
    getThumbnails().catch((error) => {
      console.error("[public-projects] 백서 썸네일을 읽지 못해 저장된 주소를 그대로 씁니다", error);
      return {};
    }),
  ]);
  const stored = Array.isArray(row?.data) ? (row.data as unknown as PublicProjectRecord[]) : fileProjects;
  const records = followWhitepaperThumbnails(stored, thumbnails);
  cached = { at: Date.now(), records };
  return records;
}

export async function savePublicProjects(records: PublicProjectRecord[], updatedBy: string | null) {
  const json = records as unknown as object;
  await prisma.prSiteContent.upsert({
    where: { key: STORE_KEY },
    update: { data: json, updatedBy },
    create: { key: STORE_KEY, data: json, updatedBy },
  });
  cached = { at: Date.now(), records };
}

/** Notion 프로젝트 ID로 찾는 함수. 요청마다 loadPublicProjects 결과로 한 번 만든다. */
export function publicProjectLookup(records: PublicProjectRecord[]) {
  const byId = new Map(records.map((p) => [normalizeId(p.notionPageId), p]));
  return (notionPageId: string) => byId.get(normalizeId(notionPageId));
}
