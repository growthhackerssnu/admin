import { prisma } from "@/lib/prisma";

// 자동으로 남긴 메일 활동("받은 메일: …"·"보낸 메일: …")을 원본 Gmail 대화로 잇는다.
// 활동에는 메일 id가 없지만, 메일 분류 기록(dh.mail_triage)의 받은 시각이 활동 시각과 같고 제목이 본문에 들어 있다.
// 손으로 남긴 메일 기록은 원본을 알 수 없어 링크가 없다.
type MailActivity = { id: string; type: string; body: string | null; occurredAt: Date };
type TriageRow = { threadId: string; receivedAt: Date; subject: string };
const AUTO_MAIL = /^(받은|보낸) 메일: /;

/** 메일함 주인으로 로그인된 계정을 골라 그 대화를 바로 연다. */
export const gmailThreadUrl = (user: string, threadId: string) =>
  `https://mail.google.com/mail/?authuser=${encodeURIComponent(user)}#all/${threadId}`;

export function matchMailLinks(activities: MailActivity[], rows: TriageRow[], user: string) {
  const links = new Map<string, string>();
  for (const a of activities) {
    if (a.type !== "email" || !AUTO_MAIL.test(a.body ?? "")) continue;
    const text = a.body!.replace(AUTO_MAIL, "");
    const row = rows.find((r) => r.receivedAt.getTime() === a.occurredAt.getTime() && text.startsWith(r.subject.slice(0, 200)));
    if (row) links.set(a.id, gmailThreadUrl(user, row.threadId));
  }
  return links;
}

export async function mailLinks(activities: MailActivity[], user = process.env.MAIL_TRIAGE_USER?.trim()) {
  const mails = activities.filter((a) => a.type === "email" && AUTO_MAIL.test(a.body ?? ""));
  if (!user || !mails.length) return new Map<string, string>();
  const rows = await prisma.dhMailTriage.findMany({
    where: { receivedAt: { in: mails.map((a) => a.occurredAt) } },
    select: { threadId: true, receivedAt: true, subject: true },
  });
  return matchMailLinks(mails, rows, user);
}
