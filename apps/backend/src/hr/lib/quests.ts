import { ApiError } from "./errors";
import { memoryGet, memorySet, singleFlight } from "./memoryCache";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";

// HR 퀘스트 보관함(/hr/quests). 공식 드라이브 "Growth Hackers"에서 기수별 리크루팅 퀘스트
// (서류·면접)를 실시간으로 읽는다. 드라이브는 운영 서버 서비스 계정
// (admin-backend-run@gh-adminpage)에 보기 권한으로 공유돼 있다. 쓰기는 하지 않는다.
//
// 같은 폴더에 지원자 제출물·채점 결과·면접관 배치표 같은 개인 정보가 섞여 있어서, 아래
// 규칙으로 퀘스트 자료(문제, 배포본, 모범답안, 면접 문제·대본)만 남긴다. 애매하면 뺀다.

// 51 서류퀘스트/51.11 지원서 및 퀘스트 파일, 52 면접/52.11 면접 퀘스트. 둘 다 바로 아래가
// "N기 …" 기수 폴더다. 51.12 지원자별 채점 결과는 루트로 잡지 않으므로 아예 읽지 않는다.
export const QUEST_ROOTS = [
  { id: "1RNVtdMyrTn1wjz0qvUaM-5IBS-p7j_g-", kind: "서류" },
  { id: "1ZxdjwfNuw4LxpycGjnlpF2ZpLhrsIrIZ", kind: "면접" },
] as const;

export type QuestKind = "서류" | "면접";
export type QuestFile = { id: string; name: string; mimeType: string; modifiedTime: string; path: string };
export type QuestGroup = { cohort: number; kind: QuestKind; files: QuestFile[] };

// 폴더 이름에 이 단어가 있으면 그 아래로 내려가지 않는다.
// - 지원자·제출·학회원 피드백: 지원자/학회원 이름이 붙은 답안(예: "학회원 피드백/sol_홍길동.py")
// - 채점 결과·51.12: 지원자별 점수
// - 배치: 면접관 배치표(학회원 가능 시간)
// - 응답·개인·명단·명부: 폼 응답, 개인 정보
// - 휴지통: 정리 안 된 옛 자료
// "채점표"는 폴더 단위로 막지 않는다 — "면접 대본 및 채점표" 폴더에 대본이 같이 있다.
// 그 안의 채점표 파일은 파일 규칙에서 빠진다.
const FOLDER_DENY = ["51.12", "채점 결과", "지원자", "제출", "학회원 피드백", "배치", "응답", "개인", "명단", "명부", "휴지통"];

// 파일 이름에 이 단어가 있으면 뺀다. 폴더 규칙 + 채점표(지원자별·종합 점수 시트).
// "채점 기준"(채점 기준.hwp)은 문제와 함께 쓰는 기준표라 남긴다.
const FILE_DENY = [...FOLDER_DENY, "채점표"];

// 형식으로 빼는 것:
// - 구글 폼: 응답이 폼에 붙어 있고 PDF로 내보낼 수도 없다(지원서 폼, 선호도 조사).
// - 바로가기: 대상이 어디든 될 수 있어 규칙을 적용할 수 없다.
// - CSV: 퀘스트 데이터셋. 양이 많고 실제 데이터인지 가상 데이터인지 확인할 수 없어 뺀다.
// - .DS_Store 같은 숨김 파일.
const MIME_DENY = new Set([
  "application/vnd.google-apps.form",
  "application/vnd.google-apps.shortcut",
  "text/csv",
]);

export function isExcludedFolder(name: string): boolean {
  return FOLDER_DENY.some((word) => name.includes(word));
}

export function isExcludedFile(name: string, mimeType: string): boolean {
  return name.startsWith(".") || MIME_DENY.has(mimeType) || FILE_DENY.some((word) => name.includes(word));
}

// 드라이브를 걸어서 모은 파일 하나. folders는 루트 바로 아래(기수 폴더)부터 파일의 부모까지.
export type RawEntry = { id: string; name: string; mimeType: string; modifiedTime: string; rootKind: QuestKind; folders: string[] };

// 걸어 온 파일들을 기수·종류별로 묶는다. 기수는 첫 폴더 이름의 "N기"에서 읽고, 없으면 버린다.
// 서류퀘스트 폴더 안에 있어도 경로나 이름에 "면접"이 있으면 면접으로 본다
// (예: "11기 지원서, 퀘스트 파일/면접 퀘스트", "9기 …/면접 현장 문제(9기)").
// 규칙은 걸을 때도 적용하지만, 여기서 한 번 더 걸러 순수 함수만으로도 안전하게 한다.
export function shapeQuests(entries: RawEntry[]): QuestGroup[] {
  const groups = new Map<string, QuestGroup>();
  for (const e of entries) {
    const cohort = Number(/(\d+)\s*기/.exec(e.folders[0] ?? "")?.[1]);
    if (!cohort) continue;
    if (e.folders.some(isExcludedFolder) || isExcludedFile(e.name, e.mimeType)) continue;
    const sub = e.folders.slice(1);
    const kind: QuestKind = e.rootKind === "면접" || [...sub, e.name].some((s) => s.includes("면접")) ? "면접" : "서류";
    const key = `${cohort}:${kind}`;
    const group = groups.get(key) ?? { cohort, kind, files: [] };
    group.files.push({ id: e.id, name: e.name, mimeType: e.mimeType, modifiedTime: e.modifiedTime, path: sub.join(" / ") });
    groups.set(key, group);
  }
  const kindOrder = { 서류: 0, 면접: 1 };
  for (const g of groups.values()) {
    g.files.sort((a, b) => a.path.localeCompare(b.path, "ko") || a.name.localeCompare(b.name, "ko"));
  }
  return [...groups.values()].sort((a, b) => b.cohort - a.cohort || kindOrder[a.kind] - kindOrder[b.kind]);
}

