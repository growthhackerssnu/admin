import { prisma } from "@/lib/prisma";
import { kstMidnight } from "@/opsTasks/rules";
import { slackApi } from "@/hr/lib/slack";
import { pickSenderRow } from "@/dh/lib/humanReview/messageTemplateStore";
import { loadOperatingCohort } from "@/pr/site";
import { formatDate, ownerIdsOf, parseDate, todayKst } from "./engagement";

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

const APP = "https://admin.ghsnu.com";

/** 슬랙 DM 본문. 기업 이름은 기업 페이지(컨택 상세)로 이어진다. */
export function recontactDmText(rows: { companyId: string; company: string; owners: string[] }[]) {
  const lines = rows.map((r) => `• <${APP}/dh/sales/deal?company=${encodeURIComponent(r.companyId)}|${r.company}>${r.owners.length ? ` (담당 ${r.owners.join(", ")})` : ""}`);
  return `:telephone_receiver: 오늘 재연락하기로 한 기업이 ${rows.length}곳 있어요.\n${lines.join("\n")}`;
}

/** 매일 아침: 재연락 날짜가 오늘인 컨택을 대외협력팀장에게 슬랙 DM으로 알린다. 없으면 보내지 않는다. */
export async function sendRecontactDigest(now = new Date()) {
  const today = todayKst(now);
  const rows = await prisma.engagement.findMany({
    where: { recontactOn: today },
    select: { companyId: true, ownerId: true, coOwnerIds: true, company: { select: { name: true } } },
    orderBy: { company: { name: "asc" } },
  });
  if (!rows.length) return { date: formatDate(today), sent: 0 };
  // 운영 기수의 대외협력팀장(LLM 한도 알림과 같은 규칙). 그 기수에 없으면 가장 최근 기수.
  const [leads, operating] = await Promise.all([
    prisma.memberOpsRole.findMany({
      where: { opsRole: "external_lead", member: { active: true, role: "acting" } },
      orderBy: { cohort: { sort: "desc", nulls: "last" } },
      select: { cohort: true, member: { select: { email: true } } },
    }),
    loadOperatingCohort(prisma),
  ]);
  const lead = pickSenderRow(leads, operating)?.member;
  if (!lead?.email) throw new Error("대외협력팀장을 찾지 못했습니다.");
  const names = new Map(
    (await prisma.member.findMany({ where: { id: { in: rows.flatMap((r) => ownerIdsOf(r)) } }, select: { id: true, displayName: true } })).map((m) => [m.id, m.displayName]),
  );
  // 같은 기업 컨택이 여럿이면 한 줄로.
  const byCompany = new Map<string, { companyId: string; company: string; owners: string[] }>();
  for (const r of rows) {
    const item = byCompany.get(r.companyId) ?? { companyId: r.companyId, company: r.company.name, owners: [] };
    for (const id of ownerIdsOf(r)) if (names.get(id) && !item.owners.includes(names.get(id)!)) item.owners.push(names.get(id)!);
    byCompany.set(r.companyId, item);
  }
  const user = (await slackApi("users.lookupByEmail", { email: lead.email })) as { user?: { id?: string } };
  if (!user.user?.id) throw new Error("대외협력팀장의 슬랙 계정을 찾지 못했습니다.");
  const res = await slackApi("chat.postMessage", { channel: user.user.id, text: recontactDmText([...byCompany.values()]) });
  if (!res.ok) throw new Error("슬랙 DM을 보내지 못했습니다.");
  return { date: formatDate(today), sent: byCompany.size };
}
