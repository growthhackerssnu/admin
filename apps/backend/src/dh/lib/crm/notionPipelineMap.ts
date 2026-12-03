// 노션 "프로젝트 수주 현황" DB ↔ 컨택(dh.engagements) 동기화의 순수 함수(테스트 대상).
// 노션 호출·DB 쓰기는 notionPipeline.ts가 한다.
//
// 비교는 "동기화 필드"(SyncFields) 하나의 모양으로 한다. 노션 행과 컨택을 각각 이 모양으로 바꾸고,
// 마지막으로 맞춘 값(engagements.notion_synced_values)과 견줘 필드마다 어느 쪽이 바뀌었는지 가린다(mergeFields).
import type { EngagementSource, PipelineStage } from "@/generated/prisma";

export const PROPS = {
  title: "Name",
  company: "기업",
  status: "성사 여부",
  priority: "우선순위",
  season: "수주 시즌",
  meeting: "미팅 일시",
  firstReply: "최초 회신 시점",
  attendees: "참석자",
  researchers: "사전조사 담당자",
  kinds: "프로젝트 종류",
  notes: "주제 및 특이사항",
  latest: "최근 상태",
  phone: "사측 관계자 전화번호",
  linkedin: "사측 관계자 링크드인",
} as const;

// --- 우선순위 ---
// DB에는 노션 선택지의 앞 글자만 둔다. 선택지 이름이 바뀌어도 번호는 그대로라서다.
export const priorityLabels = {
  "1": "1 (이변 없으면 진행)",
  "2": "2 (긍정-보류)",
  "3": "3 (중립-보류)",
  "-": "- (회신 없음)",
  "4": "4 (부정-보류)",
  "5": "5 (사실상 거절)",
} as const;
export type Priority = keyof typeof priorityLabels;
export const priorityKeys = Object.keys(priorityLabels) as Priority[];
export function priorityFromLabel(label: string | null | undefined): Priority | null {
  const key = label?.trim().split(/\s/)[0];
  return key && key in priorityLabels ? (key as Priority) : null;
}

// --- 성사 여부 ↔ 단계 ---
export function statusToStage(status: string | null | undefined): PipelineStage | null {
  switch (status?.trim()) {
    case "연락 필요":
    case "회신 대기":
      return "contacted";
    case "회신 받음":
    case "미팅 예정":
    case "미팅 후 회신 대기":
      return "discussing";
    case "확정":
      return "won";
    case "무산":
      return "closed";
    default:
      return null;
  }
}

/** 비교용 단계. 노션엔 "확정" 하나뿐이라 수주·완료를 같은 값으로, 발굴은 연락함으로 본다. */
export function comparableStage(stage: PipelineStage | null): PipelineStage | null {
  if (stage === "completed") return "won";
  if (stage === "candidate") return "contacted";
  return stage;
}

/** 단계 → 성사 여부. 논의 중은 앞으로의 미팅이 있으면 "미팅 예정", 지난 미팅만 있으면 "미팅 후 회신 대기", 미팅이 없으면 "회신 받음". */
export function stageToStatus(stage: PipelineStage, hasFutureMeeting: boolean, hasMeeting = true): string {
  if (stage === "won" || stage === "completed") return "확정";
  if (stage === "closed") return "무산";
  if (hasFutureMeeting) return "미팅 예정";
  if (stage === "discussing") return hasMeeting ? "미팅 후 회신 대기" : "회신 받음";
  return "회신 대기";
}

/**
 * 수주 관리 파이프라인의 칸. 노션 성사 여부와 한 줄로 맞는다(stageToStatus와 같은 규칙):
 * 논의 중·연락함이라도 앞으로의 미팅이 있으면 "미팅 예정", 논의 중인데 미팅이 지났으면 "미팅 후 회신 대기".
 */
