import { ApiError } from "./errors";
import { readThrough } from "./dbCache";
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
export type QuestTrack = "DA" | "DS" | "공통";
export type QuestType = "서류 문제" | "면접 문제" | "모범답안·풀이" | "면접 대본" | "채점 기준" | "지원서 양식" | "데이터·코드" | "기타";
export type QuestFile = {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  path: string;
  track: QuestTrack;
  type: QuestType;
  title: string;
  /** 최종본이면 true. 화면은 기본으로 최종본만 보여 주고 "전체 파일 보기"에서 나머지를 편다(markFinal). */
  final: boolean;
};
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
    const path = sub.join(" / ");
    group.files.push({
      id: e.id,
      name: e.name,
      mimeType: e.mimeType,
      modifiedTime: e.modifiedTime,
      path,
      track: questTrack(e.name, sub),
      type: questType(e.name, path, kind),
      title: questTitle(e.name, sub, cohort),
      final: false,
    });
    groups.set(key, group);
  }
  const kindOrder = { 서류: 0, 면접: 1 };
  for (const g of groups.values()) {
    g.files.sort((a, b) => a.path.localeCompare(b.path, "ko") || a.name.localeCompare(b.name, "ko"));
    g.files = markFinal(g.files);
  }
  return [...groups.values()].sort((a, b) => b.cohort - a.cohort || kindOrder[a.kind] - kindOrder[b.kind]);
}

// --- 분류: 트랙(DA/DS/공통)·유형·읽기 쉬운 제목 ---
// 규칙은 9~20기 실제 드라이브 이름을 보고 맞췄다. 새 기수 이름이 엉뚱하게 잡히면 여기만 고친다.

// 영문자에 붙지 않은 "DA"/"DS"만 본다("DA_Quest", "_DS_", "DA면접실"은 맞고 "DATA", "DSS"는 아님).
const DA_TOKEN = /(^|[^A-Za-z])DA(?![A-Za-z])|DataAnalysis/;
const DS_TOKEN = /(^|[^A-Za-z])DS(?![A-Za-z])/;
// 트랙 표시가 없을 때만 쓰는 주제어. 옛 기수(10·11·13·15기)는 DS 쪽 코딩 과제 폴더 이름이 이렇다.
const DA_HINT = /비즈니스 인사이트/;
const DS_HINT = /algorithm|programming|pandas|모델링|알고리즘|추천 시스템/i;

function explicitTrack(text: string): QuestTrack | null {
  const da = DA_TOKEN.test(text);
  const ds = DS_TOKEN.test(text);
  if (da && ds) return "공통"; // "면접문제(대기실,DA,DS)"
  if (da) return "DA";
  if (ds) return "DS";
  return text.includes("공통") ? "공통" : null;
}

// 파일 이름 → 가까운 폴더부터 거슬러 올라가며 DA/DS/공통 표시를 찾는다
// ("16기_퀘스트 / DA / Programming / quest-1 / solution.ipynb"는 DA). 표시가 없으면 주제어, 그래도 없으면 공통.
export function questTrack(name: string, folders: string[]): QuestTrack {
  for (const text of [name, ...[...folders].reverse()]) {
    const track = explicitTrack(text);
    if (track) return track;
  }
  const all = [...folders, name].join(" / ");
  if (DA_HINT.test(all)) return "DA";
  if (DS_HINT.test(all)) return "DS";
  return "공통";
}

const DATA_EXT = new Set(["py", "txt", "cpp", "c", "java", "js", "r", "sql", "json", "csv", "xlsx", "xls", "zip", "png", "jpg", "jpeg", "gif"]);

function splitExt(name: string): { base: string; ext: string } {
  const m = /^(.*)\.([A-Za-z0-9]{1,5})$/.exec(name);
  return m ? { base: m[1]!, ext: m[2]!.toLowerCase() } : { base: name, ext: "" };
}

export function questType(name: string, path: string, kind: QuestKind): QuestType {
  const { base, ext } = splitExt(name);
  if (name.includes("채점")) return "채점 기준"; // 채점표는 제외 규칙에서 이미 빠졌다
  if (`${path} / ${name}`.includes("대본")) return "면접 대본"; // "면접대본/문제풀이실_2차 리허설 수정"도 대본
  if (name.includes("지원서") && !/퀘스트|문제/.test(name)) return "지원서 양식";
  if (/모범|답안|풀이\s*O|^sol(ution)?$/i.test(base)) return "모범답안·풀이";
  if (/수정사항|후보|구상/.test(name)) return "기타";
  if (DATA_EXT.has(ext)) return "데이터·코드"; // answer.txt·testcase.txt는 채점용 입출력
  return kind === "면접" ? "면접 문제" : "서류 문제";
}

