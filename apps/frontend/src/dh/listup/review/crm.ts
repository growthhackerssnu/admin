import type { Actor } from "./contracts";
import type { HumanReviewTransport } from "./humanReviewApi";
import type { PipelineStage } from "./historyContracts";

// 기업 관리의 컨택(engagement)·활동 기록·기업 정보. 서버는 src/dh/lib/crm/*, app/api/v1/engagements/*.
export type EngagementSource = "outbound_bot" | "inbound" | "referral" | "repeat" | "other";
export type ManualSource = Exclude<EngagementSource, "outbound_bot">;
export type EngagementStage = Exclude<PipelineStage, "candidate">;
export type ActivityType = "note" | "meeting" | "call" | "email" | "stage_change";
export type ManualActivityType = Exclude<ActivityType, "stage_change">;

export const sourceLabels: Record<EngagementSource, string> = {
  outbound_bot: "대협봇 아웃바운드",
  inbound: "인바운드",
  referral: "소개",
  repeat: "재수주",
  other: "기타",
};
export const manualSources: ManualSource[] = ["inbound", "referral", "repeat", "other"];
export const engagementStages: EngagementStage[] = ["contacted", "discussing", "won", "completed", "closed"];
export const activityLabels: Record<ActivityType, string> = {
  note: "메모",
  meeting: "미팅",
  call: "통화",
  email: "메일",
  stage_change: "단계 변경",
};
export const manualActivityTypes: ManualActivityType[] = ["note", "meeting", "call", "email"];
/** 노션 수주 현황의 우선순위. 서버는 앞 글자만 저장한다(src/dh/lib/crm/notionPipelineMap.ts). */
export const priorityLabels = {
  "1": "1 이변 없으면 진행",
  "2": "2 긍정-보류",
  "3": "3 중립-보류",
  "-": "- 회신 없음",
  "4": "4 부정-보류",
  "5": "5 사실상 거절",
} as const;
export type Priority = keyof typeof priorityLabels;
export const priorities = Object.keys(priorityLabels) as Priority[];

export interface CrmContact {
  id: string;
  name: string;
  title: string | null;
  department: string | null;
  email: string | null;
  phone: string | null;
}
export interface Engagement {
  id: string;
  company: { id: string; name: string };
  source: EngagementSource;
  outreachId: string | null;
  stage: EngagementStage | "candidate";
  owner: Actor;
  /** 담당자 모두(대표가 먼저). 예전 서버 응답엔 없을 수 있다. */
  owners?: Actor[];
  counterpart: { id: string; name: string; title: string | null } | null;
  targetQuarter: string | null;
  targetQuarterId: string | null;
  startedAt: string;
  nextAction: string | null;
  /** YYYY-MM-DD */
  nextActionDueDate: string | null;
  priority: Priority | null;
  projectKinds: string[];
  /** 노션 주제 및 특이사항 */
  notes: string | null;
  /** 노션 최근 상태. 앱에서 메모를 남기면 그 메모가 된다. */
  latestStatus: string | null;
  notionUrl: string | null;
  /** 사전조사봇 결과(sales/PreResearchCard.tsx의 PreResearch). */
  preResearch?: import("../../sales/PreResearchCard").PreResearch | null;
  preResearchAt?: string | null;
  /** 마지막 노션 쓰기 실패 사유. 성공하면 null. */
  notionSyncError: string | null;
  /** 사전조사 담당자(노션 "사전조사 담당자"). */
  researcher?: Actor | null;
  lostReason?: string | null;
  recontactOn?: string | null;
  contractSignedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}
export type NotionPipelineStatus =
  | { connected: true; databaseId: string; title: string }
  | { connected: false; databaseId: string; message: string };