export const salesColumns = ["contacted", "replied", "meeting", "after", "won", "lost"] as const;
export type SalesColumn = (typeof salesColumns)[number];
export const salesColumnStatus: Record<SalesColumn, string> = {
  contacted: "회신 대기",
  replied: "회신 받음",
  meeting: "미팅 예정",
  after: "미팅 후 회신 대기",
  won: "확정",
  lost: "무산",
};
export const salesColumnStage: Record<SalesColumn, PipelineStage> = {
  contacted: "contacted",
  replied: "discussing",
  meeting: "discussing",
  after: "discussing",
  won: "won",
  lost: "closed",
};
/** 논의 중인데 미팅을 한 번도 안 했으면 "회신 받음", 미팅이 지났으면 "미팅 후 회신 대기". */
export function salesColumn(stage: PipelineStage, hasFutureMeeting: boolean, hasPastMeeting = true): SalesColumn {
  if (stage === "won" || stage === "completed") return "won";
  if (stage === "closed") return "lost";
  if (hasFutureMeeting) return "meeting";
  if (stage === "discussing") return hasPastMeeting ? "after" : "replied";
  return "contacted";
}

// --- 수주 시즌 ---
/** "27-1Q" → { year: 2027, quarter: 1 } */
export function parseSeason(label: string): { year: number; quarter: number } | null {
  const m = /^(\d{2})-([1-4])Q$/.exec(label.trim());
  return m ? { year: 2000 + Number(m[1]), quarter: Number(m[2]) } : null;
}
export const seasonLabel = (year: number, quarter: number) => `${String(year % 100).padStart(2, "0")}-${quarter}Q`;
/** 여러 시즌 중 가장 늦은 것. */
export function latestSeason(labels: string[]): string | null {
  const parsed = labels
    .map((l) => ({ l: l.trim(), p: parseSeason(l) }))
    .filter((x): x is { l: string; p: { year: number; quarter: number } } => Boolean(x.p));
  parsed.sort((a, b) => b.p.year - a.p.year || b.p.quarter - a.p.quarter);
  return parsed[0]?.l ?? null;
}

// --- 노션 행 읽기 ---
export type NotionUser = { id: string; name: string | null; email: string | null };
export type PipelineRow = {
  pageId: string;
  createdAt: Date;
  lastEditedAt: Date;
  archived: boolean;
  title: string;
  companyPageIds: string[];
  status: string | null;
  priority: Priority | null;
  seasons: string[];
  /** ISO. 날짜만 있으면 한국 시간 0시. */
  meetingAt: string | null;
  firstReplyAt: Date | null;
  attendees: NotionUser[];
  researchers: NotionUser[];
  kinds: string[];
  notes: string | null;
  latestStatus: string | null;
  phone: string | null;
  linkedin: string | null;
};

type Prop = { type?: string; [key: string]: unknown };
const plain = (items: unknown) =>
  ((items ?? []) as { plain_text?: string }[]).map((t) => t.plain_text ?? "").join("").trim() || null;

/** 노션 date 값 → ISO. "2026-11-06"처럼 날짜만 있으면 한국 시간 0시로 본다. */
export function notionDateToIso(start: string | null | undefined): string | null {
  if (!start) return null;
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(start) ? `${start}T00:00:00+09:00` : start);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
/** ISO → 노션 date start. 한국 시간 0시 정각이면 날짜만 쓴다(노션에서 날짜만 적은 값과 같게). */
export function isoToNotionDate(iso: string): string {
  const kst = new Date(new Date(iso).getTime() + 9 * 3600_000).toISOString();
  return kst.slice(11, 19) === "00:00:00" ? kst.slice(0, 10) : `${kst.slice(0, 19)}+09:00`;
}

export function parseRow(page: { id: string; created_time: string; last_edited_time: string; archived?: boolean; in_trash?: boolean; properties: Record<string, unknown> }): PipelineRow {
  const p = (name: string) => (page.properties[name] ?? {}) as Prop;
  const people = (name: string): NotionUser[] =>
    ((p(name).people ?? []) as { id: string; name?: string | null; person?: { email?: string | null } | null }[]).map((u) => ({
      id: u.id,
      name: u.name?.trim() || null,
      email: u.person?.email?.trim().toLowerCase() || null,
    }));
  const names = (name: string) => ((p(name).multi_select ?? []) as { name: string }[]).map((o) => o.name);
  return {
    pageId: page.id,
    createdAt: new Date(page.created_time),
    lastEditedAt: new Date(page.last_edited_time),
    archived: Boolean(page.archived || page.in_trash),
    title: plain(p(PROPS.title).title) ?? "",
    companyPageIds: ((p(PROPS.company).relation ?? []) as { id: string }[]).map((r) => r.id),
    status: (p(PROPS.status).status as { name?: string } | null)?.name ?? null,
    priority: priorityFromLabel((p(PROPS.priority).select as { name?: string } | null)?.name),
    seasons: names(PROPS.season),
    meetingAt: notionDateToIso((p(PROPS.meeting).date as { start?: string } | null)?.start),
    firstReplyAt: (() => {
      const iso = notionDateToIso((p(PROPS.firstReply).date as { start?: string } | null)?.start);
      return iso ? new Date(iso) : null;
    })(),
    attendees: people(PROPS.attendees),
    researchers: people(PROPS.researchers),
    kinds: names(PROPS.kinds),
    notes: plain(p(PROPS.notes).rich_text),
    latestStatus: plain(p(PROPS.latest).rich_text),
    phone: (p(PROPS.phone).phone_number as string | null)?.trim() || null,
    linkedin: (p(PROPS.linkedin).url as string | null)?.trim() || null,
  };
}

