import { prisma } from "@/lib/prisma";
import type { Person } from "./attendance";
import { normalizeName } from "@/portal/lib/normalize";
import { resolvePerson } from "./people";

/** Slack users.info의 user */
export type SlackProfile = { real_name?: string; profile?: { email?: string; display_name?: string; real_name?: string } };

// Slack 사용자 → 그핵드인 명단의 사람. 이메일이 가입한 회원이면 그 회원의 프로필, 아니면 Slack 이름으로
// 명단에서 찾는다(동명이인은 그날 반기의 기수). 못 찾으면 id 없이 공백을 뺀 Slack 이름.
export async function personOfSlack(user: SlackProfile | undefined, date: string) {
  const email: string | null = user?.profile?.email?.toLowerCase() ?? null;
  const member = email ? await prisma.member.findUnique({ where: { email } }) : null;
  const slackName: string | undefined = member?.displayName ?? user?.profile?.real_name ?? user?.real_name ?? user?.profile?.display_name;
  const claimed = member ? await prisma.peopleDirectory.findUnique({ where: { claimedByMemberId: member.id }, select: { id: true, name: true } }) : null;
  if (claimed) return { id: claimed.id, name: claimed.name, email, member };
  const name = slackName ? normalizeName(slackName) : null;
  const found = await resolvePerson({ name }, date);
  const listed = found.id ? await prisma.peopleDirectory.findUnique({ where: { id: found.id }, select: { name: true } }) : null;
  return { id: found.id, name: listed?.name ?? name, email, member };
}

/** 출석 기록에 넣을 사람 */
export async function attendeeOfSlack(userId: string, user: SlackProfile | undefined, date: string): Promise<Person> {
  const person = await personOfSlack(user, date);
  return { id: person.id, name: person.name ?? userId, email: person.email };
}
