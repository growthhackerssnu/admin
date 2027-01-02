import { createHash, randomBytes, randomInt } from "node:crypto";
import { z } from "zod";
import { Prisma, type RecruitForm, type RecruitFormFile } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { ApiError } from "./errors";
import { getStorageAdminClient } from "./profileImage";
import { parseInput } from "./questDrafts";
import { RECRUIT_BUCKET, TRACKS, type RecruitAttachment, type Track } from "./recruit";
import { ALL_FIELDS, ESSAY_FIELDS, EXTRA_FIELDS, FORM_PERIOD, FORM_SLOTS, INTERVIEW_DAYS, INTERVIEW_PARTS, MAX_FILE_BYTES, PROFILE_FIELDS, QUEST_MATERIALS_URL, QUESTIONS, slotsFor, SOURCE_OTHER, SOURCE_OTHER_MAX, TEST_COHORT, TRACK_LABELS } from "./recruitFormSpec";
import { sendApplicantMail } from "./recruitMail";

// 온라인 지원서(ghsnu.com/site/APPLY). 로그인 대신 이메일로 받은 6자리 코드로 본인을 확인하고, 그 주소의 지원서 하나만 연다.
// 지원서 id를 주소나 요청으로 받지 않는다 — 어느 지원서인지는 늘 세션 토큰에서 정해지므로 남의 지원서를 가리킬 방법이 없다.
// 놓치지 않기: ① 쓰는 대로 서버에 저장 ② 제출 때 파일이 저장소에 실제로 있는지 크기까지 확인 ③ 지원자 검토에 같은 트랜잭션으로 등록
// ④ 접수번호와 확인 메일 ⑤ 미제출·메일 실패는 지원자 검토 화면에 보인다(recruitFormStatus.ts).

const CODE_TTL_MS = 10 * 60_000;
const CODE_COOLDOWN_MS = 60_000;
const CODE_MAX_ATTEMPTS = 5;
const CODES_PER_EMAIL_HOUR = 6;
// 기숙사·학교 와이파이는 여럿이 한 주소를 쓴다.
const CODES_PER_IP_HOUR = 100;
const SESSION_MS = 24 * 3600_000;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const length = (s: string) => [...s].length;

// --- 기간 ---

const isPreview = () => process.env.PREVIEW_REVISION === "1" || process.env.NODE_ENV === "development";
export function formPeriod(now = new Date(), preview = isPreview(), period = FORM_PERIOD) {
  const { cohort, opensAt, closesAt } = period;
  if (preview) return { cohort: TEST_COHORT, label: cohort, open: true, preview, opensAt, closesAt };
  const open = !!opensAt && !!closesAt && now >= new Date(opensAt) && now < new Date(closesAt);
  return { cohort, label: cohort, open, preview, opensAt, closesAt };
}
function requireOpen() {
  const period = formPeriod();
  if (!period.open) throw new ApiError("FORBIDDEN", "지금은 지원 기간이 아니에요.");
  return period;
}

/** 화면이 그릴 내용 전부 */
export function formSpec() {
  const { label, open, opensAt, closesAt, preview } = formPeriod();
  return {
    cohort: label,
    open,
    preview,
    opensAt,
    closesAt,
    tracks: TRACKS.map((id) => ({ id, label: TRACK_LABELS[id] })),
    profile: PROFILE_FIELDS,
    extra: EXTRA_FIELDS,
    essays: ESSAY_FIELDS,
    questions: QUESTIONS,
    slots: FORM_SLOTS,
    materialsUrl: QUEST_MATERIALS_URL,
    maxFileBytes: MAX_FILE_BYTES,
  };
}

// --- 본인 확인 ---

const Email = z.string().trim().toLowerCase().email("이메일 주소를 확인해 주세요.").max(200);