// --- 동기화 필드와 병합 ---
export type SyncFields = {
  stage: PipelineStage | null;
  priority: Priority | null;
  quarter: string | null; // "27-1Q"
  meetingAt: string | null; // ISO
  projectKinds: string[];
  notes: string | null;
  latestStatus: string | null;
  phone: string | null;
  linkedin: string | null;
};
export const syncKeys = ["stage", "priority", "quarter", "meetingAt", "projectKinds", "notes", "latestStatus", "phone", "linkedin"] as const satisfies readonly (keyof SyncFields)[];
export const emptyFields: SyncFields = {
  stage: null, priority: null, quarter: null, meetingAt: null, projectKinds: [], notes: null, latestStatus: null, phone: null, linkedin: null,
};

export function notionFields(row: PipelineRow): SyncFields {
  return {
    stage: statusToStage(row.status),
    priority: row.priority,
    quarter: latestSeason(row.seasons),
    meetingAt: row.meetingAt,
    projectKinds: row.kinds,
    notes: row.notes,
    latestStatus: row.latestStatus,
    phone: row.phone,
    linkedin: row.linkedin,
  };
}

const norm = (k: keyof SyncFields, v: unknown) => {
  if (k === "stage") return comparableStage(v as PipelineStage | null);
  if (k === "projectKinds") return [...((v as string[] | undefined) ?? [])].sort().join("\n") || null;
  if (k === "phone") return (v as string | null)?.replace(/\D/g, "") || null;
  if (typeof v === "string") return v.trim() || null;
  return v ?? null;
};
const same = (k: keyof SyncFields, a: unknown, b: unknown) => norm(k, a) === norm(k, b);
const isEmpty = (k: keyof SyncFields, v: unknown) => norm(k, v) === null;

export type MergeResult = { toApp: Partial<SyncFields>; toNotion: Partial<SyncFields>; synced: SyncFields };

/**
 * 필드마다 3-way 병합. base는 마지막으로 맞춘 값(처음 연결이면 null).
 *  - 한쪽만 바뀌었으면 바뀐 쪽 값으로 맞춘다.
 *  - 둘 다 바뀌었으면 나중에 고친 쪽(노션 last_edited_time vs 컨택 updated_at)이 이긴다.
 *  - 처음 연결이면 노션 값이 있으면 노션, 없으면 앱 값을 노션에 쓴다.
 *  - 노션 쪽이 비었다고 앱 값을 지우지 않는다. 노션에서 지운 값은 앱에 남기고 노션에 다시 쓰지도 않는다.
 */
export function mergeFields(
  base: SyncFields | null,
  app: SyncFields,
  notion: SyncFields,
  notionEditedAt: Date,
  appEditedAt: Date,
): MergeResult {
  const toApp: Record<string, unknown> = {};
  const toNotion: Record<string, unknown> = {};
  const synced: Record<string, unknown> = {};
  for (const k of syncKeys) {
    const a = app[k];
    const n = notion[k];
    if (same(k, a, n)) {
      synced[k] = a;
      continue;
    }
    let winner: "app" | "notion";
    if (!base) winner = isEmpty(k, n) ? "app" : "notion";
    else {
      const appChanged = !same(k, a, base[k]);
      const notionChanged = !same(k, n, base[k]);
      if (notionChanged && !appChanged) winner = "notion";
      else if (appChanged && !notionChanged) winner = "app";
      else winner = notionEditedAt > appEditedAt ? "notion" : "app";
      if (winner === "notion" && isEmpty(k, n) && !isEmpty(k, a)) {
        // 노션에서 지웠다 → 앱 값은 지키고, 노션에 되살리지도 않는다(다음 번엔 앱 값이 기준).
        synced[k] = a;
        continue;
      }
    }
    if (winner === "notion") {
      toApp[k] = n;
      synced[k] = n;
    } else {
      toNotion[k] = a;
      synced[k] = a;
    }
  }
  return { toApp: toApp as Partial<SyncFields>, toNotion: toNotion as Partial<SyncFields>, synced: synced as SyncFields };
}

