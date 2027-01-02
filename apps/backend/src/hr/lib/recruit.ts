import JSZip from "jszip";
import { Prisma } from "@/generated/prisma";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hasOpsRole, type MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { loadOperatingCohort } from "@/pr/site";
import { getAttachment, getMessage, listInboxSince, type GmailPart } from "@/dh/lib/mailTriage/gmail";
import { emailOf, parseMessage } from "@/dh/lib/mailTriage/parse";
import { ApiError } from "./errors";
import { formStatus } from "./recruitFormStatus";
import { memberPeople } from "./memberPhotos";
import { allBlocks, driveFileId, matchPerson, parseAcquaintance, parseCsv, parseTimeGrid } from "./recruitForms";
import { DRIVE, driveToken } from "./quests";
import { autoSchedule, ROLES as SCHED_ROLES, type PlanDay, type Pool } from "./recruitSchedule";
import { getStorageAdminClient } from "./profileImage";
import mammoth from "mammoth";
import { canEditQuests, htmlToMarkdown, parseInput } from "./questDrafts";
import { requireQuestAccess } from "./quests";

// 지원자 검토(/hr/recruit). 지원자는 recruit@ghsnu.com으로 지원서·퀘스트를 메일로 보내고, 그 메일이 admin@ghsnu.com으로
// 자동 전달된다. 서버가 10분마다 admin@ 메일함에서 recruit@ 앞 메일을 찾아 보낸 주소별로 지원자를 묶는다(syncRecruitMail).
// 지원 기간이 끝나면 메일함을 지우므로, 본문은 DB에, 첨부는 비공개 버킷 hr-recruit-files에 바로 복사한다.
// 보기는 퀘스트 보관함과 같은 사람(admin·직책 있는 acting), 채점은 admin과 HR팀(canEditQuests), 설정은 admin과 HR 팀장.

export const RECRUIT_BUCKET = "hr-recruit-files";
export const STAGES = ["서류", "면접"] as const;
export type Stage = (typeof STAGES)[number];
export const TRACKS = ["DA", "DS"] as const;
export type Track = (typeof TRACKS)[number];
/** track이 없으면 공통 항목(DA·DS 모두 채점). */
/** 평가 항목(채점하는 칸 하나). category·group은 화면에서 묶는 대분류·중분류, rule은 채점 규칙("~까지 말하면 2점"). */
export type Criterion = { id: string; name: string; max: number; track?: Track | null; category?: string; group?: string; rule?: string };
/** from: zip에서 푼 파일이면 그 zip 이름. name은 zip 안 경로(맨 위 폴더 하나는 뗀다). */
export const VERDICTS = ["찬성", "보류", "반대"] as const;
export const DECISIONS = ["서류 불합격", "면접 불합격", "최종 합격"] as const;

export type RecruitAttachment = { name: string; path: string; contentType: string; size: number; from?: string };

const RECRUIT_ADDRESS = process.env.RECRUIT_ADDRESS?.trim() || "recruit@ghsnu.com";
// 첫 실행이면 60일 전부터, 그 뒤로는 마지막으로 받은 메일 하루 전부터 다시 훑는다(이미 받은 메일은 messageId로 건너뛴다).
const FIRST_LOOKBACK_MS = 60 * 86_400_000;
const OVERLAP_MS = 86_400_000;
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const SIGNED_URL_SECONDS = 60 * 60;

// --- 권한 ---

export const requireRecruitAccess = requireQuestAccess;
export const canEditRecruit = canEditQuests;
// 설정(비중·인원·평가 항목)은 관리자와 HR 팀장만.
export const canEditRecruitSettings = (member: MemberWithOpsRoles) => member.role === "admin" || hasOpsRole(member, "hr_lead");
export function requireRecruitSettingsEditor(member: MemberWithOpsRoles) {
  requireRecruitAccess(member);
  if (!canEditRecruitSettings(member)) throw new ApiError("FORBIDDEN", "모집 설정은 관리자와 HR 팀장만 바꿀 수 있습니다.");
}
// 기록 전체 삭제는 관리자와 HR 팀장만.
export const canPurgeRecruit = (member: MemberWithOpsRoles) => member.role === "admin" || hasOpsRole(member, "hr_lead");

export function requireRecruitEditor(member: MemberWithOpsRoles) {
  requireRecruitAccess(member);
  if (!canEditRecruit(member)) throw new ApiError("FORBIDDEN", "채점과 설정은 관리자와 HR팀만 할 수 있습니다.");
}

// --- 점수 계산 ---

type ScoreRow = { stage: string; scores: unknown };

/** 지원자 전형에 맞는 항목: 공통 + 그 전형. 전형을 모르면 공통만. */
export const criteriaFor = (criteria: Criterion[], track: string | null) => criteria.filter((c) => !c.track || c.track === track);

/** 채점자 한 명의 점수를 100점 만점으로. 설정의 항목만 센다(지운 항목 점수는 버린다). 항목이 없거나 하나도 안 매겼으면 null. */
export function percent(scores: unknown, criteria: Criterion[]): number | null {
  const values = (scores ?? {}) as Record<string, unknown>;
  const rated = criteria.filter((c) => typeof values[c.id] === "number");
  const max = criteria.reduce((sum, c) => sum + c.max, 0);
  if (!rated.length || max <= 0) return null;
  return (rated.reduce((sum, c) => sum + Math.min(values[c.id] as number, c.max), 0) / max) * 100;
}

/** 한 단계 점수: 항목마다 그 항목을 매긴 채점자들의 평균을 내고 더해 100점 만점으로.
 * 문제별로 채점자를 나눠 배정하므로(한 사람이 일부 항목만 매긴다) 채점자별 합계가 아니라 항목별 평균을 쓴다.
 * 모든 항목이 한 번 이상 채점돼야 점수가 나온다(그 전엔 null, done/total로 진행만 보인다). */
export function stageScore(rows: ScoreRow[], criteria: Criterion[]) {
  const max = criteria.reduce((sum, c) => sum + c.max, 0);
  let sum = 0;
  let done = 0;
  for (const c of criteria) {
    const values = rows
      .map((r) => ((r.scores ?? {}) as Record<string, unknown>)[c.id])
      .filter((v): v is number => typeof v === "number")
      .map((v) => Math.min(v, c.max));
    if (!values.length) continue;
    done += 1;
    sum += values.reduce((a, b) => a + b, 0) / values.length;
  }
  const graders = rows.filter((r) => criteria.some((c) => typeof ((r.scores ?? {}) as Record<string, unknown>)[c.id] === "number")).length;
  return { average: criteria.length && done === criteria.length && max > 0 ? (sum / max) * 100 : null, graders, done, total: criteria.length };
}

// --- 면접 점수 보정 ---
// 면접관마다 후한 정도가 다르고 모든 지원자를 보지 않는다. 그래서 "같은 지원자를 본 다른 면접관보다 몇 점 높게/낮게 주는가"
// (같은 패널 안 차이)로 면접관의 치우침을 잰다 — 지원자 실력 차이가 섞이지 않는다. 몇 번 안 본 면접관은 치우침을 덜 믿도록
// 0 쪽으로 당긴다(SHRINK명을 더 본 것처럼). 보정 점수 = 면접관별 (원점수 − 치우침)의 평균.
export const SHRINK = 2;

type GraderPercent = { applicantId: string; graderId: string; percent: number };

/** 면접관별 치우침(점, 100점 기준). 같은 지원자를 둘 이상이 본 경우만 센다. */
export function interviewerBias(rows: GraderPercent[]) {
  const byApplicant = new Map<string, GraderPercent[]>();
  for (const r of rows) byApplicant.set(r.applicantId, [...(byApplicant.get(r.applicantId) ?? []), r]);
  const sum = new Map<string, number>();
  const count = new Map<string, number>();
  for (const panel of byApplicant.values()) {
    if (panel.length < 2) continue;
    const total = panel.reduce((a, r) => a + r.percent, 0);
    for (const r of panel) {
      const others = (total - r.percent) / (panel.length - 1);
      sum.set(r.graderId, (sum.get(r.graderId) ?? 0) + (r.percent - others));
      count.set(r.graderId, (count.get(r.graderId) ?? 0) + 1);
    }
  }
  const bias = new Map<string, { bias: number; n: number }>();
  for (const [id, s] of sum) bias.set(id, { bias: s / ((count.get(id) ?? 0) + SHRINK), n: count.get(id) ?? 0 });
  return bias;
}

