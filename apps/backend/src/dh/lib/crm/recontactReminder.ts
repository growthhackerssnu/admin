import { prisma } from "@/lib/prisma";
import { kstMidnight } from "@/opsTasks/rules";
import { ownerIdsOf, parseDate } from "./engagement";

// 재연락 알림: "3개월 뒤 다시 연락" 같은 약속을 대협 팀 홈 업무로 건다. 담당자(공동 담당 포함)에게 배정되어
// 그날 1주 전부터 사이드바 대협 팀 홈에 숫자가 뜬다(opsTasks dueSoonCounts). 컨택의 재연락 날짜(recontactOn)도 같이 맞춰
// 그날 전까지는 "재컨택할 곳"에 다시 뜨지 않는다. 같은 기업의 끝나지 않은 재연락 업무가 있으면 새로 만들지 않고 날짜만 옮긴다.
export async function scheduleRecontact(engagementId: string, date: string, memberId: string) {
  const e = await prisma.engagement.findUniqueOrThrow({ where: { id: engagementId }, select: { ownerId: true, coOwnerIds: true, company: { select: { name: true } } } });
  const title = `${e.company.name} 재연락`;
  const data = { startsAt: kstMidnight(date), endsAt: null, allDay: true, assigneeIds: ownerIdsOf(e) };
  const open = await prisma.opsTask.findFirst({ where: { title, teams: { has: "DH" }, status: { not: "done" } }, select: { id: true } });
  await prisma.$transaction([
    prisma.engagement.update({ where: { id: engagementId }, data: { recontactOn: parseDate(date) } }),
    open
      ? prisma.opsTask.update({ where: { id: open.id }, data })
      : prisma.opsTask.create({ data: { ...data, title, kind: "work", teams: ["DH"], createdById: memberId } }),
  ]);
}
