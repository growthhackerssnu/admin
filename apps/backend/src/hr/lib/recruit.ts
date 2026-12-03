import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { hasOpsRole, type MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { loadOperatingCohort } from "@/pr/site";
import { getAttachment, getMessage, listInboxSince, type GmailPart } from "@/dh/lib/mailTriage/gmail";
import { emailOf, parseMessage } from "@/dh/lib/mailTriage/parse";
import { ApiError } from "./errors";
import { getStorageAdminClient } from "./profileImage";
import { canEditQuests, parseInput } from "./questDrafts";
import { requireQuestAccess } from "./quests";

// 지원자 검토(/hr/recruit). 지원자는 recruit@ghsnu.com으로 지원서·퀘스트를 메일로 보내고, 그 메일이 admin@ghsnu.com으로
// 자동 전달된다. 서버가 10분마다 admin@ 메일함에서 recruit@ 앞 메일을 찾아 보낸 주소별로 지원자를 묶는다(syncRecruitMail).
// 지원 기간이 끝나면 메일함을 지우므로, 본문은 DB에, 첨부는 비공개 버킷 hr-recruit-files에 바로 복사한다.
// 보기는 퀘스트 보관함과 같은 사람(admin·acting), 채점은 admin과 HR팀(canEditQuests), 설정은 admin과 HR 팀장.

export const RECRUIT_BUCKET = "hr-recruit-files";
export const STAGES = ["서류", "면접"] as const;
export type Stage = (typeof STAGES)[number];
export type Criterion = { id: string; name: string; max: number };
export type RecruitAttachment = { name: string; path: string; contentType: string; size: number };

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
export function requireRecruitEditor(member: MemberWithOpsRoles) {
  requireRecruitAccess(member);
  if (!canEditRecruit(member)) throw new ApiError("FORBIDDEN", "채점과 설정은 관리자와 HR팀만 할 수 있습니다.");
}

// --- 점수 계산 ---

type ScoreRow = { stage: string; scores: unknown };

/** 채점자 한 명의 점수를 100점 만점으로. 설정의 항목만 센다(지운 항목 점수는 버린다). 항목이 없거나 하나도 안 매겼으면 null. */
export function percent(scores: unknown, criteria: Criterion[]): number | null {
  const values = (scores ?? {}) as Record<string, unknown>;
  const rated = criteria.filter((c) => typeof values[c.id] === "number");
  const max = criteria.reduce((sum, c) => sum + c.max, 0);
  if (!rated.length || max <= 0) return null;
  return (rated.reduce((sum, c) => sum + Math.min(values[c.id] as number, c.max), 0) / max) * 100;
}

/** 단계별 채점자 평균과 비중을 곱한 최종 점수. 최종은 두 단계 점수가 다 있을 때만(비중이 0인 단계는 없어도 된다). */
export function summarize(rows: ScoreRow[], setting: SettingView) {
  const stage = (name: Stage) => {
    const criteria = name === "서류" ? setting.documentCriteria : setting.interviewCriteria;
    const values = rows.filter((r) => r.stage === name).map((r) => percent(r.scores, criteria)).filter((v): v is number => v !== null);
    return { average: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null, graders: values.length };
  };
  const document = stage("서류");
  const interview = stage("면접");
  const dw = setting.documentWeight;
  const iw = setting.interviewWeight;
  const ready = (dw === 0 || document.average !== null) && (iw === 0 || interview.average !== null) && dw + iw > 0;
  const final = ready ? ((document.average ?? 0) * dw + (interview.average ?? 0) * iw) / (dw + iw) : null;
  return { document, interview, final };
}

// --- 설정 ---

// 모집하는 기수는 운영 기수 + 1(운영 기수는 홈페이지와 같은 기준, pr/site.ts loadOperatingCohort).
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
};

const CriterionInput = z.object({
  id: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1, "항목 이름을 입력하세요.").max(100),
  max: z.number().int().min(1).max(1000),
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
});

/** 그 기수(기본: 모집 기수) 설정. 저장한 적이 없으면 기본값. */
export async function currentSetting(cohort?: number): Promise<SettingView> {
  const target = cohort ?? (await recruitCohort());
  const row = await prisma.recruitSetting.findUnique({ where: { cohort: target } });
  return row
    ? toView(row)
    : toView(
        { cohort: target, documentWeight: 50, interviewWeight: 50, interviewCount: null, scorePassCount: null, totalSelect: null, documentCriteria: [], interviewCriteria: [] },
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
      createdAt: true,
      mails: { select: { receivedAt: true, attachments: true }, orderBy: { receivedAt: "desc" } },
      scores: { select: { stage: true, scores: true, graderId: true } },
    },
  });
  const applicants = rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    lastMailAt: row.mails[0]?.receivedAt ?? row.createdAt,
    mailCount: row.mails.length,
    fileCount: row.mails.reduce((sum, m) => sum + ((m.attachments as RecruitAttachment[]) ?? []).length, 0),
    myStages: STAGES.filter((stage) => row.scores.some((s) => s.stage === stage && s.graderId === member.id)),
    ...summarize(row.scores, setting),
  }));
  const all = [...new Set([await recruitCohort(), ...cohorts.map((c) => c.cohort)])].sort((a, b) => b - a);
  return { setting, cohorts: all, applicants, canEdit, canEditSettings };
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
          return { name: file.name, contentType: file.contentType, size: file.size, url: signed?.data?.signedUrl ?? null };
        }),
      ),
    })),
  );
  return {
    id: row.id,
    cohort: row.cohort,
    name: row.name,
    email: row.email,
    mails,
    scores: row.scores.map((s) => ({
      stage: s.stage as Stage,
      graderId: s.grader.id,
      graderName: s.grader.displayName,
      scores: s.scores as Record<string, number>,
      comment: s.comment,
      updatedAt: s.updatedAt,
      mine: s.grader.id === member.id,
    })),
  };
}

