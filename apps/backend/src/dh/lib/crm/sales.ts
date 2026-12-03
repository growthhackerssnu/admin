// 수주 관리(오늘 할 일·시즌 파이프라인)의 규칙. 순수 함수만 둔다(sales.test.ts). DB 읽기는 app/api/v1/engagements/sales.
//
// 시즌 = 컨택의 목표 분기("27-1Q"). 킥오프가 그 시즌 수주의 마감이다(킥오프 1~3개월 전부터 연락).
// 시즌 목표는 정규(2Q·4Q)·방학(1Q·3Q)으로 나누고, 그 시즌을 목표로 확정된 컨택·프로젝트(사이드 포함) 기업 수를 센다.
import type { EngagementActivityType, PipelineStage } from "@/generated/prisma";
import { parseSeason, seasonLabel, type SalesColumn } from "./notionPipelineMap";

const DAY = 86_400_000;

// --- 설정 ---
export type SalesSettings = {
  followUpDays: number;
  regularTarget: number;
  vacationTarget: number;
  /** 시즌별 킥오프 덮어쓰기 {"27-1Q": "2027-01-08"} */
  kickoffs: Record<string, string>;
};
export const defaultSalesSettings: SalesSettings = { followUpDays: 4, regularTarget: 5, vacationTarget: 3, kickoffs: {} };

/** DB 행(없으면 null) → 설정. kickoffs JSON은 모양이 맞는 값만 남긴다. */
export function salesSettingsOf(row: { followUpDays: number; regularTarget: number; vacationTarget: number; kickoffs: unknown } | null): SalesSettings {
  if (!row) return defaultSalesSettings;
  const raw = row.kickoffs && typeof row.kickoffs === "object" && !Array.isArray(row.kickoffs) ? (row.kickoffs as Record<string, unknown>) : {};
  const kickoffs = Object.fromEntries(
    Object.entries(raw).filter(([k, v]) => parseSeason(k) && typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)),
  ) as Record<string, string>;
  return { followUpDays: row.followUpDays, regularTarget: row.regularTarget, vacationTarget: row.vacationTarget, kickoffs };
}

// --- 시즌 ---
/**
 * 분기별 기본 킥오프. 1Q 1월 초 · 2Q 3월 말~4월 초 · 3Q 6월 4주~7월 1주 · 4Q 9월 4~5주 (대외협력팀 수주 절차).
 * 대협 설정에서 시즌마다 바꿀 수 있다.
 */
export const defaultKickoffMonthDay: Record<number, string> = { 1: "01-05", 2: "03-30", 3: "06-29", 4: "09-28" };
export const kickoffOf = (label: string, settings: Pick<SalesSettings, "kickoffs">): string | null => {
  const s = parseSeason(label);
  return s ? (settings.kickoffs[label] ?? `${s.year}-${defaultKickoffMonthDay[s.quarter]}`) : null;
};
export const isRegularSeason = (label: string) => [2, 4].includes(parseSeason(label)?.quarter ?? 0);
export const seasonTarget = (label: string, settings: SalesSettings) =>
  isRegularSeason(label) ? settings.regularTarget : settings.vacationTarget;

export function shiftSeason(label: string, by: number): string {
  const s = parseSeason(label)!;
  const index = s.year * 4 + (s.quarter - 1) + by;
  return seasonLabel(Math.floor(index / 4), (index % 4) + 1);
}
export const seasonOrder = (label: string) => {
  const s = parseSeason(label);
  return s ? s.year * 4 + s.quarter : 0;
};

/** 지금 수주 중인 시즌: 킥오프가 오늘이거나 아직 안 온 가장 이른 시즌. today는 YYYY-MM-DD. */
export function currentSeason(today: string, settings: Pick<SalesSettings, "kickoffs">): string {
  let label = seasonLabel(Number(today.slice(0, 4)) - 1, 4);
  for (let i = 0; i < 12; i++, label = shiftSeason(label, 1)) if (kickoffOf(label, settings)! >= today) return label;
  return label;
}

/** 시즌 고르기 목록: 컨택이나 프로젝트가 있는 모든 시즌 + 지금 시즌과 다음 시즌. 최신 시즌이 먼저. */
export function seasonChoices(withData: string[], current: string): string[] {
  // 시즌은 계속 늘어나므로 자르지 않는다. 화면은 드롭다운(+이전·다음)이라 개수와 상관없다.
  const all = new Set([...withData.filter((l) => parseSeason(l)), current, shiftSeason(current, 1)]);
  return [...all].sort((a, b) => seasonOrder(b) - seasonOrder(a));
}

