import type { QuestDraftSummary, QuestFile, QuestGroup, QuestStage, QuestTrack, QuestType } from "../hr/lib/api";

// 드라이브 파일과 앱에서 작성한 퀘스트를 한 목록(단계 × 트랙 × 유형 칸)으로 합치는 순수 함수들.
// 화면(QuestBrowser)과 새 퀘스트 창이 같이 쓴다.

export type QuestItem = QuestFile & { cohort: number; draft?: QuestDraftSummary };
export type BoardGroup = { cohort: number; kind: QuestStage; files: QuestItem[] };
export type QuestSlot = { cohort: number; stage: QuestStage; track: QuestTrack; type: QuestType };

export const STAGES: QuestStage[] = ["서류", "면접"];
export const TRACKS: QuestTrack[] = ["공통", "DA", "DS"];
export const TYPE_ORDER: QuestType[] = ["서류 문제", "면접 문제", "모범답안·풀이", "면접 대본", "채점 기준", "지원서 양식", "데이터·코드", "기타"];
/** 단계에 맞는 "문제" 유형. 새 퀘스트 창의 기본값. */
export const problemType = (stage: QuestStage): QuestType => (stage === "면접" ? "면접 문제" : "서류 문제");

const DRAFT_PREFIX = "draft:";
export const draftItemId = (id: string) => `${DRAFT_PREFIX}${id}`;

export function draftToItem(d: QuestDraftSummary): QuestItem {
  return {
    id: draftItemId(d.id),
    name: d.title,
    mimeType: "text/markdown",
    modifiedTime: d.updatedAt,
    path: "",
    track: d.track,
    type: d.type,
    title: d.title,
    final: d.status === "done", // 완료한 것은 그 기수의 최종본으로 센다
    cohort: d.cohort,
    draft: d,
  };
}

// 드라이브 묶음 + 앱 작성 퀘스트 → 기수·단계별 묶음. 앱에서 드라이브로 올린 파일은 드라이브 쪽을 숨긴다(한 번만 보이게).
export function mergeBoard(groups: QuestGroup[], drafts: QuestDraftSummary[]): BoardGroup[] {
  const uploaded = new Set(drafts.map((d) => d.driveFileId).filter(Boolean));
  const map = new Map<string, BoardGroup>();
  const get = (cohort: number, kind: QuestStage) => {
    const key = `${cohort}:${kind}`;
    let g = map.get(key);
    if (!g) map.set(key, (g = { cohort, kind, files: [] }));
    return g;
  };
  for (const g of groups) {
    const files = g.files.filter((f) => !uploaded.has(f.id)).map((f) => ({ ...f, cohort: g.cohort }));
    get(g.cohort, g.kind).files.push(...files);
  }
  for (const d of drafts) get(d.cohort, d.stage).files.push(draftToItem(d));
  return [...map.values()].sort((a, b) => b.cohort - a.cohort || STAGES.indexOf(a.kind) - STAGES.indexOf(b.kind));
}

/** 기본 화면에 보일 것: 최종본 + 앱에서 작성한 것(작성 중이어도 쓰는 사람이 찾게). */
export const isShownByDefault = (f: QuestItem) => f.final || !!f.draft;

export function cohortsOf(groups: BoardGroup[], added: number[] = []): number[] {
  return [...new Set([...groups.map((g) => g.cohort), ...added])].sort((a, b) => b - a);
}

/** 지난 기수: 드라이브에 원래 있던 파일이 있는 기수(mergeBoard가 앱에서 올린 파일은 이미 뺐다). 새 퀘스트를 못 만든다 — 서버도 막는다(questDrafts.ts pastCohorts). */
export function pastCohortsOf(groups: BoardGroup[]): Set<number> {
  return new Set(groups.filter((g) => g.files.some((f) => !f.draft)).map((g) => g.cohort));
}

export const nextCohort = (cohorts: number[]) => (cohorts.length ? Math.max(...cohorts) + 1 : 1);

// 새 퀘스트의 시작점 후보: 이전 기수들의 같은 단계 최종본(드라이브 최종본 + 완료한 앱 작성 퀘스트).
// 같은 칸(트랙·유형)이 맞는 것 → 트랙만 맞는 것 → 나머지, 그 안에서 최근 기수부터.
export function importCandidates(board: BoardGroup[], slot: QuestSlot): QuestItem[] {
  const score = (f: QuestItem) => (f.track === slot.track ? 2 : 0) + (f.type === slot.type ? 1 : 0);
  return board
    .filter((g) => g.cohort < slot.cohort && g.kind === slot.stage)
    .flatMap((g) => g.files.filter((f) => f.final))
    .sort((a, b) => score(b) - score(a) || b.cohort - a.cohort || a.title.localeCompare(b.title, "ko"));
}

/** 가져오기 요청 필드. 앱 작성 퀘스트면 basedOnDraftId, 드라이브 파일이면 basedOnFileId. */
export function importSource(item: QuestItem): { basedOnFileId?: string; basedOnDraftId?: string } {
  return item.draft ? { basedOnDraftId: item.draft.id } : { basedOnFileId: item.id };
}

// 본문의 att:<id>를 서명 URL로 바꾼다(미리 보기·내려받기). att:가 아니면 null, 모르는 id는 빈 주소.
export function resolveAttachment(url: string, urls: Map<string, string | null>): string | null {
  if (!url.startsWith("att:")) return null;
  return urls.get(url.slice(4)) ?? "";
}
