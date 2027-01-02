import { HumanReviewApi, type HumanReviewTransport } from "../listup/review/humanReviewApi";
import { LiveCrmApi, type EngagementSource, type EngagementStage } from "../listup/review/crm";
import type { Actor } from "../listup/review/contracts";

// 수주 관리(오늘 할 일·시즌 파이프라인·컨택 상세). 서버는 app/api/v1/engagements/sales, src/dh/lib/crm/sales.ts.
export type SalesColumn = "contacted" | "replied" | "meeting" | "after" | "won" | "lost";
export type QueueSection = "today" | "prep" | "after" | "stale";
export type LostReason = "cost" | "no_data" | "their_side" | "no_reply" | "other";
export type PrimaryKind = "mail" | "sms" | "call" | "assign" | "thanks" | "plan";

export interface SalesSettings {
  followUpDays: number;
  regularTarget: number;
  vacationTarget: number;
  kickoffs: Record<string, string>;
}
export interface Deal {
  id: string;
  company: { id: string; name: string; domain?: string | null };
  source: EngagementSource;
  stage: EngagementStage | "candidate";
  column: SalesColumn;
  priority: string | null;
  owner: Actor;
  owners?: Actor[];
  researcher: Actor | null;
  counterpart: { name: string; phone: string | null } | null;
  nextAction: string | null;
  nextActionDueDate: string | null;
  nextMeetingAt: string | null;
  lastMeetingAt: string | null;
  lastTouchAt: string;
  daysInStage: number;
  daysSinceTouch: number;
  latestStatus: string | null;
  lostReason: LostReason | null;
  recontactOn: string | null;
  contractSignedAt: string | null;
  projectCreated: boolean;
  repeat: boolean;
  section: QueueSection | null;
  primary: { kind: PrimaryKind; label: string } | null;
  suggestion: { action: string; dueDate: string };
}
export interface SalesBoard {
  today: string;
  me: { id: string };
  season: string;
  currentSeason: string;
  seasons: string[];
  quarterIds: Record<string, string>;
  settings: SalesSettings;
  goal: { target: number; won: number; likely: number; kickoff: string; weeksLeft: number; ended: boolean };
  funnel: { column: SalesColumn; label: string; count: number; hint: string; warn: boolean }[];
  sections: { key: QueueSection; ids: string[] }[];
  deals: Deal[];
  meetings: { id: string; engagementId: string; company: { id: string; name: string; domain?: string | null }; occurredAt: string; attendees: string[]; owner: string | null; researcher: string | null; personId?: string; researcherId?: string | null }[];
  /** 회원 id → 프로필 사진. */
  photos?: Record<string, string>;
  /** 재컨택할 곳: 프로젝트·미팅·답장이 있었던 지난 기업 중 이번 시즌 컨택이 없는 곳(지난 담당자와 함께). */
  rehire: {
    company: { id: string; name: string; domain?: string | null };
    last: string | null;
    reason: "project" | "meeting" | "reply";
    counterpart: { contactId: string; name: string; email: string | null } | null;
  }[];
  lost: { reason: string; count: number }[];
  moveDefaults: Record<SalesColumn, { action: string; dueDate: string }>;
}
/** 기업 상세 맨 위 "이 기업은"(서버 src/dh/lib/crm/companyProfile.ts). */
export interface CompanyProfileData {
  summary: string | null;
  website: string | null;
  domain: string | null;
  industries: string[];
  researchedAt: string | null;
  missing: string[];
  claims: { category: string; content: string; basis: "reported_fact" | "inference"; sources: { url: string; title: string }[] }[];
  sources: { url: string; title: string; publishedAt: string | null; cited: boolean }[];
}
export interface MoveInput {
  column: SalesColumn;
  nextAction?: string | null;
  nextActionDueDate?: string | null;
  meetingAt?: string | null;
  lostReason?: LostReason | null;
  recontactOn?: string | null;
}

/** 목표 바꾸기·프로젝트 만들기를 쓸 수 있는지. 백엔드 requireExternalLead·canCreateProject와 같은 규칙(관리자, 활동 중인 대외협력 팀장). */
export const isExternalLead = (role: string, opsRoles: readonly string[]) =>
  role === "admin" || (role === "acting" && opsRoles.includes("external_lead"));

