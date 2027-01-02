// 새 회원을 Slack이나 구글 드라이브에 초대한다(회원 관리·그핵드인의 'Slack·드라이브 초대' 창).
// 시점이 달라 따로 보낸다: Slack은 신입기수 OT 때(준회원), 드라이브는 루키 발표 뒤(정회원).
//   드라이브: 공유 폴더에 편집자로 바로 추가한다. 초대 메일은 구글이 보낸다.
//   Slack: 이메일로 초대하는 API는 Enterprise 전용이라, 워크스페이스 초대 링크(최대 30일)를 admin@ghsnu.com 메일로 보낸다.
//     들어온 뒤 그룹(@gh, @gh-기수, 팀)은 slackGroups.ts가, 기본 채널은 Slack 설정(Default Channels)이 넣는다.
// 메일 문구·초대 링크·보낸 기록은 hr.people_cache "invite-mail"·"slack-invite-link"·"invite-sent"에 둔다.
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { sender } from "@/dh/lib/humanReview/emailSend";
import { sendMail } from "@/dh/lib/mailTriage/gmail";
import { loadPhotoFinder } from "@/hr/lib/memberPhotos";
import { DRIVE, driveToken } from "@/hr/lib/quests";
import { ApiError } from "./errors";
import { emailsOf, matchSlackUsers, slackUsers, toGroupMember, type GroupMember } from "./slackGroups";

const FOLDER_ID = process.env.DRIVE_MEMBER_FOLDER_ID ?? "1lwrLtRMrcZIDlBjvfOcXLICdOZHkHC-s"; // "growth hackers" 공유 폴더
const WRITE = "https://www.googleapis.com/auth/drive";

// ---------- 메일 문구 ----------

export const MAIL_FIELDS = ["이름", "기수", "초대 링크", "만료일"] as const;
const LINK_FIELD = "{{초대 링크}}";
export const DEFAULT_MAIL = {
  subject: "그로스해커스 Slack에 초대합니다",
  body: `{{이름}} 님, 안녕하세요. 그로스해커스입니다.

아래 링크로 Slack에 들어와 주세요. 이 메일을 받은 주소로 가입해 주세요.
{{초대 링크}}

링크는 {{만료일}}까지 쓸 수 있습니다.`,
};
const FIELD = /{{\s*([^{}]*?)\s*}}/g;
const unknownFields = (text: string) => [...text.matchAll(FIELD)].map((m) => m[1]!).filter((f) => !(MAIL_FIELDS as readonly string[]).includes(f));

export const inviteMailInput = z
  .object({ subject: z.string().trim().min(1, "제목을 적어 주세요.").max(200), body: z.string().trim().min(1, "본문을 적어 주세요.").max(5000) })
  .superRefine(({ subject, body }, ctx) => {
    const unknown = unknownFields(`${subject}\n${body}`);
    if (unknown.length) ctx.addIssue({ code: "custom", message: `쓸 수 없는 자리예요: ${unknown.map((f) => `{{${f}}}`).join(", ")}` });
    if (/{{|}}/.test(`${subject}\n${body}`.replace(FIELD, ""))) ctx.addIssue({ code: "custom", message: "{{ 와 }}의 짝이 맞지 않는 곳이 있어요." });
    if (![...body.matchAll(FIELD)].some((m) => `{{${m[1]}}}` === LINK_FIELD)) ctx.addIssue({ code: "custom", message: `본문에 ${LINK_FIELD}가 있어야 해요.` });
  });
export type InviteMail = z.infer<typeof inviteMailInput>;

export const fillMail = (text: string, values: Record<(typeof MAIL_FIELDS)[number], string>) =>
  text.replace(FIELD, (all, name: string) => values[name as keyof typeof values] ?? all);

// ---------- 저장 ----------

async function read<T>(key: string): Promise<T | null> {
  return ((await prisma.peopleCache.findUnique({ where: { key } }))?.data as T | undefined) ?? null;
}
async function write(key: string, data: object) {
  await prisma.peopleCache.upsert({ where: { key }, create: { key, data, fetchedAt: new Date() }, update: { data, fetchedAt: new Date() } });
}