/**
 * 노션에 쓰지 못한 필드(toNotion)는 아직 맞춰지지 않은 것 — 기준을 노션 값으로 둬서 다음 동기화가 앱 값을 다시 쓰게 한다.
 * 앱 값을 기준으로 남기면 다음 번엔 노션만 바뀐 것처럼 보여 앱 값이 노션 값으로 되돌아간다.
 */
export function unwrittenToNotion(merge: MergeResult, notion: SyncFields): MergeResult {
  const synced: Record<string, unknown> = { ...merge.synced };
  for (const k of Object.keys(merge.toNotion) as (keyof SyncFields)[]) synced[k] = notion[k];
  return { ...merge, synced: synced as SyncFields };
}

/** 저장해 둔 notion_synced_values(JSON) → SyncFields. 모양이 다르면 null(처음 연결처럼 다룬다). */
export function parseSynced(value: unknown): SyncFields | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return { ...emptyFields, ...(value as Partial<SyncFields>) };
}

// --- 노션에 쓸 속성 ---
const text = (value: string | null) => (value ? [{ type: "text", text: { content: value.slice(0, 2000) } }] : []);

export function toNotionProperties(
  fields: Partial<SyncFields>,
  ctx: { hasFutureMeeting: boolean; hasMeeting?: boolean; currentSeasons?: string[]; title?: string; companyPageId?: string | null },
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (ctx.title !== undefined) out[PROPS.title] = { title: text(ctx.title) };
  if (ctx.companyPageId) out[PROPS.company] = { relation: [{ id: ctx.companyPageId }] };
  if (fields.stage) out[PROPS.status] = { status: { name: stageToStatus(fields.stage, ctx.hasFutureMeeting, ctx.hasMeeting ?? true) } };
  if (fields.priority !== undefined) out[PROPS.priority] = { select: fields.priority ? { name: priorityLabels[fields.priority] } : null };
  if (fields.quarter) {
    // 시즌은 지난 기록이라 지우지 않고 더한다. 다만 더 늦은 시즌은 뺀다 — 앱은 가장 늦은 시즌을 읽으므로(latestSeason),
    // 남겨 두면 앞 시즌으로 옮긴 것(예: 27-1Q → 26-4Q)이 다음 동기화에서 되돌아간다.
    const order = (label: string) => { const s = parseSeason(label); return s ? s.year * 4 + s.quarter : 0; };
    const seasons = [...new Set([...(ctx.currentSeasons ?? []).filter((l) => order(l) <= order(fields.quarter!)), fields.quarter])];
    out[PROPS.season] = { multi_select: seasons.map((name) => ({ name })) };
  }
  if (fields.meetingAt !== undefined)
    out[PROPS.meeting] = { date: fields.meetingAt ? { start: isoToNotionDate(fields.meetingAt) } : null };
  if (fields.projectKinds !== undefined) out[PROPS.kinds] = { multi_select: fields.projectKinds.map((name) => ({ name })) };
  if (fields.notes !== undefined) out[PROPS.notes] = { rich_text: text(fields.notes) };
  if (fields.latestStatus !== undefined) out[PROPS.latest] = { rich_text: text(fields.latestStatus) };
  if (fields.phone !== undefined) out[PROPS.phone] = { phone_number: fields.phone || null };
  if (fields.linkedin !== undefined) out[PROPS.linkedin] = { url: fields.linkedin || null };
  return out;
}

// --- 기업 이름 맞추기 ---
/** 비교 키: 공백·대소문자·법인 표기((주)·주식회사·㈜) 무시. */
export const companyKey = (name: string) =>
  name.replace(/\(주\)|㈜|주식회사/g, "").replace(/[\s.?!·]+/g, "").toLocaleLowerCase();