export const columnLabels: Record<SalesColumn, string> = {
  contacted: "연락함 · 회신 대기",
  replied: "회신 받음",
  meeting: "미팅 예정",
  after: "미팅 후 회신 대기",
  won: "확정 · 계약",
  lost: "무산",
};
/** 칸마다 이 단계에서 할 일(대외협력팀 수주 절차). */
export const columnGuides = (followUpDays: number): Record<SalesColumn, string> => ({
  contacted: `${followUpDays}일 안에 답 없으면 팔로업 · 메일 2회 → 문자 → 전화 → 담당자 변경`,
  replied: "회신 고맙다는 메일 + 미팅 일정 잡기",
  meeting: "사전조사 담당자 배정 · 참석자 2~4명 정하기",
  after: "48시간 안에 감사 메일 + 주제·인원·일정 정리",
  won: "모두싸인 계약 · NDA → 프로젝트 만들기 → PM 인계",
  lost: "접어 둠 · 사유와 재연락 시점이 남아 있어요",
});
export const stageGuides: Record<SalesColumn, string[]> = {
  contacted: ["회신이 없으면 팔로업 간격마다 메일 2회 → 문자 → 전화 → 담당자 변경 순서로", "회신이 오면 미팅 일정을 잡고 \"미팅 예정\"으로"],
  replied: ["회신에 고맙다고 답하고 미팅 일정을 잡아요", "일정이 정해지면 \"미팅 예정\"으로"],
  meeting: ["사전조사 담당자 배정 → 사전조사 템플릿 채우기", "참석자 2~4명 정하기 · 미팅 뒤 바로 \"미팅 후 회신 대기\"로"],
  after: ["48시간 안에 감사 메일 + 논의한 주제·인원(5~6인)·일정 정리", "제안서는 보내지 않아요", "회신 오면 확정 또는 무산 처리"],
  won: ["모두싸인으로 계약서·NDA 서명", "프로젝트 만들기 → PM에게 인계"],
  lost: ["사유와 재연락 시점을 남겨 다음 기수의 \"재연락할 곳\"으로 넘겨요"],
};
export const lostReasonLabels: Record<LostReason, string> = {
  cost: "비용",
  no_data: "데이터 미적재",
  their_side: "사측 사정·일정",
  no_reply: "답 없음",
  other: "기타",
};
export const sectionMeta: Record<QueueSection, { title: string; tone: "danger" | "info" | "accent" | "neutral" }> = {
  today: { title: "기한 지남 · 오늘", tone: "danger" },
  prep: { title: "미팅 준비", tone: "info" },
  after: { title: "미팅 후속", tone: "accent" },
  stale: { title: "멈춘 곳", tone: "neutral" },
};
export const sectionRule = (key: QueueSection, followUpDays: number) =>
  ({
    today: "다음 할 일 날짜가 오늘이거나 지남",
    prep: "48시간 안 미팅",
    after: "미팅 끝나고 7일 안, 후속 기록 없음",
    stale: `회신 대기 ${followUpDays * 2}일 넘음 + 다음 할 일 없음`,
  })[key];
export const shortSource: Record<EngagementSource, string> = {
  outbound_bot: "아웃바운드",
  inbound: "인바운드",
  referral: "소개",
  repeat: "재수주",
  other: "기타",
};