export const loadInviteMail = async (): Promise<InviteMail> => (await read<InviteMail>("invite-mail")) ?? DEFAULT_MAIL;
export const saveInviteMail = (mail: InviteMail) => write("invite-mail", mail);

export const slackLinkInput = z.object({
  url: z.string().trim().regex(/^https:\/\/join\.slack\.com\/t\/[a-z0-9-]+\/shared_invite\/\S+$/, "Slack 초대 링크(https://join.slack.com/t/…)를 붙여넣으세요."),
  /** 마지막으로 쓸 수 있는 날(YYYY-MM-DD) */
  expiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "만료일을 고르세요."),
});
export type SlackLink = z.infer<typeof slackLinkInput>;

const todayKst = (now = new Date()) => new Date(now.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
export const isLinkAlive = (link: SlackLink | null, now = new Date()): link is SlackLink => Boolean(link && link.expiresOn >= todayKst(now));
/** "2027-01-31" → "1월 31일" */
const koreanDate = (day: string) => `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`;

// ---------- 드라이브 ----------

async function drive<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${DRIVE}/${FOLDER_ID}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${await driveToken(WRITE)}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  const json = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (!res.ok || !json) throw new Error(json?.error?.message ?? `Drive HTTP ${res.status}`);
  return json;
}

/** 공유 폴더에 지금 들어 있는 사람들(소문자 이메일)과, 서버가 공유할 수 있는지. */
export async function readDriveFolder() {
  const folder = await drive<{ name: string; capabilities: { canShare: boolean } }>("?supportsAllDrives=true&fields=name,capabilities(canShare)");
  const emails = new Set<string>();
  let page = "";
  do {
    const res = await drive<{ permissions: { emailAddress?: string }[]; nextPageToken?: string }>(
      `/permissions?supportsAllDrives=true&pageSize=100&fields=nextPageToken,permissions(emailAddress)${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`,
    );
    for (const p of res.permissions) if (p.emailAddress) emails.add(p.emailAddress.toLowerCase());
    page = res.nextPageToken ?? "";
  } while (page);
  return { name: folder.name, canShare: folder.capabilities.canShare, emails };
}

const addToDrive = (email: string) =>
  drive("/permissions?supportsAllDrives=true&sendNotificationEmail=true&fields=id", {
    method: "POST",
    body: JSON.stringify({ type: "user", role: "writer", emailAddress: email }),
  });

// ---------- 창 ----------

type Sent = Record<string, string>; // 이메일 → Slack 초대 메일을 보낸 시각

const members = () =>
  prisma.member.findMany({
    where: { active: true, master: false },
    include: { opsRoles: true, claimedPersonEntry: { select: { cohortNormalized: true, notionPageId: true, nutRefundAccount: { select: { email: true } } } } },
  });

/** 그 기수(없으면 가장 최근 기수) 회원들이 Slack·드라이브에 들어와 있는지. 어느 쪽을 못 읽으면 null. */
export async function inviteStatus(cohort: number | null) {
  const all = (await members()).map(toGroupMember);
  const cohorts = [...new Set(all.flatMap((m) => m.cohort ?? []))].sort((a, b) => b - a);
  const picked = cohort ?? cohorts[0] ?? null;
  const [users, folder, link, sent, photo] = await Promise.all([
    slackUsers().catch(() => null),
    readDriveFolder().catch((err) => {
      console.error("[invite] 드라이브 폴더를 읽지 못했습니다", err);
      return null;
    }),
    read<SlackLink>("slack-invite-link"),
    read<Sent>("invite-sent"),
    loadPhotoFinder(),
  ]);
  const inSlack = users && matchSlackUsers(all, users);
  return {
    cohorts,
    cohort: picked,
    link,
    drive: folder && { name: folder.name, canShare: folder.canShare },
    people: all
      .filter((m) => m.cohort === picked)
      .sort((a, b) => a.name.localeCompare(b.name, "ko"))
      .map((m) => ({
        id: m.id,
        name: m.name,
        email: m.email,
        photo: m.personId ? photo(m.personId) : null,
        slack: inSlack ? inSlack.has(m.id) : null,
        slackSentAt: sent?.[m.email.toLowerCase()] ?? null,
        drive: folder ? emailsOf(m).some((email) => folder.emails.has(email)) : null,
      })),
  };
}