/** 지원자별 면접 원점수(면접관 평균)와 보정 점수. */
export function calibrateInterviews(rows: GraderPercent[]) {
  const bias = interviewerBias(rows);
  const out = new Map<string, { raw: number; calibrated: number }>();
  const byApplicant = new Map<string, GraderPercent[]>();
  for (const r of rows) byApplicant.set(r.applicantId, [...(byApplicant.get(r.applicantId) ?? []), r]);
  for (const [id, panel] of byApplicant) {
    const raw = panel.reduce((a, r) => a + r.percent, 0) / panel.length;
    const calibrated = panel.reduce((a, r) => a + (r.percent - (bias.get(r.graderId)?.bias ?? 0)), 0) / panel.length;
    out.set(id, { raw, calibrated: Math.max(0, Math.min(100, calibrated)) });
  }
  return { scores: out, bias };
}

/** 단계별 점수와 비중을 곱한 최종 점수. 최종은 두 단계 점수가 다 있을 때만(비중이 0인 단계는 없어도 된다). */
export function summarize(rows: ScoreRow[], setting: SettingView, track: string | null = null) {
  const stage = (name: Stage) =>
    stageScore(
      rows.filter((r) => r.stage === name),
      criteriaFor(name === "서류" ? setting.documentCriteria : setting.interviewCriteria, track),
    );
  const document = stage("서류");
  const interview = stage("면접");
  const dw = setting.documentWeight;
  const iw = setting.interviewWeight;
  const ready = (dw === 0 || document.average !== null) && (iw === 0 || interview.average !== null) && dw + iw > 0;
  const final = ready ? ((document.average ?? 0) * dw + (interview.average ?? 0) * iw) / (dw + iw) : null;
  return { document, interview, final };
}

// --- 설정 ---

// 모집하는 기수는 운영 기수 + 1(회원 관리의 운영 기수 변경을 따른다, pr/site.ts loadOperatingCohort).
export async function recruitCohort() {
  return (await loadOperatingCohort()) + 1;
}

export type SettingView = {
  cohort: number;
  /** 저장한 적이 있는지. 없으면 기본값이다. */
  saved: boolean;
  /** 서류 비중(%). 면접은 100 - 서류. */
  documentWeight: number;
  interviewWeight: number;
  /** 면접 볼 인원, 면접 뒤 점수만으로 합격시킬 인원, 총 선발 인원. 안 정했으면 null. */
  interviewCount: number | null;
  scorePassCount: number | null;
  totalSelect: number | null;
  documentCriteria: Criterion[];
  interviewCriteria: Criterion[];
  /** 서류 항목별 채점자 { 항목 id: 회원 id[] }. 비어 있으면 그 항목은 HR팀 누구나 채점한다. */
  documentAssignments: Record<string, string[]>;
  /** 기록을 모두 지운 때 */
  purgedAt: Date | null;
  /** 면접 날짜·시간대 */
  interviewDays: PlanDay[];
  /** 면접관 역할·불가 시간 */
  interviewerPool: Pool;
  /** 면접 대본(마크다운) */
  interviewScript: string;
  /** 면접 자료(면접문제 PDF 등) */
  interviewMaterials: RecruitAttachment[];
  /** 서류 가채점 모델(빈 값 = 대협봇과 같은 모델) */
  aiModel: string;
  /** 퀘스트 데이터(노트북 실행용) */
  questData: (RecruitAttachment & { track: Track | null })[];
  /** 드라이브 연결 */
  driveLinks: Partial<Record<DriveLinkKey, { id: string; name: string; syncedAt?: string }>>;
};

const CriterionInput = z.object({
  id: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1, "항목 이름을 입력하세요.").max(200),
  // 부분 점수(0.5점 등)도 된다
  max: z.number().positive("만점은 0보다 커야 합니다.").max(1000),
  track: z.enum(TRACKS).nullable().default(null),
  category: z.string().trim().max(100).default(""),
  group: z.string().trim().max(100).default(""),
  rule: z.string().max(3000).default(""),
});
const Count = z.number().int().min(0).max(1000).nullable();
export const SettingInput = z.object({
  documentWeight: z.number().int().min(0).max(100),
  interviewCount: Count,
  scorePassCount: Count,
  totalSelect: Count,
  documentCriteria: z.array(CriterionInput).max(30),
  interviewCriteria: z.array(CriterionInput).max(30),
});

type SettingRow = {
  cohort: number;
  documentWeight: number;
  interviewWeight: number;
  interviewCount: number | null;
  scorePassCount: number | null;
  totalSelect: number | null;
  documentCriteria: unknown;
  interviewCriteria: unknown;
  documentAssignments: unknown;
  purgedAt?: Date | null;
  interviewPlan?: unknown;
  interviewerPool?: unknown;
  interviewScript?: string;
  interviewMaterials?: unknown;
  driveLinks?: unknown;
  questData?: unknown;
  aiModel?: string;
};
const toView = (row: SettingRow, saved = true): SettingView => ({
  cohort: row.cohort,
  saved,
  documentWeight: row.documentWeight,
  interviewWeight: row.interviewWeight,
  interviewCount: row.interviewCount,
  scorePassCount: row.scorePassCount,
  totalSelect: row.totalSelect,
  documentCriteria: (row.documentCriteria ?? []) as Criterion[],
  interviewCriteria: (row.interviewCriteria ?? []) as Criterion[],
  documentAssignments: (row.documentAssignments ?? {}) as Record<string, string[]>,
  purgedAt: row.purgedAt ?? null,
  interviewDays: ((row.interviewPlan ?? {}) as { days?: PlanDay[] }).days ?? [],
  interviewerPool: (row.interviewerPool ?? {}) as Pool,
  interviewScript: row.interviewScript ?? "",
  interviewMaterials: (row.interviewMaterials ?? []) as RecruitAttachment[],
  driveLinks: (row.driveLinks ?? {}) as SettingView["driveLinks"],
  questData: (row.questData ?? []) as SettingView["questData"],
  aiModel: row.aiModel ?? "",
});

/** 그 기수(기본: 모집 기수) 설정. 저장한 적이 없으면 기본값. */
export async function currentSetting(cohort?: number): Promise<SettingView> {
  const target = cohort ?? (await recruitCohort());
  const row = await prisma.recruitSetting.findUnique({ where: { cohort: target } });
  return row
    ? toView(row)
    : toView(
        { cohort: target, documentWeight: 50, interviewWeight: 50, interviewCount: null, scorePassCount: null, totalSelect: null, documentCriteria: [], interviewCriteria: [], documentAssignments: {} },
        false,
      );
}

/** 모집 기수 설정을 저장한다. 면접 비중은 100 - 서류 비중. */
export async function saveSetting(body: unknown): Promise<SettingView> {
  const input = parseInput(SettingInput, body);
  for (const list of [input.documentCriteria, input.interviewCriteria])
    if (new Set(list.map((c) => c.id)).size !== list.length) throw new ApiError("VALIDATION_ERROR", "평가 항목 id가 겹칩니다.");
  const { scorePassCount: pass, totalSelect: total, interviewCount: interview } = input;
  if (pass !== null && total !== null && pass > total) throw new ApiError("VALIDATION_ERROR", "점수만으로 합격시킬 인원은 총 선발 인원보다 많을 수 없습니다.");
  if (total !== null && interview !== null && total > interview) throw new ApiError("VALIDATION_ERROR", "총 선발 인원은 면접 인원보다 많을 수 없습니다.");
  const cohort = await recruitCohort();
  const data = { ...input, interviewWeight: 100 - input.documentWeight };
  return toView(await prisma.recruitSetting.upsert({ where: { cohort }, create: { cohort, ...data }, update: data }));
}

// --- 문제별 채점자 배정 ---

/** 채점할 수 있는 사람(배정 후보): HR 팀장·팀원. */
export async function graderCandidates() {
  return withPhotos(
    await prisma.member.findMany({
      where: { active: true, opsRoles: { some: { opsRole: { in: ["hr_lead", "hr_member"] } } } },
      select: { id: true, displayName: true },
      orderBy: { displayName: "asc" },
    }),
  );
}

/** 이름 옆 동그란 사진(그핵드인 프로필). 못 찾으면 null — 화면은 이름 첫 글자. */
async function withPhotos(members: { id: string; displayName: string }[]) {
  const people = await memberPeople(members.map((m) => m.id)).catch(() => new Map());
  return members.map((m) => ({ ...m, photo: people.get(m.id)?.photo ?? null }));
}

