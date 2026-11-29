import type { OutcomeStatus, PipelineStage, ProjectStatus } from "@/generated/prisma";

// 기업 관리 보드의 열 순서. 발굴은 연락 전 후보라 사람이 보드에 올렸거나 검색했을 때만 보인다.
export const pipelineStages = ["candidate", "contacted", "discussing", "won", "completed", "closed"] as const satisfies readonly PipelineStage[];

export type PipelineProject = { status: ProjectStatus | null; year: number | null; quarter: number | null };
export type PipelineInput = {
  /** 가장 최근 발송과 그 컨택 건의 결과. */
  lastSend: { at: Date; outcome: OutcomeStatus | null } | null;
  projects: PipelineProject[];
  /** 사람이 남긴 마지막 기록(발송·결과 기록·프로젝트 등록). 분기 종료 같은 자동 기록은 넣지 않는다. */
  lastActivityAt: Date | null;
  override: { stage: PipelineStage; setAt: Date } | null;
  /** 컨택(engagement)에서 사람이 가장 최근에 정한 단계. 보드에서 옮긴 단계와 같은 규칙으로, 더 나중 것이 이긴다. */
  engagement?: { stage: PipelineStage; setAt: Date } | null;
};

// 분기는 한국 시간으로 자른다. 인덱스는 year*4 + (quarter-1).
const KST = 9 * 3600_000;
export const quarterIndex = (at: Date) => {
  const kst = new Date(at.getTime() + KST);
  return kst.getUTCFullYear() * 4 + Math.floor(kst.getUTCMonth() / 3);
};
const projectIndex = (p: PipelineProject) => (p.year && p.quarter ? p.year * 4 + p.quarter - 1 : null);
// 그 분기가 끝나는 시각(다음 분기 첫날 0시 KST).
const quarterEnd = (index: number) => Date.UTC(Math.floor(index / 4), (index % 4) * 3 + 3, 1) - KST;
const activeProject = (p: PipelineProject) => p.status === "won" || p.status === "in_progress";

/**
 * 기록만으로 정한 단계.
 * - 진행 중(수주 완료·진행 중) 프로젝트가 있으면 수주.
 * - 프로젝트가 있고 그 뒤 발송이 없으면 프로젝트 완료. 상태 미기록인 예전 Notion 행도 지난 협업이라 완료로 본다.
 *   진행 분기가 없는 프로젝트는 시기를 몰라 그 뒤 발송을 재연락으로 보되, 그 발송이 수주면 이미 프로젝트가 된 수주로 본다.
 * - 그 밖에는 최근 발송의 결과: 대기·미기록 → 연락함, 논의 중 → 논의 중, 수주 → 수주, 거절·무응답 → 보류·거절.
 * - 발송도 프로젝트도 없으면 발굴.
 */
export function derivePipelineStage({ lastSend, projects }: PipelineInput): PipelineStage {
  if (projects.some(activeProject)) return "won";
  if (projects.length) {
    const dated = projects.map(projectIndex).filter((i): i is number => i !== null);
    const end = dated.length ? quarterEnd(Math.max(...dated)) : -Infinity;
    if (!lastSend || lastSend.at.getTime() <= end || (end === -Infinity && lastSend.outcome === "won")) return "completed";
  }
  if (!lastSend) return "candidate";
  switch (lastSend.outcome) {
    case "won": return "won";
    case "in_discussion": return "discussing";
    case "rejected":
    case "unresolved": return "closed";
    default: return "contacted";
  }
}

/**
 * 보드에 보일 단계. 사람이 옮긴 단계는 그 뒤에 사람의 새 기록이 생기기 전까지만 유효하다.
 * 새 발송·결과 기록·프로젝트 등록이 생기면 기록이 더 최신이므로 자동 단계로 돌아간다(저장값은 남지만 쓰지 않는다).
 */
export function pipelineStage(input: PipelineInput) {
  const auto = derivePipelineStage(input);
  const { lastActivityAt, engagement } = input;
  const override = engagement && (!input.override || engagement.setAt > input.override.setAt) ? engagement : input.override;
  const overridden = Boolean(override && (!lastActivityAt || lastActivityAt <= override.setAt));
  return { stage: overridden ? override!.stage : auto, auto, overridden };
}

/**
 * 재수주 후보: 가장 최근 프로젝트가 2–4분기 전이고, 진행 중 프로젝트가 없고, 이번 분기에 연락하지 않았다.
 */
export function isRecontactCandidate({ lastSend, projects }: PipelineInput, now: Date) {
  if (projects.some(activeProject)) return false;
  const dated = projects.map(projectIndex).filter((i): i is number => i !== null);
  if (!dated.length) return false;
  const current = quarterIndex(now);
  const gap = current - Math.max(...dated);
  return gap >= 2 && gap <= 4 && (!lastSend || quarterIndex(lastSend.at) !== current);
}

export const contactedThisQuarter = ({ lastSend }: PipelineInput, now: Date) =>
  Boolean(lastSend && quarterIndex(lastSend.at) === quarterIndex(now));