/** 노션 제목 → 비교할 이름들. "랜식(글루코핏)" → 랜식(글루코핏), 랜식, 글루코핏. 끝의 "..?" 같은 표시는 뗀다. */
export function nameCandidates(title: string): string[] {
  const clean = cleanCompanyName(title);
  const out = [clean];
  const m = /^(.+?)\s*\((.+)\)$/.exec(clean);
  if (m) out.push(m[1]!.trim(), m[2]!.trim());
  return [...new Set(out.filter(Boolean))];
}
export const cleanCompanyName = (title: string) => title.trim().replace(/[\s.?!]+$/, "").trim();

/** 행을 건너뛸 이유. 템플릿 행, 한 행에 여러 기업을 적은 행. */
export function skipReason(row: Pick<PipelineRow, "title" | "archived">): string | null {
  if (row.archived) return "노션에서 지운 행";
  if (!cleanCompanyName(row.title)) return "제목 없음";
  if (/템플릿/.test(row.title)) return "템플릿 행";
  if (/[,，]/.test(row.title)) return "한 행에 여러 기업";
  return null;
}

export type CompanyRef = { id: string; name: string; aliases: string[] };
/** 이름·별칭이 같은 기업. 정식 이름이 같은 곳을 별칭이 같은 곳보다 먼저 고른다. */
export function matchCompany<T extends CompanyRef>(names: string[], companies: T[]): T | null {
  const keys = names.map(companyKey).filter(Boolean);
  for (const key of keys) {
    const byName = companies.find((c) => companyKey(c.name) === key);
    if (byName) return byName;
  }
  for (const key of keys) {
    const byAlias = companies.find((c) => c.aliases.some((a) => companyKey(a) === key));
    if (byAlias) return byAlias;
  }
  return null;
}

// --- 노션 사람 → 회원 ---
export type MemberRef = { id: string; email: string; displayName: string };
export function matchMember(user: NotionUser, members: MemberRef[]): string | null {
  if (user.email) {
    const byEmail = members.find((m) => m.email.toLowerCase() === user.email);
    if (byEmail) return byEmail.id;
  }
  if (user.name) {
    const key = user.name.replace(/\s+/g, "");
    const byName = members.filter((m) => m.displayName.replace(/\s+/g, "") === key);
    if (byName.length === 1) return byName[0]!.id;
  }
  return null;
}

// --- 미팅 ---
export type MeetingRef = { id: string; occurredAt: Date };
/** 컨택의 "지금 미팅": 가장 가까운 앞으로의 미팅, 없으면 가장 최근 미팅. 노션 미팅 일시와 견주는 값이다. */
export function currentMeeting(meetings: MeetingRef[], now: Date): MeetingRef | null {
  const future = meetings.filter((m) => m.occurredAt > now).sort((a, b) => +a.occurredAt - +b.occurredAt);
  if (future[0]) return future[0];
  return [...meetings].sort((a, b) => +b.occurredAt - +a.occurredAt)[0] ?? null;
}

export type MeetingPlan = { kind: "none" } | { kind: "update"; id: string; at: Date } | { kind: "create"; at: Date };
/**
 * 노션 미팅 일시를 활동 기록에 옮기는 방법. 같은 시각 미팅이 있으면 그대로, 앞으로의 미팅이 있으면
 * 그 미팅을 옮기고(일정 변경), 없으면 새로 만든다. 지난 미팅은 기록이라 건드리지 않는다.
 */
export function planMeeting(meetings: MeetingRef[], at: string, now: Date): MeetingPlan {
  const target = new Date(at);
  if (meetings.some((m) => Math.abs(+m.occurredAt - +target) < 60_000)) return { kind: "none" };
  const future = meetings.filter((m) => m.occurredAt > now).sort((a, b) => +a.occurredAt - +b.occurredAt)[0];
  return future ? { kind: "update", id: future.id, at: target } : { kind: "create", at: target };
}

// --- 앱 → 노션 대상 ---
/** 노션에 행을 만들 컨택: 앞으로의 미팅이 있거나, 논의 중 이상이거나, 사람이 등록한 인바운드·소개. */
export function shouldCreateNotionRow(e: { stage: PipelineStage; source: EngagementSource; hasFutureMeeting: boolean }) {
  return (
    e.hasFutureMeeting ||
    e.stage === "discussing" || e.stage === "won" || e.stage === "completed" ||
    e.source === "inbound" || e.source === "referral"
  );
}

export const notionPageUrl = (pageId: string) => `https://www.notion.so/${pageId.replace(/-/g, "")}`;