/** 코드 보내기. 지원서가 있는지 없는지는 알려 주지 않는다(늘 같은 답). */
export async function sendCode(body: unknown, ip: string) {
  const period = requireOpen();
  const { email } = parseInput(z.object({ email: Email }), body);
  const ipHash = sha(ip);
  const hourAgo = new Date(Date.now() - 3600_000);
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  // 같은 주소로 동시에 눌러도 한 통만: 주소별로 줄을 세운다.
  const row = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`apply:${email}`}))`;
    const [recent, byIp] = await Promise.all([
      tx.recruitFormCode.findMany({ where: { email, createdAt: { gt: hourAgo } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
      tx.recruitFormCode.count({ where: { ipHash, createdAt: { gt: hourAgo } } }),
    ]);
    if (recent[0] && Date.now() - recent[0].createdAt.getTime() < CODE_COOLDOWN_MS)
      throw new ApiError("RATE_LIMITED", "방금 코드를 보냈어요. 1분 뒤에 다시 받을 수 있어요.");
    if (recent.length >= CODES_PER_EMAIL_HOUR || byIp >= CODES_PER_IP_HOUR) throw new ApiError("RATE_LIMITED", "코드를 너무 많이 요청했어요. 한 시간 뒤에 다시 시도해 주세요.");
    return tx.recruitFormCode.create({ data: { email, codeHash: sha(`${email}:${code}`), ipHash, expiresAt: new Date(Date.now() + CODE_TTL_MS) } });
  });
  try {
    await sendApplicantMail({
      to: email,
      subject: `[Growth Hackers] 지원서 인증 코드 ${code}`,
      text: [`Growth Hackers ${period.label}기 지원서 인증 코드입니다.`, "", code, "", "10분 안에 입력해 주세요. 본인이 요청하지 않았다면 이 메일을 무시하셔도 됩니다."].join("\n"),
    });
  } catch (error) {
    // 못 보낸 코드는 지워야 바로 다시 시도할 수 있다.
    await prisma.recruitFormCode.delete({ where: { id: row.id } }).catch(() => undefined);
    console.error("[apply] code mail failed", error instanceof Error ? error.message : error);
    throw new ApiError("INTERNAL_ERROR", "인증 메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.", { retryable: true });
  }
  return { sent: true };
}

/** 코드 확인 → 그 주소의 지원서를 열고(없으면 만들고) 세션 토큰을 준다. */
export async function openSession(body: unknown) {
  const period = requireOpen();
  const { email, code } = parseInput(z.object({ email: Email, code: z.string().trim().regex(/^\d{6}$/, "숫자 6자리를 입력해 주세요.") }), body);
  const wrong = () => new ApiError("UNAUTHENTICATED", "코드가 맞지 않거나 시간이 지났어요.");
  // 가장 최근 코드 하나만 쓸 수 있다.
  const row = await prisma.recruitFormCode.findFirst({ where: { email }, orderBy: { createdAt: "desc" } });
  if (!row) throw wrong();
  // 시도 횟수를 먼저 올려야 동시에 여러 번 찍어도 5번을 못 넘는다.
  const tried = await prisma.recruitFormCode.updateMany({
    where: { id: row.id, usedAt: null, expiresAt: { gt: new Date() }, attempts: { lt: CODE_MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  if (!tried.count || row.codeHash !== sha(`${email}:${code}`)) throw wrong();
  const used = await prisma.recruitFormCode.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  if (!used.count) throw wrong();

  const form = await prisma.recruitForm.upsert({
    where: { cohort_email: { cohort: period.cohort, email } },
    create: { cohort: period.cohort, email },
    update: {},
    include: { files: true },
  });
  const token = randomBytes(32).toString("base64url");
  await prisma.recruitFormSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.recruitFormSession.create({ data: { tokenHash: sha(token), formId: form.id, expiresAt: new Date(Date.now() + SESSION_MS) } });
  return { token, application: view(form) };
}

const bearer = (header: string | null) => /^Bearer ([\w-]{40,60})$/.exec(header ?? "")?.[1] ?? null;

/** 요청의 세션 토큰 → 그 지원서 id. 쓰는 동안에는 만료를 미룬다. */
export async function sessionForm(authorization: string | null): Promise<string> {
  const token = bearer(authorization);
  const session = token ? await prisma.recruitFormSession.findUnique({ where: { tokenHash: sha(token) } }) : null;
  if (!session || session.expiresAt < new Date()) throw new ApiError("UNAUTHENTICATED", "다시 인증해 주세요.");
  if (session.expiresAt.getTime() - Date.now() < SESSION_MS - 3600_000)
    await prisma.recruitFormSession.updateMany({ where: { tokenHash: session.tokenHash }, data: { expiresAt: new Date(Date.now() + SESSION_MS) } });
  return session.formId;
}

export async function closeSession(authorization: string | null) {
  const token = bearer(authorization);
  if (token) await prisma.recruitFormSession.deleteMany({ where: { tokenHash: sha(token) } });
  return { closed: true };
}

// --- 내용 ---

export type Draft = Record<string, string> & { track?: Track; consent?: string };
type Snapshot = { draft: Draft; files: { id: string; slot: string; name: string; path: string; contentType: string; size: number }[] };

// 저장은 너그럽게(글자 수를 넘겨도 잃지 않게), 제출 때 엄격하게.
const DraftInput = z.object({
  version: z.number().int().min(0),
  draft: z.object({
    track: z.enum(TRACKS).optional(),
    consent: z.enum(["yes", "no"]).optional(),
    source: z.string().max(200).optional(),
    sourceOther: z.string().max(10_000).optional(),
    interviewInPerson: z.literal("yes").optional(),
    /** 면접 불가능 시간 "day1 10:00,day1 10:20" — 20분 칸의 시작 시각 */
    interviewUnavailable: z.string().max(10_000).optional(),
    noticeConfirmed: z.literal("yes").optional(),
    ...Object.fromEntries(ALL_FIELDS.map((f) => [f.id, z.string().max(f.max ? 10_000 : 100_000).optional()])),
  }),
});

type FormWithFiles = RecruitForm & { files: RecruitFormFile[] };

const sameFiles = (snapshot: Snapshot, files: RecruitFormFile[], track: string | undefined) => {
  const ids = (list: { id: string }[]) => list.map((f) => f.id).sort().join();
  const slots = new Set(slotsFor(track).map((s) => s.id));
  return ids(snapshot.files) === ids(files.filter((f) => slots.has(f.slot)));
};

function view(form: FormWithFiles) {
  const submitted = form.submitted as Snapshot | null;
  const draft = (form.draft ?? {}) as Draft;
  return {
    email: form.email,
    version: form.version,
    draft,
    files: form.files.map((f) => ({ slot: f.slot, name: f.name, size: f.size })),
    savedAt: form.updatedAt,
    submitted: submitted
      ? {
          at: form.submittedAt,
          receiptNo: form.receiptNo,
          mailed: !!form.receiptMailAt,
          /** 제출한 뒤 고친 내용이 있다 — 다시 제출해야 반영된다 */
          changed: form.version !== form.submittedVersion || !sameFiles(submitted, form.files, draft.track),
        }
      : null,
  };
}

export async function loadForm(formId: string) {
  return view(await prisma.recruitForm.findUniqueOrThrow({ where: { id: formId }, include: { files: true } }));
}

/** 임시저장. 화면이 본 version과 지금이 다르면(다른 창에서 고침) 덮어쓰지 않는다. */
export async function saveDraft(formId: string, body: unknown) {
  requireOpen();
  const { version, draft } = parseInput(DraftInput, body);
  const saved = await prisma.recruitForm.updateMany({ where: { id: formId, version }, data: { draft, version: { increment: 1 } } });
  if (!saved.count) throw new ApiError("CONFLICT", "다른 창이나 기기에서 먼저 고쳤어요. 새로고침하면 그 내용을 볼 수 있어요.");
  return loadForm(formId);
}

// --- 파일 ---

const TYPES: Record<string, string> = { ipynb: "application/x-ipynb+json", pdf: "application/pdf" };

/** 열리는 파일인지 본다. 문제가 있으면 그 이유, 없으면 null. */
export function fileProblem(extension: string, bytes: Buffer): string | null {
  if (!bytes.length) return "빈 파일이에요.";
  if (extension === "pdf") return bytes.subarray(0, 1024).includes("%PDF-") ? null : "PDF 파일이 아니거나 깨진 파일이에요.";
  if (extension === "ipynb") {
    try {
      const notebook = JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, "")) as { cells?: unknown; worksheets?: unknown };
      if (Array.isArray(notebook.cells) ? notebook.cells.length : Array.isArray(notebook.worksheets)) return null;
    } catch {
      // 아래에서 알린다
    }
    return "노트북(.ipynb)이 아니거나 깨진 파일이에요. 주피터·코랩에서 다시 내려받아 주세요.";
  }
  return null;
}

function bucket() {
  const storage = getStorageAdminClient();
  if (!storage) throw new ApiError("INTERNAL_ERROR", "파일 저장소에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.", { retryable: true });
  return { storage, files: storage.storage.from(RECRUIT_BUCKET) };
}

const lockForm = (tx: Prisma.TransactionClient, formId: string) => tx.$queryRaw`SELECT id FROM hr.recruit_forms WHERE id = ${formId} FOR UPDATE`;

/** 제출한 사본이 쓰는 파일은 지우지 않는다. 못 지운 파일은 남을 뿐이라 기록만 한다. */
async function removeUnused(paths: string[], submitted: Snapshot | null) {
  const keep = new Set(submitted?.files.map((f) => f.path));
  const unused = paths.filter((p) => !keep.has(p));
  if (!unused.length) return;
  const { error } = await bucket().files.remove(unused);
  if (error) console.error("[apply] file cleanup failed", error.message);
}

export async function putFile(formId: string, slotId: string, fileName: string, bytes: Buffer) {
  const period = requireOpen();
  const slot = FORM_SLOTS.find((s) => s.id === slotId);
  if (!slot) throw new ApiError("NOT_FOUND", "없는 파일 칸이에요.");
  const name = (fileName.normalize("NFC").split(/[\\/]/).pop() ?? "").trim().slice(0, 200);
  const extension = /\.([a-z0-9]{1,8})$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  if (!slot.extensions.includes(extension)) throw new ApiError("VALIDATION_ERROR", `${slot.extensions.map((e) => `.${e}`).join(", ")} 파일만 올릴 수 있어요.`);
  if (bytes.length > MAX_FILE_BYTES) throw new ApiError("VALIDATION_ERROR", `파일이 너무 커요. ${MAX_FILE_BYTES / 1024 / 1024}MB까지 올릴 수 있어요.`);
  const problem = fileProblem(extension, bytes);
  if (problem) throw new ApiError("VALIDATION_ERROR", problem);

  const { storage, files } = bucket();
  const contentType = TYPES[extension] ?? "application/octet-stream";
  // 늘 새 경로에 올린다. 제출한 사본의 파일을 덮지 않는다.
  const path = `${period.cohort}/forms/${formId}/${randomBytes(12).toString("hex")}.${extension}`;
  let { error } = await files.upload(path, bytes, { contentType });
  if (error && /bucket not found/i.test(error.message)) {
    await storage.storage.createBucket(RECRUIT_BUCKET, { public: false });
    ({ error } = await files.upload(path, bytes, { contentType }));
  }
  if (error) throw new Error(`지원서 파일 저장 실패: ${error.message}`);

  const { old, form } = await prisma.$transaction(async (tx) => {
    await lockForm(tx, formId);
    const old = await tx.recruitFormFile.findMany({ where: { formId, slot: slotId } });
    await tx.recruitFormFile.deleteMany({ where: { formId, slot: slotId } });
    await tx.recruitFormFile.create({ data: { formId, slot: slotId, name, path, contentType, size: bytes.length } });
    return { old, form: await tx.recruitForm.findUniqueOrThrow({ where: { id: formId }, include: { files: true } }) };
  });
  await removeUnused(old.map((f) => f.path), form.submitted as Snapshot | null);
  return view(form);
}

export async function deleteFile(formId: string, slotId: string) {
  requireOpen();
  const { old, form } = await prisma.$transaction(async (tx) => {
    await lockForm(tx, formId);
    const old = await tx.recruitFormFile.findMany({ where: { formId, slot: slotId } });
    await tx.recruitFormFile.deleteMany({ where: { formId, slot: slotId } });
    return { old, form: await tx.recruitForm.findUniqueOrThrow({ where: { id: formId }, include: { files: true } }) };
  });
  await removeUnused(old.map((f) => f.path), form.submitted as Snapshot | null);
  return view(form);
}

/** 올린 파일을 본인이 다시 받아 확인하는 5분짜리 주소. */
export async function fileUrl(formId: string, slotId: string) {
  const file = await prisma.recruitFormFile.findUnique({ where: { formId_slot: { formId, slot: slotId } } });
  if (!file) throw new ApiError("NOT_FOUND", "올린 파일이 없어요.");
  const { data, error } = await bucket().files.createSignedUrl(file.path, 300, { download: file.name });
  if (error || !data) throw new Error(`서명 주소 실패: ${error?.message}`);
  return { url: data.signedUrl };
}

// --- 제출 ---

/** 제출해도 되는지. 칸 id → 고칠 점. 비어 있으면 통과. */
export function submitProblems(draft: Draft, now = new Date()): Record<string, string> {
  const problems: Record<string, string> = {};
  if (!draft.track) problems.track = "전형을 골라 주세요.";
  for (const field of ALL_FIELDS) {
    const value = draft[field.id] ?? "";
    if (field.required && !value.trim()) problems[field.id] = "입력해 주세요.";
    else if (field.max && length(value) > field.max) problems[field.id] = `${field.max}자까지 쓸 수 있어요. 지금 ${length(value)}자예요.`;
    else if (value && field.options && !field.options.includes(value)) problems[field.id] = "목록에서 골라 주세요.";
    else if (value && field.type === "number" && !/^\d+$/.test(value.trim())) problems[field.id] = "숫자로 입력해 주세요.";
  }
  if (draft.birthdate && !problems.birthdate) {
    const day = new Date(`${draft.birthdate}T00:00:00Z`);
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(draft.birthdate) && !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === draft.birthdate;
    if (!valid || day > now || day.getUTCFullYear() < 1940) problems.birthdate = "생년월일을 확인해 주세요.";
  }
  if (draft.admissionYear && !problems.admissionYear && !/^(19[5-9]\d|20\d\d)$/.test(draft.admissionYear.trim())) problems.admissionYear = "네 자리 연도로 입력해 주세요.";
  if (draft.phone?.trim() && !/^010-\d{4}-\d{4}$/.test(draft.phone)) problems.phone = "010-1234-5678 형식으로 입력해 주세요.";
  if (draft.consent !== "yes") problems.consent = draft.consent === "no" ? "개인정보 수집·이용에 동의해야 지원할 수 있어요." : "동의 여부를 골라 주세요.";
  if (!QUESTIONS.source.options.includes(draft.source ?? "")) problems.source = "하나를 골라 주세요.";
  else if (draft.source === SOURCE_OTHER) {
    const other = (draft.sourceOther ?? "").trim();
    if (!other) problems.source = "어떤 경로인지 적어 주세요.";
    else if (length(other) > SOURCE_OTHER_MAX) problems.source = `${SOURCE_OTHER_MAX}자까지 쓸 수 있어요. 지금 ${length(other)}자예요.`;
  }
  if (draft.interviewInPerson !== "yes") problems.interviewInPerson = "확인해 주세요.";
  if (draft.interviewUnavailable?.split(",").some((t) => t && !INTERVIEW_TIMES.has(t))) problems.interviewUnavailable = "시간을 다시 골라 주세요.";
  if (draft.noticeConfirmed !== "yes") problems.noticeConfirmed = "확인해 주세요.";
  return problems;
}

/** 면접일마다 { 저장하는 값 → 읽는 글 }. "day1 10:40" → "10:40~11:00" */
const INTERVIEW_GRID = INTERVIEW_DAYS.map((day) => ({
  label: day.label,
  times: day.hours.flatMap((hour) =>
    INTERVIEW_PARTS.map((p) => ({ key: `${day.id} ${hour}:${p.start}`, text: `${hour}:${p.start}~${p.end === "60" ? `${hour + 1}:00` : `${hour}:${p.end}`}` })),
  ),
}));
const INTERVIEW_TIMES = new Set(INTERVIEW_GRID.flatMap((day) => day.times.map((t) => t.key)));
/** 고른 시간이 있는 날마다 한 줄 */
function unavailableText(value: string | undefined) {
  const picked = new Set((value ?? "").split(","));
  const lines = INTERVIEW_GRID.flatMap((day) => {
    const times = day.times.filter((t) => picked.has(t.key)).map((t) => t.text);
    return times.length ? [`${day.label} ${times.join(", ")}`] : [];
  });
  return lines.length ? lines : ["없음(모두 가능)"];
}

/** "3월 3일 (수) 23:59" — 화면 apply.js의 deadline과 같은 모양 */
export function deadlineText(iso: string) {
  const d = new Date(new Date(iso).getTime() + 9 * 3600_000);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${"일월화수목금토"[d.getUTCDay()]}) ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}
const pad2 = (n: number) => String(n).padStart(2, "0");
/** 불가능 시간(20분 칸) → 면접 자동 배정이 읽는 가능 시간(30분 블록 "2027-03-06T10:00"). 조금이라도 겹치는 블록은 뺀다. */
export function availabilityOf(value: string | undefined): string[] {
  const picked = new Set((value ?? "").split(","));
  return INTERVIEW_DAYS.flatMap((day) =>
    day.hours.flatMap((hour) =>
      [0, 30]
        .filter((from) => !INTERVIEW_PARTS.some((p) => picked.has(`${day.id} ${hour}:${p.start}`) && Number(p.start) < from + 30 && Number(p.end) > from))
        .map((from) => `${day.date}T${pad2(hour)}:${pad2(from)}`),
    ),
  );
}
/** 지원서가 물은 면접 날짜·시간대. 관리자가 면접 날짜를 아직 안 정했을 때만 채워 넣는다. */
export const formInterviewDays = () => INTERVIEW_DAYS.map((d) => ({ date: d.date, from: `${pad2(Math.min(...d.hours))}:00`, to: `${pad2(Math.max(...d.hours) + 1)}:00` }));

const seoul = (d: Date) => d.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "long", timeStyle: "short" });

/** 지원자 검토에 보일 글이자 확인 메일에 넣을 사본 */
export function renderApplication(email: string, draft: Draft) {
  const answer = (id: string) => draft[id]?.trim() || "-";
  return [
    "[기본 인적 사항]",
    `전형: ${draft.track}`,
    ...PROFILE_FIELDS.map((f) => `${f.label}: ${answer(f.id)}`),
    `이메일: ${email}`,
    "",
    "[지원 경로]",
    `${QUESTIONS.source.label}: ${draft.source === SOURCE_OTHER ? `${SOURCE_OTHER} - ${answer("sourceOther")}` : answer("source")}`,
    "",
    "[추가 사항]",
    ...EXTRA_FIELDS.flatMap((f) => [`Q. ${f.label}`, answer(f.id), ""]),
    "[자기소개서]",
    ...ESSAY_FIELDS.flatMap((f, i) => [`${i + 1}. ${f.label}`, answer(f.id), ""]),
    "[면접·확인]",
    `대면 면접 확인: ${draft.interviewInPerson === "yes" ? "확인함" : "-"}`,
    "면접 불가능 시간:",
    ...unavailableText(draft.interviewUnavailable),
    `유의 사항 확인: ${draft.noticeConfirmed === "yes" ? "확인함" : "-"}`,
  ]
    .join("\n")
    .trim();
}

const RECEIPT = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // 0·O, 1·I·L 없음
const receiptNo = (cohort: number, track: Track) => `GH${cohort}-${track}-${Array.from({ length: 6 }, () => RECEIPT[randomInt(RECEIPT.length)]).join("")}`;

/** 저장소에 그 파일이 올린 크기 그대로 있는지. */
async function missingFiles(files: RecruitFormFile[]) {
  const results = await Promise.all(
    files.map(async (file) => {
      const at = file.path.lastIndexOf("/");
      const fileName = file.path.slice(at + 1);
      const { data, error } = await bucket().files.list(file.path.slice(0, at), { search: fileName, limit: 5 });
      if (error) throw new Error(`지원서 파일 확인 실패: ${error.message}`);
      return data.some((o) => o.name === fileName && Number(o.metadata?.size) === file.size) ? null : file.slot;
    }),
  );
  return results.filter((slot): slot is string => !!slot);
}

/** 유의 사항을 보이기 전(2페이지 "제출")에 보는 것: 유의 사항 확인만 빼고 제출과 같다 */
export function checkProblems(draft: Draft) {
  const problems = submitProblems(draft);
  delete problems.noticeConfirmed;
  return problems;
}

/** 제출(다시 제출 포함). check면 유의 사항을 보이기 전에 빠진 칸만 확인하고 제출하지 않는다. 지원자 검토 등록까지 한 트랜잭션이라, 접수번호가 나왔으면 반드시 지원자 목록에 있다. */
export async function submitForm(formId: string, body: unknown) {
  const period = requireOpen();
  const { version, check } = parseInput(z.object({ version: z.number().int().min(0), check: z.boolean().optional() }), body);
  const before = await prisma.recruitForm.findUniqueOrThrow({ where: { id: formId }, include: { files: true } });
  const draft = (before.draft ?? {}) as Draft;
  const slots = slotsFor(draft.track);
  const files = before.files.filter((f) => slots.some((s) => s.id === f.slot));
  const problems = check ? checkProblems(draft) : submitProblems(draft);
  if (!Object.keys(problems).length) for (const slot of await missingFiles(files)) problems[slot] = "파일이 제대로 올라가지 않았어요. 다시 올려 주세요.";
  if (Object.keys(problems).length) throw new ApiError("VALIDATION_ERROR", "아직 채우지 않았거나 고칠 칸이 있어요.", { fieldErrors: problems });
  if (check) {
    if (before.version !== version) throw new ApiError("CONFLICT", "다른 창이나 기기에서 먼저 고쳤어요. 새로고침해서 확인한 뒤 제출해 주세요.");
    return { ok: true };
  }

  const track = draft.track!;
  const now = new Date();
  const snapshot: Snapshot = { draft, files: files.map(({ id, slot, name, path, contentType, size }) => ({ id, slot, name, path, contentType, size })) };
  const attachments: RecruitAttachment[] = slots.flatMap((slot) =>
    files.filter((f) => f.slot === slot.id).map((f) => ({ name: `${slot.label.replace(/[()]/g, "")} - ${f.name}`, path: f.path, contentType: f.contentType, size: f.size })),
  );
  const { already, previous } = await prisma.$transaction(async (tx) => {
    await lockForm(tx, formId);
    // 확인하는 사이 내용이나 파일이 바뀌었으면 제출하지 않는다.
    const locked = await tx.recruitForm.findUniqueOrThrow({ where: { id: formId }, include: { files: true } });
    const ids = (list: RecruitFormFile[]) => list.map((f) => f.id).sort().join();
    if (locked.version !== version || before.version !== version || ids(locked.files) !== ids(before.files))
      throw new ApiError("CONFLICT", "다른 창이나 기기에서 먼저 고쳤어요. 새로고침해서 확인한 뒤 제출해 주세요.");
    const previous = locked.submitted as Snapshot | null;
    // 두 번 눌렀거나 응답을 못 받아 다시 보낸 것: 이미 접수된 그대로 둔다(접수번호도 메일도 하나).
    if (previous && locked.submittedVersion === version && sameFiles(previous, locked.files, track)) return { already: true, previous };
    // 접수번호는 잠근 뒤에 정한다 — 동시에 처음 제출해도 번호가 둘이 되지 않게.
    const receipt = locked.receiptNo ?? receiptNo(period.label, track);
    // 면접 가능 시간은 답이 바뀐 때만 넣는다 — 관리자가 손으로 고친 값을 다시 제출이 덮지 않게.
    const times = draft.interviewUnavailable ?? "";
    const availability = previous && (previous.draft.interviewUnavailable ?? "") === times ? {} : { availability: availabilityOf(times) };
    const applicant = await tx.recruitApplicant.upsert({
      where: { cohort_email: { cohort: period.cohort, email: before.email } },
      create: { cohort: period.cohort, email: before.email, name: draft.name!.trim(), track, ...availability },
      update: { name: draft.name!.trim(), track, ...availability },
      select: { id: true },
    });
    const mail = {
      applicantId: applicant.id,
      receivedAt: now,
      subject: `온라인 지원서 ${receipt}`,
      body: renderApplication(before.email, draft),
      attachments: attachments as unknown as Prisma.InputJsonValue,
    };
    await tx.recruitMail.upsert({ where: { messageId: `form:${formId}` }, create: { messageId: `form:${formId}`, ...mail }, update: mail });
    // 기수 고르기 목록에 나오려면 설정 줄이 있어야 한다(미리보기용 999기).
    const setting = await tx.recruitSetting.upsert({ where: { cohort: period.cohort }, create: { cohort: period.cohort }, update: {}, select: { interviewPlan: true } });
    if (!(setting.interviewPlan as { days?: unknown[] } | null)?.days?.length)
      await tx.recruitSetting.update({ where: { cohort: period.cohort }, data: { interviewPlan: { days: formInterviewDays() } } });
    await tx.recruitForm.update({
      where: { id: formId },
      data: { submitted: snapshot as unknown as Prisma.InputJsonValue, submittedVersion: version, submittedAt: now, receiptNo: receipt, receiptMailAt: null },
    });
    return { already: false, previous };
  });
  if (already) return loadForm(formId);
  // 지난 제출본에만 있던 파일을 지운다(지금 붙어 있는 파일은 남긴다).
  const current = new Set(before.files.map((f) => f.path));
  await removeUnused((previous?.files ?? []).map((f) => f.path).filter((p) => !current.has(p)), snapshot).catch((error) => console.error("[apply] cleanup failed", error));
  // 메일이 안 나가도 접수는 끝났다. 화면이 그 사실을 알리고 다시 보낼 수 있다.
  await sendReceipt(formId).catch((error) => console.error("[apply] receipt mail failed", formId, error instanceof Error ? error.message : error));
  return loadForm(formId);
}

/** 확인 메일에 적는 파일: 받은 것과, 그 전형에서 올리지 않은 것 */
export function receiptFiles(track: string | undefined, files: { slot: string; name: string; size: number }[]) {
  const missing = slotsFor(track).filter((s) => !files.some((f) => f.slot === s.id)).map((s) => s.label);
  const lines = [
    files.length ? "받은 파일:" : "받은 파일: 없음",
    ...files.map((f) => `- ${FORM_SLOTS.find((s) => s.id === f.slot)?.label ?? f.slot}: ${f.name} (${Math.max(1, Math.round(f.size / 1024)).toLocaleString("ko-KR")}KB)`),
    ...(missing.length ? [`올리지 않은 파일: ${missing.join(", ")}`] : []),
  ];
  return { missing, lines };
}

/** 접수 확인 메일. 보낸 때를 적는다. */
async function sendReceipt(formId: string) {
  const form = await prisma.recruitForm.findUniqueOrThrow({ where: { id: formId } });
  const snapshot = form.submitted as Snapshot | null;
  if (!snapshot || !form.submittedAt) throw new ApiError("VALIDATION_ERROR", "아직 제출하지 않았어요.");
  const { label, closesAt } = formPeriod();
  const { missing, lines } = receiptFiles(snapshot.draft.track, snapshot.files);
  await sendApplicantMail({
    to: form.email,
    subject: `[Growth Hackers] ${label}기 지원서가 접수되었습니다 (${form.receiptNo})`,
    text: [
      `${snapshot.draft.name}님, Growth Hackers ${label}기에 지원해 주셔서 감사합니다.`,
      missing.length ? "지원서가 접수되었습니다." : "지원서와 퀘스트 파일이 모두 접수되었습니다.",
      "",
      `접수번호: ${form.receiptNo}`,
      `접수 시각: ${seoul(form.submittedAt)}`,
      `전형: ${snapshot.draft.track} (${TRACK_LABELS[snapshot.draft.track!]})`,
      ...lines,
      "",
      `${closesAt ? `${deadlineText(closesAt)} 마감 전까지는` : "마감 전까지는"} 같은 이메일로 인증해 고치고 다시 제출할 수 있습니다. 마지막으로 제출한 내용이 심사됩니다.`,
      "문의: 카카오톡 플러스친구 @ghsnu",
      "",
      "──────── 제출한 내용 ────────",
      renderApplication(form.email, snapshot.draft),
    ].join("\n"),
  });
  // 보내는 사이 다시 제출했으면 그 제출본의 메일이 아니므로 적지 않는다.
  await prisma.recruitForm.updateMany({ where: { id: formId, submittedAt: form.submittedAt }, data: { receiptMailAt: new Date() } });
}

/** 확인 메일이 안 나갔을 때만 다시 보낸다. */
export async function resendReceipt(formId: string) {
  const form = await prisma.recruitForm.findUniqueOrThrow({ where: { id: formId }, select: { receiptMailAt: true } });
  if (!form.receiptMailAt)
    await sendReceipt(formId).catch((error) => {
      if (error instanceof ApiError) throw error;
      console.error("[apply] receipt mail failed", formId, error instanceof Error ? error.message : error);
      throw new ApiError("INTERNAL_ERROR", "메일을 보내지 못했어요. 접수는 끝났으니 잠시 후 다시 시도해 주세요.", { retryable: true });
    });
  return loadForm(formId);
}
