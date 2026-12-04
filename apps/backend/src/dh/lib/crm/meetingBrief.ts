import { prisma } from "@/lib/prisma";
import { dmByEmail } from "@/hr/lib/slack";
import { ownerIdsOf, todayKst } from "./engagement";
import { notionPageUrl } from "./notionPipelineMap";
import type { PreResearch } from "./preResearch";

// 매일 09:00 KST: 오늘 미팅이 있는 대협 팀원에게 슬랙 DM — 미팅 시각·기업, 사전조사 한 줄과 사전조사 페이지(컨택 상세·노션).
// 받는 사람: 미팅 참석자(우리 쪽)와 그 컨택 담당자. 사전조사가 없으면 컨택 상세에서 돌리라고 적는다.
const APP = "https://admin.ghsnu.com";
const time = (d: Date) => new Date(+d + 9 * 3600_000).toISOString().slice(11, 16);

export type MeetingLine = { at: Date; company: string; companyId: string; engagementId: string; oneLiner: string | null; notionUrl: string | null };

export function meetingDmText(lines: MeetingLine[]) {
  const rows = lines
    .sort((a, b) => +a.at - +b.at)
    .map((m) => {
      const page = `${APP}/dh/sales/deal?company=${encodeURIComponent(m.companyId)}&id=${encodeURIComponent(m.engagementId)}`;
      const research = m.oneLiner ? `사전조사: ${m.oneLiner}` : "사전조사 아직 없음 — 컨택 상세에서 돌릴 수 있어요";
      return `• *${time(m.at)}* <${page}|${m.company}>${m.notionUrl ? ` · <${m.notionUrl}|노션>` : ""}\n   ${research}`;
    });
  return `:handshake: 오늘 미팅이 ${lines.length}건 있어요.\n${rows.join("\n")}`;
}

export async function sendMeetingBriefs(now = new Date()) {
  const from = todayKst(now); // KST 자정(UTC로 저장된 값)
  const start = new Date(+from - 9 * 3600_000);
  const meetings = await prisma.engagementActivity.findMany({
    where: { type: "meeting", occurredAt: { gte: start, lt: new Date(+start + 86_400_000) } },
    select: {
      occurredAt: true,
      ourAttendeeIds: true,
      engagement: { select: { id: true, ownerId: true, coOwnerIds: true, notionPageId: true, preResearch: true, companyId: true, company: { select: { name: true } } } },
    },
  });
  const byMember = new Map<string, MeetingLine[]>();
  for (const m of meetings) {
    const e = m.engagement;
    const line: MeetingLine = {
      at: m.occurredAt,
      company: e.company.name,
      companyId: e.companyId,
      engagementId: e.id,
      oneLiner: (e.preResearch as PreResearch | null)?.oneLiner ?? null,
      notionUrl: e.notionPageId ? notionPageUrl(e.notionPageId) : null,
    };
    for (const id of new Set([...(m.ourAttendeeIds ?? []), ...ownerIdsOf(e)])) byMember.set(id, [...(byMember.get(id) ?? []), line]);
  }
  if (!byMember.size) return { meetings: 0, sent: 0 };
  const members = await prisma.member.findMany({ where: { id: { in: [...byMember.keys()] }, active: true }, select: { id: true, email: true } });
  let sent = 0;
  for (const m of members) if (m.email && (await dmByEmail(m.email, meetingDmText(byMember.get(m.id)!)))) sent += 1;
  return { meetings: meetings.length, sent };
}