// --- 접근 권한 ---

// 리크루팅 자료라 현역(admin·acting)만 본다. hr 인증은 alumni도 통과시키므로 라우트에서 막는다
// (사이드바의 quest 앱도 ACTING_APPS에만 있다).
export function requireQuestAccess(member: MemberWithOpsRoles): void {
  if (member.role === "alumni") throw new ApiError("FORBIDDEN", "퀘스트 보관함은 admin과 acting만 볼 수 있습니다.");
}

// --- 드라이브 ---

const DRIVE = "https://www.googleapis.com/drive/v3/files";
const FOLDER = "application/vnd.google-apps.folder";

// Cloud Run에서는 메타데이터 서버가 실행 서비스 계정의 drive.readonly 토큰을 준다. 로컬에서는
// DRIVE_ACCESS_TOKEN에 서비스 계정을 가장한 토큰을 넣는다(.env.example 참고).
async function driveToken(): Promise<string> {
  if (process.env.DRIVE_ACCESS_TOKEN) return process.env.DRIVE_ACCESS_TOKEN;
  const res = await fetch(
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token?scopes=https://www.googleapis.com/auth/drive.readonly",
    { headers: { "Metadata-Flavor": "Google" } },
  );
  if (!res.ok) throw new Error(`drive token: HTTP ${res.status}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

type DriveItem = { id: string; name: string; mimeType: string; modifiedTime: string };

async function listChildren(token: string, parent: string): Promise<DriveItem[]> {
  const items: DriveItem[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      q: `'${parent}' in parents and trashed=false`,
      fields: "nextPageToken,files(id,name,mimeType,modifiedTime)",
      pageSize: "1000",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
      ...(pageToken ? { pageToken } : {}),
    });
    const res = await fetch(`${DRIVE}?${params}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`drive files.list: HTTP ${res.status}`);
    const json = (await res.json()) as { files: DriveItem[]; nextPageToken?: string };
    items.push(...json.files);
    pageToken = json.nextPageToken;
  } while (pageToken);
  return items;
}

// 폴더를 병렬로 내려가며 파일을 모은다. 제외 폴더는 아예 열지 않는다. 전체 150개 남짓 폴더.
async function walk(token: string, folderId: string, rootKind: QuestKind, folders: string[]): Promise<RawEntry[]> {
  const children = await listChildren(token, folderId);
  const nested = await Promise.all(
    children.map((c) => {
      if (c.mimeType !== FOLDER) return [{ ...c, rootKind, folders }];
      if (isExcludedFolder(c.name)) return [];
      return walk(token, c.id, rootKind, [...folders, c.name]);
    }),
  );
  return nested.flat();
}

// 드라이브는 자주 바뀌지 않아 10분 캐시. 인스턴스마다 따로 갖는다.
const CACHE_KEY = "hr:quests";
const CACHE_TTL_MS = 10 * 60 * 1000;

export async function listQuests(): Promise<QuestGroup[]> {
  const cached = memoryGet<QuestGroup[]>(CACHE_KEY, CACHE_TTL_MS);
  if (cached) return cached;
  return singleFlight(CACHE_KEY, async () => {
    const token = await driveToken();
    const entries = (await Promise.all(QUEST_ROOTS.map((r) => walk(token, r.id, r.kind, [])))).flat();
    const groups = shapeQuests(entries);
    memorySet(CACHE_KEY, groups);
    return groups;
  });
}

// 구글 문서·슬라이드·시트·드로잉은 PDF로 내보낸다.
const EXPORT_AS_PDF = new Set([
  "application/vnd.google-apps.document",
  "application/vnd.google-apps.presentation",
  "application/vnd.google-apps.spreadsheet",
  "application/vnd.google-apps.drawing",
]);

// 파일 하나를 받아 브라우저로 흘려준다. 목록에 있는(=규칙을 통과한) id만 허용한다 —
// 임의의 드라이브 id를 프록시하지 않는다.
export async function fetchQuestFile(id: string): Promise<Response> {
  const file = (await listQuests()).flatMap((g) => g.files).find((f) => f.id === id);
  if (!file) throw new ApiError("NOT_FOUND", "퀘스트 파일을 찾을 수 없습니다.");

  const token = await driveToken();
  const pdf = EXPORT_AS_PDF.has(file.mimeType);
  const url = pdf
    ? `${DRIVE}/${id}/export?mimeType=application/pdf`
    : `${DRIVE}/${id}?alt=media&supportsAllDrives=true`;
  const upstream = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!upstream.ok || !upstream.body) throw new Error(`drive download ${id}: HTTP ${upstream.status}`);

  // PDF·이미지는 바로 보여주고, 나머지(docx, hwp, ipynb, zip, xlsx …)는 원래 이름으로 내려받게 한다.
  const type = pdf ? "application/pdf" : file.mimeType;
  const inline = type === "application/pdf" || type.startsWith("image/");
  const filename = pdf ? `${file.name}.pdf` : file.name;
  return new Response(upstream.body, {
    headers: {
      "Content-Type": inline ? type : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