export const AssignmentsInput = z.object({ assignments: z.record(z.string().max(40), z.array(z.string().max(40)).max(50)) });

/** 모집 기수의 서류 항목별 채점자를 저장한다. HR 팀장·관리자만. 없는 항목·HR팀이 아닌 사람은 받지 않는다. */
export async function saveAssignments(body: unknown) {
  const { assignments } = parseInput(AssignmentsInput, body);
  const setting = await currentSetting();
  const known = new Set(setting.documentCriteria.map((c) => c.id));
  const people = new Set((await graderCandidates()).map((m) => m.id));
  const clean: Record<string, string[]> = {};
  for (const [id, members] of Object.entries(assignments)) {
    if (!known.has(id)) throw new ApiError("VALIDATION_ERROR", "설정에 없는 평가 항목입니다. 새로고침 후 다시 배정하세요.");
    const unique = [...new Set(members)];
    if (unique.some((m) => !people.has(m))) throw new ApiError("VALIDATION_ERROR", "HR 팀장·팀원만 배정할 수 있습니다.");
    if (unique.length) clean[id] = unique;
  }
  const { cohort, saved: _saved, purgedAt: _purged, interviewDays: _days, interviewerPool: _pool, interviewScript: _script, interviewMaterials: _mat, driveLinks: _links, questData: _qd, aiModel: _ai, ...rest } = setting;
  const row = await prisma.recruitSetting.upsert({
    where: { cohort },
    create: { cohort, ...rest, documentAssignments: clean },
    update: { documentAssignments: clean },
  });
  return toView(row);
}

/** 이 사람이 이 서류 항목을 채점해도 되는지: 배정이 없으면 누구나, 있으면 배정된 사람과 관리자·HR 팀장. */
export function canScoreCriterion(member: MemberWithOpsRoles, setting: SettingView, criterionId: string) {
  const assigned = setting.documentAssignments[criterionId];
  return !assigned?.length || assigned.includes(member.id) || canEditRecruitSettings(member);
}

// --- 면접 일정·면접관 ---

export const INTERVIEW_ROLES = ["lead", "da", "ds", "staff"] as const;
export type InterviewRole = (typeof INTERVIEW_ROLES)[number];
const ROLE_FIELD = { lead: "leadId", da: "daId", ds: "dsId", staff: "staffId" } as const;

/** 면접관 후보: 지금 활동 중인 학회원(acting). */
export async function interviewerCandidates() {
  return withPhotos(
    await prisma.member.findMany({ where: { active: true, role: "acting" }, select: { id: true, displayName: true }, orderBy: { displayName: "asc" } }),
  );
}

export const DecisionInput = z.object({ decision: z.enum(DECISIONS).nullable() });
/** 최종 결정(HR 팀장·관리자). */
export async function saveDecision(applicantId: string, body: unknown) {
  const { decision } = parseInput(DecisionInput, body);
  const found = await prisma.recruitApplicant.findUnique({ where: { id: applicantId }, select: { id: true } });
  if (!found) throw new ApiError("NOT_FOUND", "지원자를 찾을 수 없습니다.");
  await prisma.recruitApplicant.update({ where: { id: applicantId }, data: { decision } });
  return { decision };
}

export const InterviewInput = z.object({
  startsAt: z.string().datetime({ offset: true }).nullable(),
  lead: z.string().max(40).nullable(),
  da: z.string().max(40).nullable(),
  ds: z.string().max(40).nullable(),
  staff: z.string().max(40).nullable(),
});

/** 한 지원자의 면접 일시·면접관을 저장한다(HR 팀장·관리자). 다 비우면 지운다. */
export async function saveInterview(applicantId: string, body: unknown) {
  const input = parseInput(InterviewInput, body);
  const applicant = await prisma.recruitApplicant.findUnique({ where: { id: applicantId }, select: { id: true } });
  if (!applicant) throw new ApiError("NOT_FOUND", "지원자를 찾을 수 없습니다.");
  const ids = INTERVIEW_ROLES.map((r) => input[r]).filter((v): v is string => !!v);
  if (ids.length) {
    const found = await prisma.member.count({ where: { id: { in: [...new Set(ids)] }, active: true } });
    if (found !== new Set(ids).size) throw new ApiError("VALIDATION_ERROR", "면접관은 활동 중인 학회원만 고를 수 있습니다.");
  }
  if (!input.startsAt && !ids.length) {
    await prisma.recruitInterview.deleteMany({ where: { applicantId } });
    return null;
  }
  if (new Set(ids).size !== ids.length) throw new ApiError("CONFLICT", "한 사람이 한 면접에서 두 역할을 맡을 수 없습니다.");
  // 겹침은 저장하지 않는다: 같은 면접실(같은 전형)은 90분, 같은 면접관은 면접 부분(50분)이 겹치면 안 된다
  if (input.startsAt) {
    const start = new Date(input.startsAt).getTime();
    const me = await prisma.recruitApplicant.findUnique({ where: { id: applicantId }, select: { cohort: true, track: true } });
    const others = await prisma.recruitInterview.findMany({
      where: { applicantId: { not: applicantId }, startsAt: { not: null }, applicant: { cohort: me!.cohort } },
      include: { applicant: { select: { name: true, track: true } } },
    });
    for (const o of others) {
      const gap = Math.abs(o.startsAt!.getTime() - start) / 60000;
      if (me!.track && o.applicant.track === me!.track && gap < 90)
        throw new ApiError("CONFLICT", `${me!.track} 면접실이 ${o.applicant.name}님 면접과 겹칩니다.`);
      if (gap < 50) {
        const clash = ids.find((id) => [o.leadId, o.daId, o.dsId, o.staffId].includes(id));
        if (clash) {
          const who = await prisma.member.findUnique({ where: { id: clash }, select: { displayName: true } });
          throw new ApiError("CONFLICT", `${who?.displayName ?? "면접관"}님이 같은 시간에 ${o.applicant.name}님 면접에 들어가 있습니다.`);
        }
      }
    }
  }
  const data = {
    startsAt: input.startsAt ? new Date(input.startsAt) : null,
    leadId: input.lead,
    daId: input.da,
    dsId: input.ds,
    staffId: input.staff,
  };
  return prisma.recruitInterview.upsert({ where: { applicantId }, create: { applicantId, ...data }, update: data });
}

type InterviewRow = { leadId: string | null; daId: string | null; dsId: string | null; staffId: string | null } | null;
/** 이 지원자의 면접 점수를 매겨도 되는지: 면접관이 안 정해졌으면 HR팀 누구나, 정해졌으면 그 넷과 HR 팀장·관리자. */
export function canScoreInterview(member: MemberWithOpsRoles, interview: InterviewRow) {
  const assigned = interview ? INTERVIEW_ROLES.map((r) => interview[ROLE_FIELD[r]]).filter(Boolean) : [];
  return !assigned.length || assigned.includes(member.id) || canEditRecruitSettings(member);
}

// --- 면접 날짜·가능 시간·자동 배정 ---

const BlockKey = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:(00|30)$/, "30분 블록 시각이 아닙니다.");
const HM = z.string().regex(/^\d{2}:(00|30)$/);
export const PlanInput = z.object({
  days: z.array(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), from: HM, to: HM })).max(7),
});

async function ensureSetting(cohort: number) {
  const s = await currentSetting(cohort);
  if (!s.saved) {
    const { cohort: _c, saved: _s, purgedAt: _p, interviewDays: _d, interviewerPool: _pl, interviewScript: _sc, interviewMaterials: _m, driveLinks: _dl, questData: _q, aiModel: _am, ...rest } = s;
    await prisma.recruitSetting.create({ data: { cohort, ...rest } });
  }
}

/** 면접 날짜·시간대(HR 팀장·관리자). */
export async function savePlan(body: unknown) {
  const { days } = parseInput(PlanInput, body);
  for (const d of days) if (d.from >= d.to) throw new ApiError("VALIDATION_ERROR", `${d.date}: 끝나는 시각이 시작보다 늦어야 합니다.`);
  const cohort = await recruitCohort();
  await ensureSetting(cohort);
  await prisma.recruitSetting.update({ where: { cohort }, data: { interviewPlan: { days: [...days].sort((a, b) => a.date.localeCompare(b.date)) } } });
  return currentSetting(cohort);
}

