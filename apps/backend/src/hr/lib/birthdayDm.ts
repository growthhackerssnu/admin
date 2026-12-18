import { prisma } from "@/lib/prisma";
import { slackApi } from "./slack";
import { todaysBirthdays, type BirthdayPerson } from "./birthdays";

// 매일 08:30 KST: 오늘 생일인 활동 회원(acting)이 있으면, 생일 당사자를 뺀 모든 활동 회원에게 슬랙 DM으로 알린다.
// 당사자는 @멘션으로 넣어 DM에서 바로 눌러 축하할 수 있게 한다(슬랙 계정을 못 찾으면 이름만).
const norm = (id: string) => id.replace(/-/g, "");

export function birthdayDmText(names: string[]) {
  return `:birthday: 오늘은 ${names.map((n) => `${n}님`).join(", ")}의 생일이에요! 축하의 한마디 건네 보세요 :tada:`;
}

async function slackIdOf(email: string): Promise<string | null> {
  const found = (await slackApi("users.lookupByEmail", { email }).catch(() => null)) as { user?: { id?: string } } | null;
  return found?.user?.id ?? null;
}

/** onlyTo: 시험용 — 이 이메일들에게만 보낸다. people: 시험용 생일자(없으면 오늘 생일자). */
export async function sendBirthdayDms(now = new Date(), opts: { onlyTo?: string[]; people?: Pick<BirthdayPerson, "notionPageId" | "name">[] } = {}) {
  // 알럼나이 생일은 DM에서 뺀다 — DM은 acting 전원에게 간다.
  const people = opts.people ?? (await todaysBirthdays(now)).filter((p) => p.acting);
  if (!people.length) return { birthdays: 0, sent: 0 };
  const acting = await prisma.member.findMany({
    where: { role: "acting", active: true },
    select: { email: true, claimedPersonEntry: { select: { notionPageId: true } } },
  });
  const born = new Set(people.map((p) => norm(p.notionPageId)));
  const birthdayEmails = acting.filter((m) => m.claimedPersonEntry && born.has(norm(m.claimedPersonEntry.notionPageId))).map((m) => m.email);
  // 멘션: 생일자 이메일 → 슬랙 id. 못 찾으면 이름.
  const mentions = await Promise.all(
    people.map(async (p) => {
      const member = acting.find((m) => m.claimedPersonEntry && norm(m.claimedPersonEntry.notionPageId) === norm(p.notionPageId));
      const id = member && (await slackIdOf(member.email));
      return id ? `<@${id}>` : p.name;
    }),
  );
  const text = birthdayDmText(mentions);
  const recipients = opts.onlyTo ?? acting.map((m) => m.email).filter((email) => !birthdayEmails.includes(email));
  let sent = 0;
  for (const email of recipients) {
    const id = await slackIdOf(email);
    if (!id) continue;
    const res = await slackApi("chat.postMessage", { channel: id, text }).catch(() => ({ ok: false }));
    if (res.ok) sent += 1;
  }
  return { birthdays: people.length, sent };
}