// --- 날짜 표시 ---
const DAY = 86_400_000;
const ymdDiff = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
export const addDays = (ymd: string, days: number) => new Date(Date.parse(ymd) + days * DAY).toISOString().slice(0, 10);
/** "12/1 (화)" */
export const shortDay = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  const w = "일월화수목금토"[new Date(y!, m! - 1, d!).getDay()];
  return `${m}/${d} (${w})`;
};
/** "12/1 (화) 16:00" — 브라우저 시간. */
export const meetingLabel = (iso: string) => {
  const d = new Date(iso);
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `${shortDay(ymd)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};
/** 기한 문구: "오늘" · "어제까지" · "3일 지남" · "12/4 (금)까지". */
export function dueLabel(due: string, today: string) {
  const diff = ymdDiff(today, due);
  if (diff === 0) return "오늘";
  if (diff === -1) return "어제까지";
  if (diff < 0) return `${-diff}일 지남`;
  return `${shortDay(due)}까지`;
}
/** 오늘 할 일 줄의 날짜 문구와 색. */
export function whenOf(deal: Deal, today: string): { text: string; tone: "danger" | "warning" | "info" | "muted" } {
  const touch = `마지막 연락 ${deal.daysSinceTouch}일 전`;
  switch (deal.section) {
    case "today":
      return {
        text: `${dueLabel(deal.nextActionDueDate!, today)} · ${touch}`,
        tone: deal.nextActionDueDate! < today ? "danger" : "warning",
      };
    case "prep":
      return { text: `${meetingLabel(deal.nextMeetingAt!)} 미팅`, tone: "info" };
    case "after": {
      const days = Math.floor((Date.parse(today) - Date.parse(deal.lastMeetingAt!.slice(0, 10))) / DAY);
      return { text: days ? `미팅 ${days}일 지남` : "오늘 미팅", tone: days >= 2 ? "warning" : "info" };
    }
    default:
      return { text: touch, tone: "muted" };
  }
}
/** 오늘 할 일 줄의 설명 문구. */
export function actionOf(deal: Deal) {
  if (deal.section === "prep" && !deal.researcher) return deal.nextAction ? `사전조사 담당자 미배정 · ${deal.nextAction}` : "사전조사 담당자 미배정";
  if (deal.section === "prep") return deal.nextAction ?? deal.suggestion.action;
  if (deal.section === "after") return deal.nextAction ?? "감사 메일 + 주제·인원(5~6인)·일정 정리해서 보내기";
  if (deal.section === "stale" || !deal.nextAction) return "다음 할 일이 없어요 — 날짜를 정하거나 무산 처리";
  return deal.nextAction;
}
/** 카드 칩: 미팅 예정이면 미팅 일시. */
export function cardChip(deal: Deal, _today: string): { text: string; tone: "danger" | "warning" | "info" | "neutral" } | null {
  if (deal.column === "meeting" && deal.nextMeetingAt) return { text: meetingLabel(deal.nextMeetingAt).replace(/ \(.\)/, ""), tone: "info" };
  return null;
}
/** 서버 salesColumn과 같은 규칙(노션 성사 여부와 맞춘 칸). */
export function columnOf(stage: string, hasFutureMeeting: boolean, hasPastMeeting = true): SalesColumn {
  if (stage === "won" || stage === "completed") return "won";
  if (stage === "closed") return "lost";
  if (hasFutureMeeting) return "meeting";
  if (stage === "discussing") return hasPastMeeting ? "after" : "replied";
  return "contacted";
}
/** "2027-Q1" → "27-1Q" */
export const seasonOfQuarter = (q: string | null) => {
  const m = q && /^20(\d{2})-Q([1-4])$/.exec(q);
  return m ? `${m[1]}-${m[2]}Q` : undefined;
};
export const averageDays = (deals: Deal[]) =>
  deals.length ? Math.round(deals.reduce((n, d) => n + d.daysInStage, 0) / deals.length) : null;

// --- 문구(템플릿 메일·문자). 대협봇 메시지 양식은 첫 연락용이라 후속 문구는 여기 둔다. ---
export function templates(company: string, counterpart: string | null) {
  const to = counterpart && counterpart !== "담당자" ? `${counterpart}님` : "담당자님";
  return {
    followUp: {
      label: "팔로업 메일",
      text: `안녕하세요 ${to}, 서울대학교 그로스해커스입니다.\n지난번 보내 드린 산학 협력 제안 메일을 확인하셨는지 여쭤보고자 다시 연락드립니다.\n${company}에서 겪고 계신 데이터 문제를 학회원들과 함께 풀어 볼 수 있으면 좋겠습니다. 편하신 시간에 짧게 통화나 미팅이 가능할지 회신 부탁드립니다.\n감사합니다.`,
    },
    sms: {
      label: "문자",
      text: `안녕하세요 ${to}, 서울대 그로스해커스입니다. ${company} 산학 협력 제안 메일을 보내 드렸는데 확인 부탁드려도 될까요? 짧은 통화도 괜찮습니다. 감사합니다.`,
    },
    thanks: {
      label: "미팅 후 감사 메일",
      text: `안녕하세요 ${to}, 서울대학교 그로스해커스입니다.\n오늘 귀한 시간 내 주셔서 감사합니다. 미팅에서 나눈 내용을 정리해 드립니다.\n\n· 주제: \n· 인원: 학회원 5~6인\n· 일정: \n\n추가로 확인이 필요한 부분이 있으면 편하게 말씀해 주세요. 감사합니다.`,
    },
  };
}

// --- 호출 ---
export class SalesApi {
  readonly crm: LiveCrmApi;
  constructor(private api: HumanReviewTransport = new HumanReviewApi()) {
    this.crm = new LiveCrmApi(api);
  }
  private async send<T>(path: string, method: string, body?: unknown) {
    return (await this.api.request<T>(path, method, body, crypto.randomUUID())).data;
  }
  async load(season?: string) {
    return (await this.api.request<SalesBoard>(`/engagements/sales${season ? `?season=${encodeURIComponent(season)}` : ""}`)).data;
  }
  complete(id: string, body: { nextAction: string | null; nextActionDueDate: string | null; note?: string | null }) {
    return this.send(`/engagements/${encodeURIComponent(id)}/complete`, "POST", body);
  }
  move(id: string, body: MoveInput) {
    return this.send(`/engagements/${encodeURIComponent(id)}/move`, "POST", body);
  }
  /** 재연락 알림: 그날 아침 대외협력팀장에게 슬랙 DM이 간다. */
  recontact(id: string, date: string) {
    return this.send(`/engagements/${encodeURIComponent(id)}/recontact`, "POST", { date });
  }
  /** 사전조사봇을 지금 돌린다(20~40초). */
  preResearch(id: string) {
    return this.send(`/engagements/${encodeURIComponent(id)}/pre-research`, "POST");
  }
  patch(id: string, body: Record<string, unknown>) {
    return this.send(`/engagements/${encodeURIComponent(id)}`, "PATCH", body);
  }
  async settings() {
    return (await this.api.request<SalesSettings>("/sales-settings")).data;
  }
  saveSettings(settings: SalesSettings) {
    return this.send<SalesSettings>("/sales-settings", "PUT", settings);
  }
  private people?: Promise<{ me: Actor; members: Actor[] }>;
  /** 로그인한 사람과 지금 대외협력 팀원(팀장 포함, 담당자·사전조사 담당자 고르기). 서버도 저장할 때 같은 조건으로 막는다. */
  members() {
    this.people ??= Promise.all([
      this.api.request<{ userId: string; displayName: string }>("/me"),
      this.api.request<{ items: { id: string; displayName: string; photo: string | null; lead?: boolean }[] }>("/members?team=external"),
    ]).then(([me, team]) => ({
      me: { id: me.data.userId, name: me.data.displayName },
      members: team.data.items.map((m) => ({ id: m.id, name: m.displayName, photo: m.photo, lead: m.lead })),
    }));
    return this.people;
  }
  async projects(companyId: string) {
    const res = await this.api.request<{ projects: { id: string; notionPageId: string | null; title: string; year: number | null; quarter: number | null; status: string | null; thumbnailUrl?: string | null }[] }>(
      `/companies/${encodeURIComponent(companyId)}/projects?limit=20`,
    );
    return res.data.projects;
  }
  /** 기업 상세의 "이 기업은"(대협봇 기업 정보·사전조사). 이력 응답의 profile만 쓴다. */
  async profile(companyId: string) {
    const res = await this.api.request<{ profile?: CompanyProfileData }>(`/companies/${encodeURIComponent(companyId)}/history?limit=1`);
    return res.data.profile ?? null;
  }
  async searchCompanies(query: string) {
    if (!query.trim()) return [];
    const res = await this.api.request<{ id: string; name: string; description?: string | null; domain?: string | null }[]>(
      `/company-options?${new URLSearchParams({ query: query.trim(), limit: "20" })}`,
    );
    return res.data.map((c) => ({ id: c.id, name: c.name, description: c.description ?? undefined, domain: c.domain ?? null }));
  }
}

export const salesPath = {
  home: (season?: string) => `/dh/sales${season ? `?season=${encodeURIComponent(season)}` : ""}`,
  pipeline: (season?: string) => `/dh/sales/pipeline${season ? `?season=${encodeURIComponent(season)}` : ""}`,
  recontact: (season?: string) => `/dh/sales/recontact${season ? `?season=${encodeURIComponent(season)}` : ""}`,
  deal: (companyId: string, id: string) => `/dh/sales/deal?company=${encodeURIComponent(companyId)}&id=${encodeURIComponent(id)}`,
  /** 기업 페이지: 그 기업의 가장 최근 컨택 상세(SalesDeal이 고른다). */
  company: (companyId: string) => `/dh/sales/deal?company=${encodeURIComponent(companyId)}`,
  /** 파이프라인의 기업 목록(예전 기업 탭·기업 관리). companyId를 주면 그 기업 상세가 열린다. */
  companies: (companyId?: string) => `/dh/sales/pipeline?lens=companies${companyId ? `&historyCompany=${encodeURIComponent(companyId)}` : ""}`,
};

/** 담당자 모두(대표가 먼저). 예전 응답이면 대표 한 명. */
export const ownersOf = (d: { owner: Actor; owners?: Actor[] }): Actor[] => (d.owners?.length ? d.owners : [d.owner]);
/** "여재욱", "여재욱 외 2명" */
export const ownersLabel = (d: { owner: Actor; owners?: Actor[] }) => {
  const all = ownersOf(d);
  return all.length > 1 ? `${all[0]!.name} 외 ${all.length - 1}명` : all[0]!.name;
};