// 확장자·"(1)" 사본 꼬리표·이 기수 표시("20기_", "[19기 리크루팅]", "GH_", "(9기)")를 걷어낸다.
// 다른 기수 표시("18기 퀘스트 모음")는 정보라 남긴다. "Quest_1"·"solution"처럼 이름만으론
// 알 수 없으면 바로 위 폴더 이름을 앞에 붙인다("quest 2 · sol").
const GENERIC_TITLE = /^(quest\s*\d+|solution|sol|answer\s*\d*|testcase\s*\d*|grader|testcase generator)$/i;

function cleanTitle(text: string, cohort: number): string {
  return splitExt(text)
    .base.replace(/\s\(\d{1,2}\)$/, "")
    .replace(new RegExp(`^\\[\\s*${cohort}기[^\\]]*\\]`), "")
    .replace(/^(GH|Growth\s?Hackers)(?=[\s_\d])[\s_]*/i, "")
    .replace(new RegExp(`\\(?(?<!\\d)${cohort}기\\)?`, "g"), " ")
    .replace(/[\s_]\d{10,}$/, "") // "…_ver1_260131185342" 내보내기 시각
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function questTitle(name: string, folders: string[], cohort: number): string {
  const title = cleanTitle(name, cohort) || name;
  if (!GENERIC_TITLE.test(title)) return title;
  const parent = folders.length > 0 ? cleanTitle(folders[folders.length - 1]!, cohort) : "";
  return parent && parent.toLowerCase() !== title.toLowerCase() ? `${parent} · ${title}` : title;
}

// --- 최종본 고르기 ---
// 한 기수·단계 폴더에 작업본·디자인 시안·ver1/ver2·초안이 같이 쌓여 있어(19기 서류는 26개)
// 기본 화면에는 최종본만 남긴다. 나머지도 지우지 않고 final: false로 보낸다("전체 파일 보기").
// 1) "_배포용"처럼 배포 폴더가 있으면, 배포 폴더에 있는 유형(문제·지원서 양식)은 배포본만 쓴다.
//    모범답안·채점 기준은 지원자에게 배포하지 않으니 작업 폴더 것을 그대로 둔다.
// 2) 수정사항·후보·구상·초안·draft·old는 그 기수·단계에 다른 자료가 하나라도 있으면 뺀다.
// 3) 테스트케이스·채점 스크립트 같은 데이터·코드는 뺀다(모범답안 sol.py는 유형이 달라 남는다).
// 4) 남은 것 중 트랙·유형·판(版) 표시를 뗀 제목이 같으면 가장 최근에 고친 하나만 남긴다.

const DRAFT = /수정사항|후보|구상|초안|draft|(^|[^a-z])old([^a-z]|$)/i;
const isDistributed = (f: QuestFile) => f.path.includes("배포");

// 같은 문서의 판을 묶는 열쇠. 제목(questTitle)에서 판 표시만 뗀다:
// "(260306 수정)", "[26. 3. 6. 수정]", "(2026.01.24. 수정)", "ver2", "v3", "최종", "final", "사본", "수정본", "수정1", "250808", "(1)".
export function versionKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[([][^)\]]*\d[^)\]]*수정[)\]]/g, " ")
    .replace(/(^|[^a-z])(ver|v)\.?\s*\d+(?![a-z])/g, "$1 ")
    .replace(/copy of|최종|final|사본|수정본|수정\s*\d*|\(\d{1,2}\)/g, " ")
    .replace(/(^|\D)\d{6,8}(?!\d)/g, "$1 ")
    .replace(/[\s_.·-]+/g, " ")
    .trim();
}