export interface NotionImportResult {
  rows: number;
  companiesCreated: number;
  engagementsCreated: number;
  engagementsLinked: number;
  engagementsUpdated: number;
  meetings: number;
  skipped: { title: string; reason: string }[];
  errors: { title: string; message: string }[];
}
export interface Activity {
  id: string;
  engagementId: string;
  type: ActivityType;
  body: string | null;
  occurredAt: string;
  location: string | null;
  ourAttendees: Actor[];
  theirAttendees: Actor[];
  fromStage: PipelineStage | null;
  toStage: PipelineStage | null;
  author: Actor;
  /** 자동으로 남긴 메일 기록의 원본 Gmail 대화. */
  mailUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface CompanyCrm {
  company: { id: string; name: string; aliases: string[]; emailDomains: string[]; description: string | null; websiteUrl: string | null; domain?: string | null };
  contacts: CrmContact[];
  engagements: Engagement[];
  activities: Activity[];
  /** 관리자·대외협력 팀장(기업 합치기, 남의 기록 고치기). */
  canManage?: boolean;
  viewerId?: string;
  /** 회원 id → 프로필 사진. */
  photos?: Record<string, string>;
}
export interface Agenda {
  upcomingMeetings: {
    id: string;
    engagementId: string;
    company: { id: string; name: string };
    occurredAt: string;
    location: string | null;
    body: string | null;
    ourAttendees: Actor[];
  }[];
  overdueActions: Engagement[];
}
export type MergeCounts = Record<string, number>;
export interface MergePreview {
  target: { id: string; name: string };
  source: { id: string; name: string };
  aliases: string[];
  counts: MergeCounts;
  blockers: string[];
}
export interface Quarter {
  id: string;
  year: number;
  quarter: number;
}
export interface NewEngagement {
  company: { id: string } | { name: string; description?: string };
  source: ManualSource;
  ownerId: string;
  counterpart?: { contactId: string } | { name: string; title?: string | null; email?: string | null; phone?: string | null } | null;
  startedAt: string;
  stage: EngagementStage;
  targetQuarterId?: string | null;
  nextAction?: string | null;
  nextActionDueDate?: string | null;
  memo?: string | null;
}
export type EngagementPatch = Partial<{
  stage: EngagementStage;
  source: ManualSource;
  ownerId: string;
  /** 담당자 여러 명(첫 사람이 대표). */
  ownerIds: string[];
  counterpartContactId: string | null;
  targetQuarterId: string | null;
  startedAt: string;
  nextAction: string | null;
  nextActionDueDate: string | null;
  priority: Priority | null;
  /** 새 상대 담당자를 이 기업 관계자로 만들고 상대 담당자로 정한다. */
  newCounterpart: { name: string; title?: string | null; email?: string | null; phone?: string | null };
}>;
export interface ActivityInput {
  type: ManualActivityType;
  body: string | null;
  occurredAt: string;
  location: string | null;
  ourAttendeeIds: string[];
  theirAttendeeIds: string[];
}

export interface CrmApi {
  loadCompany(companyId: string): Promise<CompanyCrm>;
  loadAgenda(): Promise<Agenda>;
  loadQuarters(): Promise<Quarter[]>;
  updateCompany(
    companyId: string,
    patch: { name?: string; aliases?: string[]; emailDomains?: string[]; description?: string | null },
  ): Promise<{ sameName: { id: string; name: string }[] }>;
  previewMerge(targetId: string, sourceId: string): Promise<MergePreview>;
  merge(targetId: string, sourceId: string): Promise<void>;
  createEngagement(input: NewEngagement): Promise<Engagement>;
  updateEngagement(id: string, patch: EngagementPatch): Promise<Engagement>;
  addActivity(engagementId: string, input: ActivityInput): Promise<Activity>;
  updateActivity(id: string, input: ActivityInput): Promise<Activity>;
  deleteEngagement(id: string): Promise<void>;
  deleteActivity(id: string): Promise<void>;
  retryNotionSync(engagementId: string): Promise<Engagement>;
  notionStatus(fresh?: boolean): Promise<NotionPipelineStatus>;
  importFromNotion(): Promise<NotionImportResult>;
}

const enc = encodeURIComponent;
export class LiveCrmApi implements CrmApi {
  constructor(private api: HumanReviewTransport) {}
  private async get<T>(path: string) {
    return (await this.api.request<T>(path)).data;
  }
  private async send<T>(path: string, method: string, body?: unknown) {
    return (await this.api.request<T>(path, method, body, crypto.randomUUID())).data;
  }
  loadCompany(companyId: string) {
    return this.get<CompanyCrm>(`/companies/${enc(companyId)}/engagements`);
  }
  loadAgenda() {
    return this.get<Agenda>("/engagements/agenda");
  }
  loadQuarters() {
    return this.get<Quarter[]>("/target-quarters?limit=100");
  }
  updateCompany(companyId: string, patch: { name?: string; aliases?: string[]; emailDomains?: string[]; description?: string | null }) {
    return this.send<{ sameName: { id: string; name: string }[] }>(`/companies/${enc(companyId)}`, "PATCH", patch);
  }
  previewMerge(targetId: string, sourceId: string) {
    return this.get<MergePreview>(`/companies/${enc(targetId)}/merge?${new URLSearchParams({ sourceCompanyId: sourceId })}`);
  }
  async merge(targetId: string, sourceId: string) {
    await this.send(`/companies/${enc(targetId)}/merge`, "POST", { sourceCompanyId: sourceId });
  }
  createEngagement(input: NewEngagement) {
    return this.send<Engagement>("/engagements", "POST", input);
  }
  updateEngagement(id: string, patch: EngagementPatch) {
    return this.send<Engagement>(`/engagements/${enc(id)}`, "PATCH", patch);
  }
  addActivity(engagementId: string, input: ActivityInput) {
    return this.send<Activity>(`/engagements/${enc(engagementId)}/activities`, "POST", input);
  }
  updateActivity(id: string, input: ActivityInput) {
    return this.send<Activity>(`/engagement-activities/${enc(id)}`, "PATCH", input);
  }
  async deleteEngagement(id: string) {
    await this.send(`/engagements/${enc(id)}`, "DELETE");
  }
  async deleteActivity(id: string) {
    await this.send(`/engagement-activities/${enc(id)}`, "DELETE");
  }
  retryNotionSync(engagementId: string) {
    return this.send<Engagement>(`/engagements/${enc(engagementId)}/notion-sync`, "POST");
  }
  notionStatus(fresh = false) {
    return this.get<NotionPipelineStatus>(`/notion-pipeline${fresh ? "?fresh=1" : ""}`);
  }
  importFromNotion() {
    return this.send<NotionImportResult>("/notion-pipeline", "POST");
  }
}

/** 합치기 미리보기에서 옮겨질 기록 이름. */
export const mergeCountLabels: Record<string, string> = {
  outreaches: "대협봇 작업",
  engagements: "컨택",
  activities: "활동 기록",
  pastProjects: "프로젝트",
  contacts: "상대 담당자",
  contactEndpoints: "연락 수단",
  duplicateEndpoints: "겹치는 연락 수단(하나로 합침)",
  prelaunchContacts: "배포 전 연락 기록",
  candidates: "신규 발굴 후보",
  researches: "기업 조사",
  evidence: "수집 근거",
  collectedCompanies: "수집 원문",
  nameKeys: "이름 연결 키",
};

const pad = (n: number) => String(n).padStart(2, "0");
/** 브라우저 시간 기준 YYYY-MM-DD. */
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** <input type="datetime-local"> 값. */
export const localDateTime = (d = new Date()) => `${localDate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const dateTimeLabel = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" });
export const dayLabel = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString("ko-KR", { month: "numeric", day: "numeric", weekday: "short" });
};
/** 다음 할 일 기한이 지났는지(오늘은 아직 아니다). */
export const overdue = (ymd: string | null, today = localDate()) => Boolean(ymd && ymd < today);
/** "기업명, 별칭1, 별칭2" 입력 → 별칭 목록. 쉼표·줄바꿈으로 나눈다. */
export const parseAliases = (value: string) =>
  [...new Set(value.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))];
/** "infocz.co.kr, https://www.infocz.ai/" → ["infocz.co.kr", "infocz.ai"]. 주소(a@b.com)를 넣어도 도메인만 남긴다. */
export const parseDomains = (value: string) => [
  ...new Set(
    value
      .split(/[,\s]+/)
      .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^.*@/, "").replace(/^www\./, "").replace(/\/.*$/, ""))
      .filter((d) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)),
  ),
];
