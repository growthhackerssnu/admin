import type { CompanyProfileData } from "../../sales/salesApi";
import type { CreateProjectPayload } from "../../../projects/lib/projectForm";
import type { CrmApi } from "./crm";
import { validRecipient, type Actor, type Recipient } from "./contracts";
import type { MessageTemplateHint } from "./messageTemplates";
import type { ReplyRecord, ReplyRecordInput, ReplyStatus } from "./replyStatus";

export type Outcome = ReplyStatus;
export type ProjectStatus = "won" | "in_progress" | "completed" | "cancelled";
export type HistoryKind = "contact-history" | "collaboration-history";
export interface HistoryRound {
  id: string;
  quarter: string;
  startedAt: string;
}
export interface HistorySend {
  id: string;
  outreachId?: string;
  at: string;
  quarter: string;
  owner: Actor;
  recipient: Recipient;
  subject: string;
  body: string;
  outcome: Outcome | null;
  response: string | null;
  /** 사람이 마지막으로 남긴 발송 뒤 상태 기록. */
  latestOutcome?: ReplyRecord | null;
}
export interface HistoryDraft {
  revision: number;
  subject: string;
  body: string;
  contextMatches: boolean;
  topic?: string;
  messageTemplateId?: string | null;
  messageTemplateVersion?: number | null;
}
export interface HistoryWork {
  id: string;
  roundId: string;
  owner: Actor;
  version: number;
  purpose: string;
  recipient: Recipient | null;
  draft: HistoryDraft | null;
  sent: HistorySend | null;
  quarter?: string;
  canEdit?: boolean;
  canGenerate?: boolean;
  blockReasons?: string[];
  contextFingerprint?: string;
  sendStatus?: "before_send" | "sent";
  messageTemplate?: MessageTemplateHint;
}
export interface HistoryProject {
  id: string;
  /** Projects 앱 백서(/projects/:notionPageId)와 같은 Notion 행. 직접 등록한 프로젝트는 없다. */
  notionPageId?: string | null;
  title: string;
  year: number | null;
  quarter: number | null;
  status: ProjectStatus | null;
  summary: string;
  ownerName: string;
  /** 담당자 그핵드인 프로필 사진. */
  ownerPhoto?: string | null;
  contactName: string;
  resultUrl: string;
  version: number;
  sourceOutreachId?: string;
  expectedSourceOutreachVersion?: number;
  ownerId?: string | null;
  contactId?: string | null;
}
export interface HistoryRecipient extends Recipient {
  contactId?: string;
  endpointId?: string;
}
export interface HistoryWorkSummary {
  id: string;
  owner: Actor;
  sendStatus: "before_send" | "sent";
  canEdit: boolean;
  canGenerate: boolean;
  outcomeStatus: Outcome | null;
  blockReasons: string[];
}
export interface HistoryListSummary {
  kind: HistoryKind;
  previousContact?: Pick<
    HistorySend,
    "at" | "quarter" | "owner" | "outcome"
  > & { outreachId: string };
  latestProject?: HistoryProject;
  projectCount?: number;
  wonWithoutProjectCount?: number;
  /** 기업 관리 전체 목록에서 수주 기록이 있는 기업. 프로젝트 건수만으로는 수주 기업을 알 수 없다. */
  hasWon?: boolean;
  /** 가장 최근 컨택(수주 관리 시즌 보드의 카드). 목록에서 단계·우선순위를 보고 바꾼다. */
  engagement?: { id: string; stage: string | null; priority: string | null; owner: Actor | null } | null;
  currentWork: HistoryWorkSummary | null;
}
export interface HistoryCompany {
  id: string;
  name: string;
  /** 로고용 웹 주소(서버 logoDomain). */
  domain?: string | null;
  description: string;
  research: string | null;
  /** 기업 상세 맨 위 "이 기업은"(대협봇 기업 정보·사전조사). 상세를 불러와야 채워진다. */
  profile?: CompanyProfileData | null;
  contacts: HistoryRecipient[];
  sends: HistorySend[];
  projects: HistoryProject[];
  wonQuarter: string | null;
  work: HistoryWork | null;
  list?: HistoryListSummary;
  wonSources?: {
    outreachId: string;
    version: number;
    quarter: string | null;
  }[];
}
export interface HistoryData {
  actor: Actor;
  canManage: boolean;
  round: HistoryRound | null;
  companies: HistoryCompany[];
  page?: { nextCursor: string | null; hasMore: boolean };
  members?: Actor[];
  /** 과거 담당자 이름을 찾는 전체 회원 목록(졸업·비활동 포함). */
  owners?: Actor[];
  /** 담당자 필터에 보여 줄 사람: 지금 대외협력 팀장·팀원. 없으면 owners를 쓴다. */
  ownerFilter?: Actor[];
  quarters?: string[];
  /** 목록 도구 줄: 재수주 후보 숫자와 산업 필터 선택지. */
  meta?: { recontactCount: number; industries: string[] };
}
export interface HistoryFilters {
  query: string;
  outcome: string;
  quarter: string;
  owner: string;
  work: string;
  sort: string;
  page: number;
  /** contact-history 목록 범위. all(기본): 이력 있는 모든 기업, none: 수주·프로젝트 이력 없는 기업만, recontact: 재수주 후보. */
  projects?: "all" | "none" | "recontact";
  /** 우선순위 1–2만(가장 최근 컨택). 두 보기 공통 필터. */
  priority?: "top";
  /** 프로젝트 산업 분류. */
  industry?: string;
}
export interface HistoryQuery {
  kind: HistoryKind;
  filters: HistoryFilters;
  cursor?: string | null;
}
export class SavedHistoryRefreshError extends Error {
  constructor(readonly companyId: string) {
    super(
      "저장은 완료됐지만 최신 자료를 불러오지 못했어요. 다시 조회해주세요.",
    );
  }
}
export type HistoryCommand =
  | { type: "start" }
  | { type: "purpose"; purpose: string }
  | { type: "recipient"; recipient: Recipient }
  | { type: "generate"; templateId?: string }
  | { type: "draft"; subject: string; body: string }
  | { type: "send" }
  /** 발송 뒤 상태 기록. 이번 회차 작업과 이전 회차 연락 모두에 쓴다. */
  | ({ type: "outcome"; outreachId: string } & ReplyRecordInput)
  | {
      type: "project";
      project: HistoryProject;
      newCompany?: { name: string; description: string };
      /** 새 프로젝트: 프로젝트 탭과 같은 만들기 본문(POST /projects에 그대로 보낸다). */
      create?: CreateProjectPayload;
    };