export function markFinal(files: QuestFile[]): QuestFile[] {
  const distributedTypes = new Set(files.filter(isDistributed).map((f) => f.type));
  const hasNonDraft = files.some((f) => f.type !== "데이터·코드" && !DRAFT.test(f.name));
  const latest = new Map<string, QuestFile>();
  for (const f of files) {
    if (f.type === "데이터·코드") continue;
    if (!isDistributed(f) && distributedTypes.has(f.type)) continue;
    if (hasNonDraft && DRAFT.test(f.name)) continue;
    const key = `${f.track}|${f.type}|${versionKey(f.title)}`;
    const prev = latest.get(key);
    if (!prev || f.modifiedTime > prev.modifiedTime) latest.set(key, f);
  }
  const keep = new Set([...latest.values()].map((f) => f.id));
  return files.map((f) => ({ ...f, final: keep.has(f.id) }));
}

// --- 접근 권한 ---

// 리크루팅 자료라 admin과 운영팀 직책이 있는 acting만 본다. hr 인증은 alumni·에듀세션 준회원(직책 없는 acting)도
// 통과시키므로 라우트에서 막는다(사이드바도 roleNav의 NO_TEAM_HIDDEN으로 같은 사람에게 quest·recruit를 숨긴다).
export const canAccessQuests = (member: MemberWithOpsRoles) => member.role === "admin" || (member.role === "acting" && member.opsRoles.length > 0);
export function requireQuestAccess(member: MemberWithOpsRoles): void {
  if (!canAccessQuests(member)) throw new ApiError("FORBIDDEN", "퀘스트 보관함은 관리자와 운영진만 볼 수 있습니다.");
}

// --- 드라이브 ---

export const DRIVE = "https://www.googleapis.com/drive/v3/files";
const FOLDER = "application/vnd.google-apps.folder";

// Cloud Run에서는 메타데이터 서버가 실행 서비스 계정의 drive.readonly 토큰을 준다. 로컬에서는
// DRIVE_ACCESS_TOKEN에 서비스 계정을 가장한 토큰을 넣는다(.env.example 참고).
// 앱에서 작성한 퀘스트를 드라이브에 올릴 때만 쓰기 범위(drive)를 청한다(questDrafts.ts) — 실제로
// 올라가는지는 서비스 계정이 그 폴더의 편집자인지에 달렸다.
export async function driveToken(scope = "https://www.googleapis.com/auth/drive.readonly"): Promise<string> {
  if (process.env.DRIVE_ACCESS_TOKEN) return process.env.DRIVE_ACCESS_TOKEN;
  const res = await fetch(
    `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token?scopes=${scope}`,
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
    items.push(...json.files.map((f) => ({ ...f, name: f.name.normalize("NFC") }))); // 맥에서 올린 이름은 NFD라 규칙이 안 맞는다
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

// 드라이브는 자주 바뀌지 않아 10분 캐시. 메모리 → hr.people_cache 순으로 읽고, 낡았으면 일단
// 낡은 목록을 주고 뒤에서 다시 걷는다(콜드 스타트마다 드라이브를 4초씩 걷지 않게).
// 제외 규칙이나 목록 모양을 바꾸면 키 버전을 올린다 — 옛 규칙으로 만든 목록이 남지 않게.
const LIST_CACHE_KEY = "quests:list:v4";
const LIST_TTL_MS = 10 * 60 * 1000;

export async function listQuests(): Promise<QuestGroup[]> {
  const groups = await readThrough(
    LIST_CACHE_KEY,
    async () => {
      const token = await driveToken();
      return shapeQuests((await Promise.all(QUEST_ROOTS.map((r) => walk(token, r.id, r.kind, [])))).flat());
    },
    LIST_TTL_MS,
  );
  return groups ?? [];
}

// 목록에 있는(=규칙을 통과한) 파일만 연다 — 임의의 드라이브 id를 프록시하지 않는다.
export async function findQuestFile(id: string): Promise<QuestFile> {
  const file = (await listQuests()).flatMap((g) => g.files).find((f) => f.id === id);
  if (!file) throw new ApiError("NOT_FOUND", "퀘스트 파일을 찾을 수 없습니다.");
  return file;
}

// 구글 문서·슬라이드·시트·드로잉은 PDF로 내보낸다.
export const EXPORT_AS_PDF = new Set([
  "application/vnd.google-apps.document",
  "application/vnd.google-apps.presentation",
  "application/vnd.google-apps.spreadsheet",
  "application/vnd.google-apps.drawing",
]);

// 원본 파일 하나를 받아 브라우저로 흘려준다("원본 받기"와 Storage를 못 쓸 때의 대체 경로).
// 앱 안에서 읽기는 questContent.ts.
export async function fetchQuestFile(id: string): Promise<Response> {
  const file = await findQuestFile(id);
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