export type InviteTarget = "slack" | "drive";
/** sent: 초대함, in: 이미 들어와 있음 */
export type InviteOutcome = { id: string; name: string; email: string; result: "sent" | "in" | "failed" };

/** 아직 안 들어온 사람만 초대한다. 한 사람이 실패해도 나머지는 계속한다. */
export async function inviteToWorkspace(to: InviteTarget, memberIds: string[], newLink?: SlackLink): Promise<InviteOutcome[]> {
  const all = (await members()).map(toGroupMember);
  const targets = all.filter((m) => memberIds.includes(m.id));
  if (targets.length !== new Set(memberIds).size) throw new ApiError("NOT_FOUND", "존재하지 않는 회원이 포함되어 있습니다.");
  const invite = to === "slack" ? await slackInviter(all, targets, newLink) : await driveInviter();
  const out: InviteOutcome[] = [];
  // 한 명씩: 같은 폴더의 권한을 동시에 바꾸면 서로 덮어쓴다.
  for (const m of targets) {
    const result = await invite(m).catch((err) => {
      console.error(`[invite] ${to} 초대 실패`, err);
      return "failed" as const;
    });
    out.push({ id: m.id, name: m.name, email: m.email, result });
  }
  return out;
}

type Inviter = (m: GroupMember) => Promise<"sent" | "in">;

async function slackInviter(all: GroupMember[], targets: GroupMember[], newLink?: SlackLink): Promise<Inviter> {
  // 명단을 못 읽은 채 보내면 이미 있는 사람에게도 간다.
  const users = await slackUsers();
  if (!users) throw new ApiError("INTERNAL_ERROR", "Slack 명단을 읽지 못했습니다. 잠시 후 다시 시도하세요.");
  const inSlack = matchSlackUsers(all, users);
  if (newLink) await write("slack-invite-link", newLink);
  const link = newLink ?? (await read<SlackLink>("slack-invite-link"));
  if (targets.some((m) => !inSlack.has(m.id)) && !isLinkAlive(link)) throw new ApiError("VALIDATION_ERROR", "Slack 초대 링크가 없거나 만료됐습니다. 새 링크를 넣으세요.");
  const [mail, sent] = await Promise.all([loadInviteMail(), read<Sent>("invite-sent")]);
  const nextSent: Sent = { ...sent };
  const from = sender();
  return async (m) => {
    if (inSlack.has(m.id)) return "in";
    const values = { 이름: m.name, 기수: `${m.cohort ?? ""}기`, "초대 링크": link!.url, 만료일: koreanDate(link!.expiresOn) };
    await sendMail(from.address, { from, to: { name: m.name, address: m.email }, subject: fillMail(mail.subject, values), text: fillMail(mail.body, values) });
    nextSent[m.email.toLowerCase()] = new Date().toISOString();
    await write("invite-sent", nextSent).catch((err) => console.error("[invite] 보낸 기록 실패", err));
    return "sent";
  };
}

async function driveInviter(): Promise<Inviter> {
  const folder = await readDriveFolder().catch((err) => {
    console.error("[invite] 드라이브 폴더를 읽지 못했습니다", err);
    return null;
  });
  if (!folder?.canShare) throw new ApiError("VALIDATION_ERROR", "드라이브 폴더에 초대할 권한이 없습니다. 폴더 공유 설정을 확인하세요.");
  return async (m) => {
    if (emailsOf(m).some((email) => folder.emails.has(email))) return "in";
    await addToDrive(m.email);
    return "sent";
  };
}