/** 기업 관리 보드의 퍼널 단계. 서버 src/dh/lib/humanReview/pipeline.ts와 같은 값이다. */
export type PipelineStage =
  | "candidate"
  | "contacted"
  | "discussing"
  | "won"
  | "completed"
  | "closed";
export const pipelineStages: { value: PipelineStage; label: string }[] = [
  { value: "candidate", label: "발굴" },
  { value: "contacted", label: "연락함" },
  { value: "discussing", label: "논의 중" },
  { value: "won", label: "수주·진행" },
  { value: "completed", label: "프로젝트 완료" },
  { value: "closed", label: "보류·거절" },
];
export const pipelineStageLabel = (stage: PipelineStage) =>
  pipelineStages.find((s) => s.value === stage)!.label;
export interface PipelineCard {
  id: string;
  name: string;
  description: string;
  stage: PipelineStage;
  /** 기록으로 계산한 단계. stage와 다르면 사람이 옮긴 단계다. */
  autoStage: PipelineStage;
  override: { setAt: string; setBy: Actor | null } | null;
  owner: Actor | null;
  lastTouchAt: string | null;
  projectCount: number;
  industry: string | null;
  recontact: boolean;
}
export type PipelineFocus = "projects" | "active" | "recontact";
export interface PipelineQuery {
  query: string;
  owner: string;
  industry: string;
  focus: PipelineFocus | null;
  /** 기업 하나만(기업 상세 서랍의 기업 단계). */
  companyId?: string;
  /** 한 열만 더 불러올 때. */
  stage?: PipelineStage;
  offset?: number;
}
export interface PipelineColumn {
  stage: PipelineStage;
  count: number;
  hasMore: boolean;
  cards: PipelineCard[];
}
export interface PipelineBoard {
  stages: PipelineColumn[];
  summary: Record<PipelineFocus, number>;
  industries: string[];
}
/** Live data is server-paginated; preview/mock adapters retain their browser-local behavior. */
export interface HistoryRepository {
  mode: "live" | "preview" | "mock" | "unavailable";
  load(query?: HistoryQuery): Promise<HistoryData>;
  loadCompany?(
    companyId: string,
    opts?: { maxAge?: number },
  ): Promise<HistoryCompany>;
  prefetchCompanies?(companyIds: string[], maxAge: number): Promise<void>;
  getCompany?(companyId: string): HistoryCompany | undefined;
  searchCompanies?(query: string): Promise<HistoryCompany[]>;
  execute(
    companyId: string,
    version: number | null,
    command: HistoryCommand,
  ): Promise<HistoryData>;
  loadPipeline?(query: PipelineQuery): Promise<PipelineBoard>;
  /** null이면 사람이 정한 단계를 지우고 자동 단계로 돌아간다. */
  movePipelineStage?(companyId: string, stage: PipelineStage | null): Promise<void>;
  /** 컨택·활동 기록·기업 정보(수정·합치기). 실데이터에서만 있다. */
  crm?: CrmApi;
}
export const outcomeLabels: Record<Outcome, string> = {
  pending: "회신 대기",
  in_discussion: "논의 중",
  won: "수주",
  rejected: "기업 거절",
  unresolved: "무응답",
};
export const projectLabels: Record<ProjectStatus, string> = {
  won: "수주 완료",
  in_progress: "진행 중",
  cancelled: "무산",
  completed: "완료",
};
export function collaborationCompany(company: HistoryCompany) {
  return (
    company.projects.length > 0 ||
    company.wonQuarter !== null ||
    Boolean(company.wonSources?.length) ||
    Boolean(company.list?.projectCount || company.list?.hasWon) ||
    company.sends.some((send) => send.outcome === "won")
  );
}
export function generationReasons(
  company: HistoryCompany,
  round: HistoryRound | null,
  actor: Actor,
): string[] {
  if (!company.work) return ["메시지 작성을 먼저 시작해주세요."];
  if (company.work.owner.id !== actor.id)
    return [`${company.work.owner.name} 담당 작업이에요.`];
  if (company.work.sent) return ["이번 회차 발송을 마쳤어요."];
  if (!round || company.work.roundId !== round.id)
    return ["현재 회차 작업이 아니에요."];
  if (company.work.blockReasons)
    return company.work.blockReasons.map(
      (reason) =>
        historyBlockLabels[reason] ?? "현재 작업 상태를 다시 확인해주세요.",
    );
  const reasons: string[] = [];
  if (!company.work.recipient || !validRecipient(company.work.recipient))
    reasons.push("유효한 수신자를 저장해주세요.");
  if (
    !company.research &&
    !company.sends.length &&
    !company.projects.some((p) => p.summary || p.title)
  )
    reasons.push("메시지에 사용할 저장 근거가 없어요.");
  return reasons;
}
export const historyBlockLabels: Record<string, string> = {
  not_owner: "본인 담당 작업만 수정할 수 있어요.",
  already_sent: "이번 회차 발송을 마쳤어요.",
  round_closed: "종료된 수주 분기의 작업이에요.",
  recipient_missing: "유효한 수신자를 저장해주세요.",
  evidence_missing: "메시지에 사용할 저장 근거가 없어요.",
};
/** 발송 기록 하나를 가리키는 값. 실데이터는 작업 id, 샘플 데이터는 발송 기록 id를 쓴다. */
export const sendOutreachId = (send: HistorySend) => send.outreachId ?? send.id;
/** 발송 뒤 상태를 기록할 수 있는 사람: 그 연락의 담당자 또는 팀장·관리자. */
export function canRecordReply(
  send: HistorySend,
  company: HistoryCompany,
  actor: Actor,
  canManage: boolean,
) {
  if (canManage) return true;
  const owner =
    company.work?.sent?.id === send.id ? company.work.owner : send.owner;
  return owner.id === actor.id;
}
