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
import data from "../data/publicProjects.json";
import { prisma } from "@/lib/prisma";

// 홈페이지 상세 페이지 본문을 순서대로 줄인 형태.
export type PublicBlock =
  | { type: "heading"; text: string } // "프로젝트 소개"·"진행 프로세스"·"PM 소회" 같은 구역 제목
  | { type: "text"; text: string; bold?: true; list?: true; quote?: true }
  | { type: "image"; url: string };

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

export type PublicProjectsFile = {
  importedAt: string | null;
  projects: PublicProjectRecord[];
};

const STORE_KEY = "projects";
const fileProjects = (data as unknown as PublicProjectsFile).projects;
const normalizeId = (id: string) => id.replace(/-/g, "");

// 여러 요청이 매번 DB를 읽지 않게 잠깐(1분) 기억한다. 저장하면 바로 비운다(다른 인스턴스는 1분 안에 따라온다).
let cached: { at: number; records: PublicProjectRecord[] } | null = null;
const CACHE_MS = 60_000;

export async function loadPublicProjects(): Promise<PublicProjectRecord[]> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.records;
  const row = await prisma.prSiteContent.findUnique({ where: { key: STORE_KEY } });
  const records = Array.isArray(row?.data) ? (row.data as unknown as PublicProjectRecord[]) : fileProjects;
  cached = { at: Date.now(), records };
  return records;
}

export async function savePublicProjects(records: PublicProjectRecord[], updatedBy: string) {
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