export const daysBetween = (fromYmd: string, toYmd: string) => Math.round((Date.parse(toYmd) - Date.parse(fromYmd)) / DAY);
export const addDays = (ymd: string, days: number) => new Date(Date.parse(ymd) + days * DAY).toISOString().slice(0, 10);
/** 킥오프까지 남은 주(올림, 지났으면 0). */
export const weeksUntil = (today: string, kickoff: string) => Math.max(0, Math.ceil(daysBetween(today, kickoff) / 7));

// --- 컨택 사실 → 큐 ---
export type DealFacts = {
  id: string;
  stage: PipelineStage;
  column: SalesColumn;
  nextAction: string | null;
  /** YYYY-MM-DD */
  nextActionDueDate: string | null;
  researcherId: string | null;
  contractSigned: boolean;
  /** 미팅 활동 시각 */
  meetings: Date[];
  /** 미팅·단계 변경을 뺀 활동(메모·통화·메일) */
  activities: { type: EngagementActivityType; occurredAt: Date }[];
  /** 지금 단계가 시작된 시각 */
  stageSince: Date;
  /** 마지막 연락(발송·활동·단계 변경 중 가장 최근, 앞으로의 일정은 뺀다) */
  lastTouchAt: Date;
};

export const queueSections = ["today", "prep", "after", "stale"] as const;
export type QueueSection = (typeof queueSections)[number];

export const nextMeeting = (f: Pick<DealFacts, "meetings">, now: Date) =>
  f.meetings.filter((m) => m > now).sort((a, b) => +a - +b)[0] ?? null;
export const lastMeeting = (f: Pick<DealFacts, "meetings">, now: Date) =>
  f.meetings.filter((m) => m <= now).sort((a, b) => +b - +a)[0] ?? null;
export const staleDays = (settings: Pick<SalesSettings, "followUpDays">) => settings.followUpDays * 2;
export const daysSince = (at: Date, now: Date) => Math.floor((+now - +at) / DAY);

/**
 * 오늘 할 일의 칸. 위에서부터 처음 맞는 칸 하나에만 넣는다.
 *  today  다음 할 일 날짜가 오늘이거나 지남(끝난·무산 컨택은 뺀다)
 *  prep   48시간 안 미팅
 *  after  미팅이 끝나고 7일 안, 그 뒤 기록(메모·통화·메일)이 없음
 *  stale  회신 대기가 팔로업 간격×2일 넘게 멈춤 + 다음 할 일 없음
 */
export function queueSection(f: DealFacts, now: Date, today: string, settings: Pick<SalesSettings, "followUpDays">): QueueSection | null {
  if (f.stage === "completed" || f.stage === "closed") return null;
  if (f.nextAction && f.nextActionDueDate && f.nextActionDueDate <= today) return "today";
  const upcoming = nextMeeting(f, now);
  if (upcoming && +upcoming - +now <= 2 * DAY) return "prep";
  const past = lastMeeting(f, now);
  if (!upcoming && f.stage !== "won" && past && +now - +past <= 7 * DAY && !f.activities.some((a) => a.occurredAt > past))
    return "after";
  if (f.column === "contacted" && !f.nextAction && !upcoming && daysSince(f.lastTouchAt, now) > staleDays(settings)) return "stale";
  return null;
}

// --- 다음 할 일 기본값 ---
/** 팔로업 순서: 메일 2회 → 문자 → 전화 → 담당자 변경. */
export const followUpLadder = ["1차 팔로업 메일 보내기", "2차 팔로업 메일 보내기", "문자 보내기 (메일 2회 답 없음)", "전화하기", "담당자 바꿔 다시 보내기"];
export const followUpsDone = (f: Pick<DealFacts, "activities" | "stageSince">) =>
  f.activities.filter((a) => (a.type === "email" || a.type === "call") && a.occurredAt >= f.stageSince).length;