export const ScoreInput = z.object({
  stage: z.enum(STAGES),
  scores: z.record(z.string().max(40), z.number().min(0).max(1000)),
  comment: z.string().max(5000).default(""),
});

export async function saveScore(member: MemberWithOpsRoles, applicantId: string, body: unknown) {
  const input = parseInput(ScoreInput, body);
  const applicant = await prisma.recruitApplicant.findUnique({ where: { id: applicantId }, select: { cohort: true } });
  if (!applicant) throw new ApiError("NOT_FOUND", "지원자를 찾을 수 없습니다.");
  const setting = await currentSetting(applicant.cohort);
  const criteria = input.stage === "서류" ? setting.documentCriteria : setting.interviewCriteria;
  for (const c of criteria)
    if ((input.scores[c.id] ?? 0) > c.max) throw new ApiError("VALIDATION_ERROR", `${c.name}은(는) ${c.max}점까지입니다.`);
  const known = new Set(criteria.map((c) => c.id));
  const scores = Object.fromEntries(Object.entries(input.scores).filter(([key]) => known.has(key)));
  const where = { applicantId_stage_graderId: { applicantId, stage: input.stage, graderId: member.id } };
  await prisma.recruitScore.upsert({
    where,
    create: { applicantId, stage: input.stage, graderId: member.id, scores, comment: input.comment },
    update: { scores, comment: input.comment },
  });
  return applicantDetail(member, applicantId);
}

// --- 메일 모으기 ---

type FilePart = { name: string; contentType: string; attachmentId?: string; data?: string };
function fileParts(part: GmailPart, out: FilePart[] = []): FilePart[] {
  if (part.filename && (part.body?.attachmentId || part.body?.data))
    out.push({ name: part.filename, contentType: part.mimeType ?? "application/octet-stream", attachmentId: part.body.attachmentId, data: part.body.data });
  part.parts?.forEach((child) => fileParts(child, out));
  return out;
}

/** "홍길동 <a@b.com>" → 홍길동. 이름이 없으면 주소 앞부분. */
export function senderName(from: string) {
  const name = from.replace(/<[^>]*>/, "").replace(/^["'\s]+|["'\s]+$/g, "").trim();
  return name && !name.includes("@") ? name : emailOf(from).split("@")[0]!;
}

const extOf = (name: string) => (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1] ?? "").toLowerCase();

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

  const last = await prisma.recruitMail.findFirst({ orderBy: { receivedAt: "desc" }, select: { receivedAt: true } });
  const since = last ? last.receivedAt.getTime() - OVERLAP_MS : Date.now() - FIRST_LOOKBACK_MS;
  const to = RECRUIT_ADDRESS;
  const ids = await listInboxSince(user, Math.floor(since / 1000), 100, "anywhere", `{to:${to} cc:${to} deliveredto:${to}}`);
  const seen = new Set((await prisma.recruitMail.findMany({ where: { messageId: { in: ids } }, select: { messageId: true } })).map((m) => m.messageId));
  let added = 0;
  for (const id of ids.filter((id) => !seen.has(id))) {
    const message = await getMessage(user, id);
    const mail = parseMessage(message);
    const email = emailOf(mail.from);
    // 우리가 보낸 안내·회신은 지원자가 아니다.
    if (!email || email.endsWith("@ghsnu.com")) continue;
    const attachments: RecruitAttachment[] = [];
    for (const [index, file] of fileParts(message.payload).entries()) {
      const bytes = file.attachmentId ? await getAttachment(user, id, file.attachmentId) : Buffer.from(file.data ?? "", "base64url");
      if (bytes.length > MAX_ATTACHMENT_BYTES) continue;
      // 경로는 ASCII로(Storage 키 제한). 원래 이름은 name에 둔다.
      const path = `${setting.cohort}/${id}/${index}${extOf(file.name) ? `.${extOf(file.name)}` : ""}`;
      const { error } = await storage.storage.from(RECRUIT_BUCKET).upload(path, bytes, { contentType: file.contentType, upsert: true });
      if (error) throw new Error(`첨부 저장 실패(${file.name}): ${error.message}`);
      attachments.push({ name: file.name, path, contentType: file.contentType, size: bytes.length });
    }
    const applicant = await prisma.recruitApplicant.upsert({
      where: { cohort_email: { cohort: setting.cohort, email } },
      create: { cohort: setting.cohort, email, name: senderName(mail.from) },
      update: {},
      select: { id: true },
    });
    await prisma.recruitMail.create({
      data: { messageId: id, applicantId: applicant.id, receivedAt: mail.receivedAt, subject: mail.subject.slice(0, 500), body: mail.text.slice(0, 50_000), attachments },
    });
    added += 1;
  }
  return { checked: ids.length, added };
}