export const PoolInput = z.object({
  roles: z.array(z.enum(SCHED_ROLES)).max(4).optional(),
  unavailable: z.array(BlockKey).max(500).optional(),
});
/** 면접관 한 명의 역할(HR 팀장·관리자)과 불가 시간(본인이나 HR 팀장·관리자). */
export async function savePoolEntry(member: MemberWithOpsRoles, memberId: string, body: unknown) {
  const input = parseInput(PoolInput, body);
  const lead = canEditRecruitSettings(member);
  if (input.roles && !lead) throw new ApiError("FORBIDDEN", "면접관 역할은 HR 팀장만 정할 수 있습니다.");
  if (!lead && member.id !== memberId) throw new ApiError("FORBIDDEN", "다른 사람의 가능 시간은 HR 팀장만 바꿀 수 있습니다.");
  return writePool(memberId, input);
}

/** 면접관 한 명의 칸만 바꾼다(동시에 여러 사람이 고쳐도 서로 덮지 않게 JSONB 한 칸만). 권한 확인은 부르는 쪽에서. */
async function writePool(memberId: string, input: { roles?: Pool[string]["roles"]; unavailable?: string[] }) {
  const cohort = await recruitCohort();
  await ensureSetting(cohort);
  const current = ((await currentSetting(cohort)).interviewerPool[memberId] ?? {}) as Pool[string];
  const next = { ...current, ...(input.roles ? { roles: input.roles } : {}), ...(input.unavailable ? { unavailable: [...new Set(input.unavailable)].sort() } : {}) };
  await prisma.$executeRaw`UPDATE hr.recruit_settings SET interviewer_pool = jsonb_set(interviewer_pool, ARRAY[${memberId}], ${JSON.stringify(next)}::jsonb, true), updated_at = now() WHERE cohort = ${cohort}`;
  return currentSetting(cohort);
}

export const AvailabilityInput = z.object({
  items: z
    .array(
      z.object({
        applicantId: z.string().max(40),
        availability: z.array(BlockKey).max(500).nullable().optional(),
        excluded: z.array(z.string().max(40)).max(50).optional(),
      }),
    )
    .max(300),
});
/** 지원자 가능 시간·아는 면접관(여럿 한 번에, HR 팀장·관리자). 안 보낸 칸은 그대로. */
export async function saveAvailability(body: unknown) {
  const { items } = parseInput(AvailabilityInput, body);
  await prisma.$transaction(
    items.map((i) =>
      prisma.recruitApplicant.update({
        where: { id: i.applicantId },
        data: {
          ...(i.availability !== undefined ? { availability: i.availability === null ? Prisma.DbNull : [...new Set(i.availability)].sort() } : {}),
          ...(i.excluded ? { excludedInterviewers: [...new Set(i.excluded)] } : {}),
        },
      }),
    ),
  );
  return { saved: items.length };
}

/** 서울 시각 블록 키 ↔ Date */
export const keyToDate = (key: string) => new Date(`${key}:00+09:00`);
export const dateToKey = (d: Date) => d.toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 16).replace(" ", "T");

/** 아직 일정·면접관이 빈 지원자를 자동 배정한다. apply면 저장, 아니면 미리 보기만. */
export async function autoInterviews(body: unknown) {
  const { apply } = parseInput(z.object({ apply: z.boolean().default(false) }), body);
  const setting = await currentSetting();
  if (!setting.interviewDays.length) throw new ApiError("VALIDATION_ERROR", "면접 날짜·시간대를 먼저 정하세요.");
  const [rows, members] = await Promise.all([
    prisma.recruitApplicant.findMany({
      // decision이 NULL인 지원자도 넣는다(SQL에서 NULL <> 값은 거짓이라 not만 쓰면 빠진다)
      where: { cohort: setting.cohort, OR: [{ decision: null }, { decision: { not: "서류 불합격" } }] },
      select: { id: true, track: true, availability: true, excludedInterviewers: true, interview: true },
    }).then((r) => r),
    interviewerCandidates(),
  ]);
  const poolIds = Object.keys(setting.interviewerPool);
  // 면접관 풀에 사람이 있으면 그 사람들만, 없으면 활동 중인 학회원 모두
  const memberIds = poolIds.length ? members.filter((m) => poolIds.includes(m.id)).map((m) => m.id) : members.map((m) => m.id);
  const result = autoSchedule({
    days: setting.interviewDays,
    pool: setting.interviewerPool,
    members: memberIds,
    applicants: rows.map((r) => ({
      id: r.id,
      track: (r.track as "DA" | "DS" | null) ?? null,
      availability: (r.availability ?? null) as string[] | null,
      excluded: (r.excludedInterviewers ?? []) as string[],
      start: r.interview?.startsAt ? dateToKey(r.interview.startsAt) : null,
      panel: { lead: r.interview?.leadId, da: r.interview?.daId, ds: r.interview?.dsId, staff: r.interview?.staffId },
    })),
  });
  if (apply)
    await prisma.$transaction(
      result.assigned.map((a) => {
        const data = { startsAt: keyToDate(a.start), leadId: a.panel.lead, daId: a.panel.da, dsId: a.panel.ds, staffId: a.panel.staff };
        return prisma.recruitInterview.upsert({ where: { applicantId: a.id }, create: { applicantId: a.id, ...data }, update: data });
      }),
    );
  return result;
}

// --- 면접 대본·자료 ---

const MAX_DOC_BYTES = 20 * 1024 * 1024;

/** 면접 대본 마크다운 저장(HR 팀장·관리자). */
export async function saveScript(body: unknown) {
  const { markdown } = parseInput(z.object({ markdown: z.string().max(200_000) }), body);
  const cohort = await recruitCohort();
  await ensureSetting(cohort);
  await prisma.recruitSetting.update({ where: { cohort }, data: { interviewScript: markdown } });
  return { markdown };
}

/** 파일 올리기: .docx는 대본으로(마크다운으로 바꿔 덮어쓴다), 그 밖의 파일(PDF 등)은 면접 자료로 더한다. */
export async function uploadInterviewDoc(file: File) {
  if (file.size > MAX_DOC_BYTES) throw new ApiError("VALIDATION_ERROR", "20MB가 넘는 파일은 올릴 수 없습니다.");
  const cohort = await recruitCohort();
  await ensureSetting(cohort);
  const bytes = Buffer.from(await file.arrayBuffer());
  if (/\.docx$/i.test(file.name)) {
    const { value } = await mammoth.convertToHtml({ buffer: bytes });
    const markdown = htmlToMarkdown(value);
    await prisma.recruitSetting.update({ where: { cohort }, data: { interviewScript: markdown } });
    return { kind: "script" as const, name: file.name };
  }
  const storage = getStorageAdminClient();
  if (!storage) throw new ApiError("INTERNAL_ERROR", "파일 저장소에 연결하지 못했습니다.");
  const ext = extOf(file.name);
  const path = `${cohort}/materials/${crypto.randomUUID()}${ext ? `.${ext}` : ""}`;
  const contentType = MIME[ext] ?? (file.type || "application/octet-stream");
  await upload(storage, path, bytes, contentType);
  const setting = await currentSetting(cohort);
  const next = [...setting.interviewMaterials, { name: file.name, path, contentType, size: bytes.length }];
  await prisma.recruitSetting.update({ where: { cohort }, data: { interviewMaterials: next } });
  return { kind: "material" as const, name: file.name };
}

export async function removeMaterial(body: unknown) {
  const { path } = parseInput(z.object({ path: z.string().max(300) }), body);
  const cohort = await recruitCohort();
  const setting = await currentSetting(cohort);
  if (!setting.interviewMaterials.some((m) => m.path === path)) throw new ApiError("NOT_FOUND", "없는 자료입니다.");
  await getStorageAdminClient()?.storage.from(RECRUIT_BUCKET).remove([path]);
  await prisma.recruitSetting.update({ where: { cohort }, data: { interviewMaterials: setting.interviewMaterials.filter((m) => m.path !== path) } });
  return { removed: path };
}