export type Suggestion = { action: string; dueDate: string };
/** 완료할 때 묻는 다음 할 일의 기본값(단계별). column을 주면 그 단계로 옮긴다고 보고 계산한다. */
export function suggestNext(
  f: Omit<DealFacts, "column"> & { column: SalesColumn },
  now: Date,
  today: string,
  settings: Pick<SalesSettings, "followUpDays">,
  opts: { done?: number } = {},
): Suggestion {
  switch (f.column) {
    case "contacted": {
      const step = Math.min(followUpLadder.length - 1, followUpsDone(f) + (opts.done ?? 0));
      return { action: followUpLadder[step]!, dueDate: addDays(today, settings.followUpDays) };
    }
    case "replied":
      return { action: "미팅 일정 잡기", dueDate: addDays(today, 2) };
    case "meeting": {
      const at = nextMeeting(f, now);
      const before = at ? addDays(new Date(+at + 9 * 3600_000).toISOString().slice(0, 10), -1) : addDays(today, 1);
      const action = f.researcherId ? "참석자 2~4명 정하기" : "사전조사 담당자 배정";
      return { action, dueDate: before < today ? today : before };
    }
    case "after":
      return { action: "감사 메일 + 주제·인원(5~6인)·일정 정리해서 보내기", dueDate: addDays(today, 2) };
    case "won":
      return f.contractSigned
        ? { action: "프로젝트 만들고 PM에게 인계", dueDate: addDays(today, 3) }
        : { action: "모두싸인 계약서·NDA 보내기", dueDate: addDays(today, 3) };
    case "lost":
      return { action: "재연락", dueDate: addDays(today, 90) };
  }
}

/** 오늘 할 일 줄의 주 버튼. */
export type PrimaryAction = { kind: "mail" | "sms" | "call" | "assign" | "thanks" | "plan"; label: string };
// 미팅 준비에서 사전조사 담당자가 있으면 따로 누를 버튼이 없다(null).
export function primaryAction(section: QueueSection, f: Pick<DealFacts, "nextAction" | "researcherId">): PrimaryAction | null {
  if (section === "prep") return f.researcherId ? null : { kind: "assign", label: "사전조사 배정" };
  if (section === "after") return { kind: "thanks", label: "후속 메일 쓰기" };
  if (section === "stale") return { kind: "plan", label: "다음 할 일 정하기" };
  const action = f.nextAction ?? "";
  if (/문자/.test(action)) return { kind: "sms", label: "문자 문구 복사" };
  if (/전화|통화/.test(action)) return { kind: "call", label: "전화 걸기" };
  return { kind: "mail", label: "템플릿으로 메일" };
}

/** 완료한 할 일 → 활동 기록 종류. 메일·전화는 그 종류로, 나머지는 메모로 남긴다. */
export function completedActivityType(action: string | null): "email" | "call" | "note" {
  if (/메일/.test(action ?? "")) return "email";
  if (/전화|통화|문자/.test(action ?? "")) return "call";
  return "note";
}

// --- 무산 ---
export const lostReasons = ["cost", "no_data", "their_side", "no_reply", "other"] as const;
export type LostReason = (typeof lostReasons)[number];
export const lostReasonLabels: Record<LostReason, string> = {
  cost: "비용",
  no_data: "데이터 미적재",
  their_side: "사측 사정·일정",
  no_reply: "답 없음",
  other: "기타",
};
/** 노션엔 무산 사유 칸이 없어 "최근 상태" 앞에 붙인다. 이미 붙은 머리말은 바꾼다. */
export function lostStatusText(reason: LostReason, recontactOn: string | null, current: string | null): string {
  const rest = (current ?? "").replace(/^무산\([^)]*\)( · 재연락 \d{4}-\d{2}-\d{2})?( · )?/, "").trim();
  const head = `무산(${lostReasonLabels[reason]})${recontactOn ? ` · 재연락 ${recontactOn}` : ""}`;
  return rest ? `${head} · ${rest}` : head;
}

// --- 목표 ---
/** 확정 기업 수: 그 시즌을 목표로 확정·완료된 컨택과 그 시즌 프로젝트(사이드 포함)의 기업을 겹치지 않게 센다. */
export function wonCompanies(
  engagements: { companyId: string; stage: PipelineStage }[],
  projects: { companyId: string }[],
): Set<string> {
  return new Set([
    ...engagements.filter((e) => e.stage === "won" || e.stage === "completed").map((e) => e.companyId),
    ...projects.map((p) => p.companyId),
  ]);
}

/** 이번 주(한국 시간 월요일 0시 ~ 다음 월요일 0시). */
export function weekRange(now: Date): { from: Date; to: Date } {
  const kst = new Date(+now + 9 * 3600_000);
  const day = (kst.getUTCDay() + 6) % 7; // 월=0
  const monday = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() - day) - 9 * 3600_000;
  return { from: new Date(monday), to: new Date(monday + 7 * DAY) };
}
