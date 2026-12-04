import { prisma } from "@/lib/prisma";
import { slackApi } from "@/hr/lib/slack";
import { ownerIdsOf, todayKst } from "./engagement";
import { notionPageUrl } from "./notionPipelineMap";
import type { PreResearch } from "./preResearch";

// 매일 09:00 KST: 오늘 미팅을 #대외협력-수주-메일함에 한 번에 올린다 — 미팅 시각·기업, 사전조사 한 줄과 사전조사 페이지(컨택 상세·노션).
// 미팅마다 참석자(우리 쪽)와 그 컨택 담당자를 태그한다. 사전조사가 없으면 컨택 상세에서 돌리라고 적는다. 미팅이 없으면 올리지 않는다.
const APP = "https://admin.ghsnu.com";
export const MEETING_CHANNEL_ID = process.env.SLACK_MEETING_CHANNEL_ID ?? "C0BMU2J809J"; // #대외협력-수주-메일함
const time = (d: Date) => new Date(+d + 9 * 3600_000).toISOString().slice(11, 16);

/** 슬랙 계정을 못 찾은 사람은 이름으로 적는다(태그 없이). */
export type MeetingLine = { at: Date; company: string; companyId: string; engagementId: string; oneLiner: string | null; notionUrl: string | null; people: string[] };

export function meetingChannelText(lines: MeetingLine[]) {
  const rows = [...lines]
    .sort((a, b) => +a.at - +b.at)
    .map((m) => {
      const page = `${APP}/dh/sales/deal?company=${encodeURIComponent(m.companyId)}&id=${encodeURIComponent(m.engagementId)}`;
      const research = m.oneLiner ? `사전조사: ${m.oneLiner}` : "사전조사 아직 없음 — 컨택 상세에서 돌릴 수 있어요";
      const who = m.people.length ? ` · ${m.people.join(" ")}` : "";
      return `• *${time(m.at)}* <${page}|${m.company}>${m.notionUrl ? ` · <${m.notionUrl}|노션>` : ""}${who}\n   ${research}`;
    });
  return `:handshake: 오늘 미팅 ${lines.length}건\n${rows.join("\n")}`;
}

async function slackTag(email: string | null, name: string) {
  if (!email) return name;
  const found = (await slackApi("users.lookupByEmail", { email }).catch(() => null)) as { user?: { id?: string } } | null;
  return found?.user?.id ? `<@${found.user.id}>` : name;
}

export async function sendMeetingBriefs(now = new Date(), channel = MEETING_CHANNEL_ID) {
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
  if (!meetings.length) return { meetings: 0, posted: false };
  const ids = [...new Set(meetings.flatMap((m) => [...(m.ourAttendeeIds ?? []), ...ownerIdsOf(m.engagement)]))];
  const members = await prisma.member.findMany({ where: { id: { in: ids } }, select: { id: true, email: true, displayName: true } });
  const tags = new Map(await Promise.all(members.map(async (m) => [m.id, await slackTag(m.email, m.displayName)] as const)));
  const lines: MeetingLine[] = meetings.map((m) => {
    const e = m.engagement;
    return {
      at: m.occurredAt,
      company: e.company.name,
      companyId: e.companyId,
      engagementId: e.id,
      oneLiner: (e.preResearch as PreResearch | null)?.oneLiner ?? null,
      notionUrl: e.notionPageId ? notionPageUrl(e.notionPageId) : null,
      people: [...new Set([...(m.ourAttendeeIds ?? []), ...ownerIdsOf(e)])].flatMap((id) => (tags.has(id) ? [tags.get(id)!] : [])),
    };
  });
  const res = await slackApi("chat.postMessage", { channel, text: meetingChannelText(lines), unfurl_links: false });
  return { meetings: meetings.length, posted: Boolean(res.ok) };
}