/** 퀘스트 데이터 올리기(같은 전형·같은 이름이면 바꾼다). track이 없으면 두 전형 공통. */
export async function uploadQuestData(file: File, track: Track | null) {
  if (file.size > 60 * 1024 * 1024) throw new ApiError("VALIDATION_ERROR", "60MB가 넘는 파일은 올릴 수 없습니다.");
  const cohort = await recruitCohort();
  await ensureSetting(cohort);
  const storage = getStorageAdminClient();
  if (!storage) throw new ApiError("INTERNAL_ERROR", "파일 저장소에 연결하지 못했습니다.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const ext = extOf(file.name);
  const path = `${cohort}/quest-data/${crypto.randomUUID()}${ext ? `.${ext}` : ""}`;
  await upload(storage, path, bytes, MIME[ext] ?? "application/octet-stream");
  const setting = await currentSetting(cohort);
  const old = setting.questData.filter((d) => d.name === file.name && d.track === track);
  if (old.length) await storage.storage.from(RECRUIT_BUCKET).remove(old.map((d) => d.path));
  const next = [...setting.questData.filter((d) => !old.includes(d)), { name: file.name, path, contentType: MIME[ext] ?? "application/octet-stream", size: bytes.length, track }];
  await prisma.recruitSetting.update({ where: { cohort }, data: { questData: next } });
  return { name: file.name };
}

export async function removeQuestData(body: unknown) {
  const { path } = parseInput(z.object({ path: z.string().max(300) }), body);
  const cohort = await recruitCohort();
  const setting = await currentSetting(cohort);
  await getStorageAdminClient()?.storage.from(RECRUIT_BUCKET).remove([path]);
  await prisma.recruitSetting.update({ where: { cohort }, data: { questData: setting.questData.filter((d) => d.path !== path) } });
  return { removed: path };
}

/** 면접 자료 서명 URL(1시간). */
async function signMaterials(list: RecruitAttachment[]) {
  const storage = getStorageAdminClient();
  return Promise.all(
    list.map(async (m) => ({
      name: m.name,
      path: m.path,
      contentType: m.contentType,
      size: m.size,
      url: storage ? ((await storage.storage.from(RECRUIT_BUCKET).createSignedUrl(m.path, SIGNED_URL_SECONDS)).data?.signedUrl ?? null) : null,
    })),
  );
}

// --- 드라이브 연결 ---
// 설정에 드라이브 파일을 붙여 두고 "지금 가져오기"로 읽는다. 서비스 계정(quests.ts driveToken)이 그 파일을 볼 수 있어야 한다
// (그룹 드라이브 HR 폴더에 두거나 서비스 계정에 보기 권한 공유).
//   script: 면접 대본(구글 문서 또는 docx) → 대본 마크다운
//   memberUnavailable: 학회원 "면접 불가 시간" 폼 응답 시트 → 면접관 불가 시간
//   acquaintance: "지원자 지인 체크" 폼 응답 시트 → 지원자별 아는 면접관
//   applicantAvailability: 지원자 가능(또는 불가) 시간 폼 응답 시트 → 지원자 가능 시간

export const DRIVE_LINK_KEYS = ["script", "memberUnavailable", "acquaintance", "applicantAvailability"] as const;
export type DriveLinkKey = (typeof DRIVE_LINK_KEYS)[number];

async function driveMeta(token: string, id: string) {
  const res = await fetch(`${DRIVE}/${id}?fields=id,name,mimeType&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404 || res.status === 403)
    throw new ApiError("VALIDATION_ERROR", "그 파일을 열 수 없습니다. 그룹 드라이브 HR 폴더에 두거나 서비스 계정에 보기 권한을 주세요.");
  if (!res.ok) throw new Error(`drive files.get: HTTP ${res.status}`);
  return (await res.json()) as { id: string; name: string; mimeType: string };
}

/** 파일 내용: 구글 문서는 마크다운, 시트는 CSV(첫 시트), docx는 마크다운으로, csv는 그대로. */
async function driveText(token: string, meta: { id: string; name: string; mimeType: string }): Promise<string> {
  const get = async (url: string) => {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new ApiError("VALIDATION_ERROR", `드라이브에서 받지 못했습니다(HTTP ${res.status}).`);
    return res;
  };
  if (meta.mimeType === "application/vnd.google-apps.document")
    return (await get(`${DRIVE}/${meta.id}/export?mimeType=text/markdown`)).text();
  if (meta.mimeType === "application/vnd.google-apps.spreadsheet") return (await get(`${DRIVE}/${meta.id}/export?mimeType=text/csv`)).text();
  const bytes = Buffer.from(await (await get(`${DRIVE}/${meta.id}?alt=media&supportsAllDrives=true`)).arrayBuffer());
  if (/\.docx$/i.test(meta.name)) return htmlToMarkdown((await mammoth.convertToHtml({ buffer: bytes })).value);
  if (/\.(csv|txt|md)$/i.test(meta.name)) return bytes.toString("utf8");
  throw new ApiError("VALIDATION_ERROR", "구글 문서·구글 시트·docx·csv만 읽을 수 있습니다(엑셀 파일은 구글 시트로 여세요).");
}

export const DriveLinkInput = z.object({ key: z.enum(DRIVE_LINK_KEYS), url: z.string().max(500).nullable() });

/** 드라이브 파일 붙이기/떼기(HR 팀장·관리자). 붙일 때 열리는지 확인한다. */
export async function saveDriveLink(body: unknown) {
  const { key, url } = parseInput(DriveLinkInput, body);
  const cohort = await recruitCohort();
  await ensureSetting(cohort);
  const links = { ...(await currentSetting(cohort)).driveLinks };
  if (!url) delete links[key];
  else {
    const id = driveFileId(url);
    if (!id) throw new ApiError("VALIDATION_ERROR", "드라이브 파일 링크가 아닙니다.");
    const meta = await driveMeta(await driveToken(), id);
    links[key] = { id: meta.id, name: meta.name };
  }
  await prisma.recruitSetting.update({ where: { cohort }, data: { driveLinks: links } });
  return links;
}

/** 붙여 둔 드라이브 파일을 지금 읽어 넣는다. 무엇을 넣었고 누구를 못 찾았는지 돌려준다. */
export async function syncDriveLink(body: unknown) {
  const { key } = parseInput(z.object({ key: z.enum(DRIVE_LINK_KEYS) }), body);
  const cohort = await recruitCohort();
  const setting = await currentSetting(cohort);
  const link = setting.driveLinks[key];
  if (!link) throw new ApiError("VALIDATION_ERROR", "먼저 드라이브 파일을 붙이세요.");
  const token = await driveToken();
  const text = await driveText(token, await driveMeta(token, link.id));
  const summary: { updated: number; unmatched: string[] } = { updated: 0, unmatched: [] };

  if (key === "script") {
    await prisma.recruitSetting.update({ where: { cohort }, data: { interviewScript: text } });
    summary.updated = 1;
  } else {
    if (key !== "acquaintance" && !setting.interviewDays.length) throw new ApiError("VALIDATION_ERROR", "면접 날짜·시간대를 먼저 정하세요(그 날짜로 시트를 읽습니다).");
    const rows = parseCsv(text);
    const applicants = await prisma.recruitApplicant.findMany({ where: { cohort }, select: { id: true, name: true, email: true, excludedInterviewers: true } });
    const members = (await interviewerCandidates()).map((m) => ({ ...m, name: m.displayName }));
    if (key === "memberUnavailable") {
      const grid = parseTimeGrid(rows, setting.interviewDays);
      if (!grid.timeColumns) throw new ApiError("VALIDATION_ERROR", "날짜·시각이 적힌 열(예: \"9월 5일 … [10시]\")을 찾지 못했습니다. 면접 날짜와 시트의 날짜가 맞는지 보세요.");
      const all = allBlocks(setting.interviewDays);
      for (const r of grid.rows) {
        const m = matchPerson(r.cells, members);
        if (!m) {
          summary.unmatched.push(r.cells.filter(Boolean).slice(1, 2).join("") || r.cells.join(" ").slice(0, 30));
          continue;
        }
        // '가능'을 묻는 폼이면 가능하지 않은 칸이 불가
        const unavailable = r.unavailable.length || !r.available.length ? r.unavailable : all.filter((b) => !r.available.includes(b));
        await writePool(m.id, { unavailable });
        summary.updated += 1;
      }
    } else if (key === "applicantAvailability") {
      const grid = parseTimeGrid(rows, setting.interviewDays);
      if (!grid.timeColumns) throw new ApiError("VALIDATION_ERROR", "날짜·시각이 적힌 열을 찾지 못했습니다. 면접 날짜와 시트의 날짜가 맞는지 보세요.");
      const all = allBlocks(setting.interviewDays);
      const items = [];
      for (const r of grid.rows) {
        const a = matchPerson(r.cells, applicants);
        if (!a) {
          summary.unmatched.push(r.cells.filter(Boolean).slice(1, 3).join(" ") || "?");
          continue;
        }
        items.push({ applicantId: a.id, availability: r.available.length ? r.available : all.filter((b) => !r.unavailable.includes(b)) });
      }
      await saveAvailability({ items });
      summary.updated = items.length;
    } else {
      // 지인: 줄마다 학회원 한 명 + 아는 지원자 이름들 → 지원자 쪽에 면접관 제외로
      const add = new Map<string, Set<string>>();
      for (const r of parseAcquaintance(rows)) {
        const m = matchPerson(r.cells, members);
        if (!m) {
          summary.unmatched.push(r.cells[1] ?? "?");
          continue;
        }
        for (const n of r.names) {
          const a = applicants.find((x) => x.name === n);
          if (a) add.set(a.id, new Set([...(add.get(a.id) ?? []), m.id]));
        }
      }
      const items = [...add].map(([applicantId, ids]) => {
        const before = (applicants.find((a) => a.id === applicantId)?.excludedInterviewers ?? []) as string[];
        return { applicantId, excluded: [...new Set([...before, ...ids])] };
      });
      await saveAvailability({ items });
      summary.updated = items.length;
    }
  }
  const links = { ...setting.driveLinks, [key]: { ...link, syncedAt: new Date().toISOString() } };
  await prisma.recruitSetting.update({ where: { cohort }, data: { driveLinks: links } });
  return summary;
}

// --- 내 할 일(알림 배지) ---

/** 내 담당인데 아직 안 한 것: 배정된 서류 문제를 다 매기지 않은 지원자 수, 오늘(서울) 내 면접인데 면접 점수를 안 낸 지원자 수. */
export async function recruitTodo(member: MemberWithOpsRoles) {
  if (member.role === "alumni") return { document: 0, interviewToday: 0 };
  const setting = await currentSetting();
  const mine = setting.documentCriteria.filter((c) => setting.documentAssignments[c.id]?.includes(member.id));
  const today = dateToKey(new Date()).slice(0, 10);
  const from = keyToDate(`${today}T00:00`);
  const to = new Date(from.getTime() + 86_400_000);
  const rows = await prisma.recruitApplicant.findMany({
    where: { cohort: setting.cohort, OR: [{ decision: null }, { decision: { not: "서류 불합격" } }] },
    select: {
      track: true,
      scores: { where: { graderId: member.id }, select: { stage: true, scores: true } },
      interview: { select: { startsAt: true, leadId: true, daId: true, dsId: true, staffId: true } },
    },
  });
  let document = 0;
  let interviewToday = 0;
  for (const r of rows) {
    const need = criteriaFor(mine, r.track);
    const done = (r.scores.find((s) => s.stage === "서류")?.scores ?? {}) as Record<string, unknown>;
    if (need.some((c) => typeof done[c.id] !== "number")) document += 1;
    const iv = r.interview;
    if (iv?.startsAt && iv.startsAt >= from && iv.startsAt < to && [iv.leadId, iv.daId, iv.dsId, iv.staffId].includes(member.id) && !r.scores.some((s) => s.stage === "면접"))
      interviewToday += 1;
  }
  return { document, interviewToday };
}

/** 가채점 모델(HR 팀장·관리자). Vertex AI Gemini 모델 이름만. */
export async function saveAiModel(body: unknown) {
  const { model } = parseInput(z.object({ model: z.string().trim().max(60).regex(/^(gemini-[\w.-]+)?$/, "Gemini 모델 이름이 아닙니다.") }), body);
  const cohort = await recruitCohort();
  await ensureSetting(cohort);
  await prisma.recruitSetting.update({ where: { cohort }, data: { aiModel: model } });
  return { model };
}

// --- 목록·상세 ---

export async function board(member: MemberWithOpsRoles, cohort?: number) {
  const [setting, cohorts] = await Promise.all([
    currentSetting(cohort),
    prisma.recruitSetting.findMany({ select: { cohort: true }, orderBy: { cohort: "desc" } }),
  ]);
  const canEdit = canEditRecruit(member);
  const canEditSettings = canEditRecruitSettings(member);
  const rows = await prisma.recruitApplicant.findMany({
    where: { cohort: setting.cohort },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      track: true,
      decision: true,
      availability: true,
      excludedInterviewers: true,
      aiDraft: true,
      createdAt: true,
      mails: { select: { receivedAt: true, attachments: true }, orderBy: { receivedAt: "desc" } },
      scores: { select: { stage: true, scores: true, graderId: true, verdict: true } },
      interview: { select: { startsAt: true, leadId: true, daId: true, dsId: true, staffId: true } },
    },
  });
  // 면접 보정: 지원자마다 면접관별 100점 환산 점수를 모아 면접관 치우침을 잰다
  const interviewPercents = rows.flatMap((row) =>
    row.scores
      .filter((s) => s.stage === "면접")
      .map((s) => ({ applicantId: row.id, graderId: s.graderId, percent: percent(s.scores, criteriaFor(setting.interviewCriteria, row.track)) }))
      .filter((r): r is GraderPercent => r.percent !== null),
  );
  const calibration = calibrateInterviews(interviewPercents);
  const applicants = rows.map((row) => {
    const document = row.scores.filter((s) => s.stage === "서류");
    const mine = (document.find((s) => s.graderId === member.id)?.scores ?? {}) as Record<string, number>;
    // 항목별로 누가 매겼는지 — 문제별 진행·채점한 사람 사진용
    const gradedBy: Record<string, string[]> = {};
    for (const s of document)
      for (const [k, v] of Object.entries((s.scores ?? {}) as Record<string, unknown>)) if (typeof v === "number") (gradedBy[k] ??= []).push(s.graderId);
    const counts = Object.fromEntries(Object.entries(gradedBy).map(([k, v]) => [k, v.length]));
    const summary = summarize(row.scores, setting, row.track);
    const cal = calibration.scores.get(row.id);
    const interview = { ...summary.interview, raw: cal?.raw ?? null, average: cal ? cal.calibrated : null };
    const dw = setting.documentWeight;
    const iw = setting.interviewWeight;
    const ready = (dw === 0 || summary.document.average !== null) && (iw === 0 || interview.average !== null) && dw + iw > 0;
    const final = ready ? ((summary.document.average ?? 0) * dw + (interview.average ?? 0) * iw) / (dw + iw) : null;
    // 면접관 의견: 면접관이 정해졌으면 Lead·DA·DS·Staff 순서로, 아니면 면접 점수를 낸 사람 순서로
    const verdictOf = (id: string | null) => (id ? (row.scores.find((s) => s.stage === "면접" && s.graderId === id)?.verdict ?? null) : null);
    const panel = row.interview ? INTERVIEW_ROLES.map((r) => ({ role: r, graderId: row.interview![ROLE_FIELD[r]] })) : [];
    const verdicts = panel.some((p) => p.graderId)
      ? panel.map((p) => ({ ...p, verdict: verdictOf(p.graderId) }))
      : row.scores.filter((s) => s.stage === "면접").map((s) => ({ role: null, graderId: s.graderId, verdict: s.verdict }));
    return {
    id: row.id,
    name: row.name,
    email: row.email,
    track: row.track,
    lastMailAt: row.mails[0]?.receivedAt ?? row.createdAt,
    mailCount: row.mails.length,
    fileCount: row.mails.reduce((sum, m) => sum + ((m.attachments as RecruitAttachment[]) ?? []).length, 0),
    myStages: STAGES.filter((stage) => row.scores.some((s) => s.stage === stage && s.graderId === member.id)),
    myDocumentScores: mine,
    schedule: row.interview,
    documentCounts: counts,
    documentGraders: gradedBy,
    decision: row.decision,
    availability: (row.availability ?? null) as string[] | null,
    excluded: (row.excludedInterviewers ?? []) as string[],
    ai: row.aiDraft ?? null,
    verdicts,
    document: summary.document,
    interview,
    final,
    };
  });
  const all = [...new Set([await recruitCohort(), ...cohorts.map((c) => c.cohort)])].sort((a, b) => b - a);
  const [graders, interviewers] = await Promise.all([canEdit ? graderCandidates() : [], interviewerCandidates()]);
  const bias = [...calibration.bias].map(([id, b]) => ({ id, bias: b.bias, n: b.n }));
  const [materials, todo, questData, forms] = await Promise.all([
    signMaterials(setting.interviewMaterials),
    recruitTodo(member),
    signMaterials(setting.questData).then((list) => list.map((d, i) => ({ ...d, track: setting.questData[i]!.track }))),
    formStatus(setting.cohort),
  ]);
  return { setting, cohorts: all, applicants, canEdit, canEditSettings, canPurge: canPurgeRecruit(member), graders, interviewers, interviewerBias: bias, materials, questData, todo, forms, me: member.id };
}

export async function applicantDetail(member: MemberWithOpsRoles, id: string) {
  const row = await prisma.recruitApplicant.findUnique({
    where: { id },
    include: {
      mails: { orderBy: { receivedAt: "asc" } },
      scores: { include: { grader: { select: { id: true, displayName: true } } }, orderBy: { updatedAt: "asc" } },
    },
  });
  if (!row) throw new ApiError("NOT_FOUND", "지원자를 찾을 수 없습니다.");
  const storage = getStorageAdminClient();
  const mails = await Promise.all(
    row.mails.map(async (mail) => ({
      messageId: mail.messageId,
      receivedAt: mail.receivedAt,
      subject: mail.subject,
      body: mail.body,
      attachments: await Promise.all(
        ((mail.attachments ?? []) as RecruitAttachment[]).map(async (file) => {
          const signed = storage ? await storage.storage.from(RECRUIT_BUCKET).createSignedUrl(file.path, SIGNED_URL_SECONDS) : null;
          return { name: file.name, contentType: file.contentType, size: file.size, url: signed?.data?.signedUrl ?? null, from: file.from };
        }),
      ),
    })),
  );
  return {
    id: row.id,
    cohort: row.cohort,
    name: row.name,
    email: row.email,
    track: row.track,
    mails,
    scores: row.scores.map((s) => ({
      stage: s.stage as Stage,
      graderId: s.grader.id,
      graderName: s.grader.displayName,
      scores: s.scores as Record<string, number>,
      comment: s.comment,
      verdict: s.verdict,
      updatedAt: s.updatedAt,
      mine: s.grader.id === member.id,
    })),
  };
}

// scores는 보낸 항목만 바꾼다(null이면 지운다). 문제별로 나눠 채점하므로 한 번에 한 항목만 보내기도 한다.
// comment를 안 보내면 원래 코멘트를 둔다.
export const ScoreInput = z.object({
  stage: z.enum(STAGES),
  scores: z.record(z.string().max(40), z.number().min(0).max(1000).nullable()),
  comment: z.string().max(5000).optional(),
  /** 면접 최종 의견. 안 보내면 그대로, null이면 지운다 */
  verdict: z.enum(VERDICTS).nullable().optional(),
});

export async function saveScore(member: MemberWithOpsRoles, applicantId: string, body: unknown) {
  const input = parseInput(ScoreInput, body);
  const applicant = await prisma.recruitApplicant.findUnique({ where: { id: applicantId }, select: { cohort: true, track: true, interview: { select: { leadId: true, daId: true, dsId: true, staffId: true } } } });
  if (!applicant) throw new ApiError("NOT_FOUND", "지원자를 찾을 수 없습니다.");
  const setting = await currentSetting(applicant.cohort);
  const criteria = criteriaFor(input.stage === "서류" ? setting.documentCriteria : setting.interviewCriteria, applicant.track);
  for (const c of criteria)
    if ((input.scores[c.id] ?? 0) > c.max) throw new ApiError("VALIDATION_ERROR", `${c.name}은(는) ${c.max}점까지입니다.`);
  const known = new Set(criteria.map((c) => c.id));
  if (input.stage === "면접" && !canScoreInterview(member, applicant.interview))
    throw new ApiError("FORBIDDEN", "이 지원자의 면접관(Lead·DA·DS·Staff)과 HR 팀장만 면접 점수를 매길 수 있습니다.");
  if (input.stage === "서류")
    for (const id of Object.keys(input.scores))
      if (known.has(id) && !canScoreCriterion(member, setting, id))
        throw new ApiError("FORBIDDEN", `${criteria.find((c) => c.id === id)?.name ?? id}은(는) 배정된 채점자만 매길 수 있습니다.`);
  const where = { applicantId_stage_graderId: { applicantId, stage: input.stage, graderId: member.id } };
  const existing = await prisma.recruitScore.findUnique({ where, select: { scores: true, comment: true, verdict: true } });
  const scores = { ...((existing?.scores ?? {}) as Record<string, number>) };
  for (const [key, value] of Object.entries(input.scores)) {
    if (!known.has(key)) continue;
    if (value === null) delete scores[key];
    else scores[key] = value;
  }
  const comment = input.comment ?? existing?.comment ?? "";
  const verdict = input.stage === "면접" ? (input.verdict === undefined ? (existing?.verdict ?? null) : input.verdict) : null;
  await prisma.recruitScore.upsert({
    where,
    create: { applicantId, stage: input.stage, graderId: member.id, scores, comment, verdict },
    update: { scores, comment, verdict },
  });
  return applicantDetail(member, applicantId);
}

// --- 기록 전체 삭제 ---

export const PurgeInput = z.object({ cohort: z.number().int().min(1).max(999) });

/** 그 기수의 지원자·메일·첨부(버킷 파일)·점수·면접 일정·결정을 모두 지운다. 평가 항목·비중 설정은 남기고 삭제 시각을 적는다. */
export async function purgeCohort(body: unknown) {
  const { cohort } = parseInput(PurgeInput, body);
  const mails = await prisma.recruitMail.findMany({ where: { applicant: { cohort } }, select: { attachments: true } });
  const formFiles = await prisma.recruitFormFile.findMany({ where: { form: { cohort } }, select: { path: true } });
  // 제출한 지원서의 파일은 recruit_mails와 지원서 양쪽에 있다
  const paths = [...new Set([...mails.flatMap((m) => ((m.attachments ?? []) as RecruitAttachment[]).map((a) => a.path)), ...formFiles.map((f) => f.path)])];
  const storage = getStorageAdminClient();
  if (paths.length && !storage) throw new ApiError("INTERNAL_ERROR", "파일 저장소에 연결하지 못해 지우지 않았습니다. 잠시 후 다시 시도하세요.");
  for (let i = 0; i < paths.length; i += 100) {
    const { error } = await storage!.storage.from(RECRUIT_BUCKET).remove(paths.slice(i, i + 100));
    if (error) throw new Error(`첨부 파일 삭제 실패: ${error.message}`);
  }
  const now = new Date();
  const [{ count }] = await prisma.$transaction([
    // 메일·점수·면접 일정은 지원자에 딸려(onDelete: Cascade) 같이 지워진다
    prisma.recruitApplicant.deleteMany({ where: { cohort } }),
    // 온라인 지원서도(작성 중인 것 포함). 파일 목록·세션은 딸려 지워진다
    prisma.recruitForm.deleteMany({ where: { cohort } }),
    prisma.recruitFormCode.deleteMany({}),
    prisma.recruitSetting.upsert({
      where: { cohort },
      create: { cohort, purgedAt: now },
      update: { purgedAt: now },
    }),
  ]);
  return { applicants: count, files: paths.length };
}

// --- 메일 모으기 ---

type FilePart = { name: string; contentType: string; attachmentId?: string; data?: string };
function fileParts(part: GmailPart, out: FilePart[] = []): FilePart[] {
  if (part.filename && (part.body?.attachmentId || part.body?.data))
    out.push({ name: part.filename, contentType: part.mimeType ?? "application/octet-stream", attachmentId: part.body.attachmentId, data: part.body.data });
  part.parts?.forEach((child) => fileParts(child, out));
  return out;
}

/** "홍길동 <a@b.com>" → 홍길동. 서울대 메일의 "\u00ad홍길동 / 학생 / 산업공학과"도 홍길동. 이름이 없으면 주소 앞부분. */
export function senderName(from: string) {
  const name = from.replace(/<[^>]*>/, "").replace(/\u00ad/g, "").replace(/^["'\s]+|["'\s]+$/g, "").split(" / ")[0]!.trim();
  return name && !name.includes("@") ? name : emailOf(from).split("@")[0]!;
}

/** 전형: 제목·첨부 이름·본문에서 "_DA_", "[GH19기_DS_…]", "DA 전형" 같은 표시를 찾는다. 못 찾으면 null. */
export function trackOf(...texts: string[]): Track | null {
  for (const text of texts) {
    const hit = /(?:^|[^A-Za-z])(DA|DS)(?=[^A-Za-z]|$)/.exec(text);
    if (hit) return hit[1] as Track;
  }
  return null;
}

const extOf = (name: string) => (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1] ?? "").toLowerCase();
const isZip = (name: string, contentType: string) => extOf(name) === "zip" || /zip/i.test(contentType);
// 서명 URL로 열 때 브라우저가 바로 보여 주도록 확장자로 형식을 정한다(zip 안 파일은 형식 정보가 없다).
const MIME: Record<string, string> = {
  pdf: "application/pdf",
  ipynb: "application/x-ipynb+json",
  py: "text/x-python",
  csv: "text/csv",
  txt: "text/plain",
  md: "text/markdown",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  hwp: "application/x-hwp",
  zip: "application/zip",
};
const MAX_ZIP_FILES = 50;
// 맥 압축의 덧붙이 파일, 주피터 자동 저장본은 버린다.
const JUNK = /(^|\/)(__MACOSX|\.ipynb_checkpoints)\/|(^|\/)(\.DS_Store|\._[^/]*)$/;

// zip 파일 이름: UTF-8 표시가 없으면 윈도우 압축(CP949)일 수 있다. UTF-8로 안 읽히면 CP949로.
function decodeZipName(bytes: string[] | Uint8Array | Buffer) {
  if (Array.isArray(bytes)) return bytes.join("");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("euc-kr").decode(bytes);
  }
}

/** zip을 풀어 파일 목록으로. 폴더·찌꺼기는 빼고, 모두 한 폴더 안에 있으면 그 폴더 이름은 뗀다. 너무 큰 파일은 건너뛴다. */
export async function unzipFiles(bytes: Buffer): Promise<{ name: string; bytes: Buffer }[]> {
  const zip = await JSZip.loadAsync(bytes, { decodeFileName: decodeZipName });
  const entries = Object.values(zip.files).filter((e) => !e.dir && !JUNK.test(e.name)).slice(0, MAX_ZIP_FILES);
  const names = entries.map((e) => e.name.normalize("NFC"));
  const top = names[0]?.split("/")[0];
  const strip = names.length > 0 && names.every((n) => n.includes("/") && n.split("/")[0] === top);
  const out: { name: string; bytes: Buffer }[] = [];
  for (const [i, entry] of entries.entries()) {
    const data = await entry.async("nodebuffer");
    if (data.length > MAX_ATTACHMENT_BYTES) continue;
    out.push({ name: strip ? names[i]!.slice(top!.length + 1) : names[i]!, bytes: data });
  }
  return out;
}

type Storage = NonNullable<ReturnType<typeof getStorageAdminClient>>;
async function upload(storage: Storage, path: string, bytes: Buffer, contentType: string) {
  const { error } = await storage.storage.from(RECRUIT_BUCKET).upload(path, bytes, { contentType, upsert: true });
  if (error) throw new Error(`첨부 저장 실패(${path}): ${error.message}`);
}

/** zip 첨부를 풀어 안의 파일을 따로 올리고 목록으로 돌려준다(zip 자체는 이미 올라가 있다). 못 풀면 빈 목록. */
async function expandZip(storage: Storage, zipFile: RecruitAttachment, bytes: Buffer): Promise<RecruitAttachment[]> {
  let files: { name: string; bytes: Buffer }[];
  try {
    files = await unzipFiles(bytes);
  } catch {
    return [];
  }
  const out: RecruitAttachment[] = [];
  for (const [j, file] of files.entries()) {
    const ext = extOf(file.name);
    const path = `${zipFile.path.replace(/\.[^./]*$/, "")}/${j}${ext ? `.${ext}` : ""}`;
    const contentType = MIME[ext] ?? "application/octet-stream";
    await upload(storage, path, file.bytes, contentType);
    out.push({ name: file.name, path, contentType, size: file.bytes.length, from: zipFile.name });
  }
  return out;
}

/** 이 기능 전에 받아 둔 zip도 푼다: zip은 있는데 거기서 푼 파일이 없는 메일. */
async function expandStoredZips(storage: Storage, cohort: number) {
  const mails = await prisma.recruitMail.findMany({ where: { applicant: { cohort } }, select: { messageId: true, attachments: true } });
  for (const mail of mails) {
    const files = (mail.attachments ?? []) as RecruitAttachment[];
    const pending = files.filter((f) => !f.from && isZip(f.name, f.contentType) && !files.some((x) => x.from === f.name));
    if (!pending.length) continue;
    const added: RecruitAttachment[] = [];
    for (const zipFile of pending) {
      const { data } = await storage.storage.from(RECRUIT_BUCKET).download(zipFile.path);
      if (data) added.push(...(await expandZip(storage, zipFile, Buffer.from(await data.arrayBuffer()))));
    }
    if (added.length) await prisma.recruitMail.update({ where: { messageId: mail.messageId }, data: { attachments: [...files, ...added] } });
  }
}

/** 한 번 실행: 모집 기수(운영 기수 + 1)로 새 지원 메일을 가져온다. */
export async function syncRecruitMail() {
  const user = process.env.MAIL_TRIAGE_USER?.trim();
  if (!user) return { skipped: "MAIL_TRIAGE_USER not set" };
  const setting = await currentSetting();
  const storage = getStorageAdminClient();
  if (!storage) return { skipped: "storage not configured" };
  await storage.storage.createBucket(RECRUIT_BUCKET, { public: false }).then(({ error }) => {
    if (error && !/already exists|duplicate/i.test(error.message)) throw error;
  });

  await expandStoredZips(storage, setting.cohort);

  // 온라인 지원서("form:…")는 메일이 아니라 시각 기준에서 뺀다 — 메일 수집이 밀렸을 때 그 사이 메일을 건너뛰지 않게.
  const last = await prisma.recruitMail.findFirst({ where: { NOT: { messageId: { startsWith: "form:" } } }, orderBy: { receivedAt: "desc" }, select: { receivedAt: true } });
  const since = Math.max(
    last ? last.receivedAt.getTime() - OVERLAP_MS : Date.now() - FIRST_LOOKBACK_MS,
    // 기록을 지웠으면 그 뒤에 온 메일만 본다
    setting.purgedAt?.getTime() ?? 0,
  );
  const to = RECRUIT_ADDRESS;
  const ids = await listInboxSince(user, Math.floor(since / 1000), 100, "anywhere", `{to:${to} cc:${to} deliveredto:${to}}`);
  const seen = new Set((await prisma.recruitMail.findMany({ where: { messageId: { in: ids } }, select: { messageId: true } })).map((m) => m.messageId));
  let added = 0;
  for (const id of ids.filter((id) => !seen.has(id))) {
    const message = await getMessage(user, id);
    const mail = parseMessage(message);
    // 기록을 지운 뒤에는 그 전에 받은 지원 메일을 다시 가져오지 않는다
    if (setting.purgedAt && mail.receivedAt <= setting.purgedAt) continue;
    const email = emailOf(mail.from);
    // 우리가 보낸 안내·회신은 지원자가 아니다.
    if (!email || email.endsWith("@ghsnu.com")) continue;
    const attachments: RecruitAttachment[] = [];
    for (const [index, file] of fileParts(message.payload).entries()) {
      const bytes = file.attachmentId ? await getAttachment(user, id, file.attachmentId) : Buffer.from(file.data ?? "", "base64url");
      if (bytes.length > MAX_ATTACHMENT_BYTES) continue;
      // 경로는 ASCII로(Storage 키 제한). 원래 이름은 name에 둔다.
      const path = `${setting.cohort}/${id}/${index}${extOf(file.name) ? `.${extOf(file.name)}` : ""}`;
      await upload(storage, path, bytes, file.contentType);
      const stored = { name: file.name, path, contentType: file.contentType, size: bytes.length };
      attachments.push(stored);
      // 지원서·퀘스트는 zip 하나로 온다 — 풀어서 파일마다 따로 볼 수 있게
      if (isZip(file.name, file.contentType)) attachments.push(...(await expandZip(storage, stored, bytes)));
    }
    const track = trackOf(mail.subject, ...attachments.map((a) => a.name), mail.text);
    const applicant = await prisma.recruitApplicant.upsert({
      where: { cohort_email: { cohort: setting.cohort, email } },
      create: { cohort: setting.cohort, email, name: senderName(mail.from), track },
      // 다시 낸 메일에 전형이 보이면 그걸로(전형을 바꿔 다시 내는 경우)
      update: track ? { track } : {},
      select: { id: true },
    });
    await prisma.recruitMail.create({
      data: { messageId: id, applicantId: applicant.id, receivedAt: mail.receivedAt, subject: mail.subject.slice(0, 500), body: mail.text.slice(0, 50_000), attachments },
    });
    added += 1;
  }
  return { checked: ids.length, added };
}
