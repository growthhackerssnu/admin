import { prisma } from "@/lib/prisma";
import { dmByEmail } from "./slack";

// 매일 09:00 KST: 오늘 면접이 있는 면접관(Lead·DA·DS·Staff)에게 슬랙 DM — 내 면접 시각·역할·지원자 링크.
// 지원자 링크는 지원자 검토 > 면접 > 지원자에서 그 지원자를 연다(로그인·권한은 admin이 확인). 메시지에 지원자 개인정보는 이름만.
const APP = "https://admin.ghsnu.com";
const ROLES = [["leadId", "Lead"], ["daId", "DA"], ["dsId", "DS"], ["staffId", "Staff"]] as const;
const time = (d: Date) => new Date(+d + 9 * 3600_000).toISOString().slice(11, 16);

export type InterviewLine = { at: Date; applicantId: string; name: string; track: string | null; role: string };

export function interviewDmText(lines: InterviewLine[]) {
  const rows = lines
    .sort((a, b) => +a.at - +b.at)
    .map((l) => `• *${time(l.at)}* <${APP}/hr/recruit?tab=interview&iview=applicants&a=${encodeURIComponent(l.applicantId)}|${l.name}>${l.track ? ` (${l.track})` : ""} · ${l.role}`);
  return `:clipboard: 오늘 면접이 ${lines.length}건 있어요.\n${rows.join("\n")}`;
}

export async function sendInterviewBriefs(now = new Date()) {
  const kst = new Date(+now + 9 * 3600_000).toISOString().slice(0, 10);
  const start = new Date(`${kst}T00:00:00+09:00`);
  const rows = await prisma.recruitInterview.findMany({
    where: { startsAt: { gte: start, lt: new Date(+start + 86_400_000) }, applicant: { OR: [{ decision: null }, { decision: { not: "서류 불합격" } }] } },
    select: { startsAt: true, leadId: true, daId: true, dsId: true, staffId: true, applicant: { select: { id: true, name: true, track: true } } },
  });
  const byMember = new Map<string, InterviewLine[]>();
  for (const r of rows)
    for (const [key, role] of ROLES) {
      const id = r[key];
      if (id) byMember.set(id, [...(byMember.get(id) ?? []), { at: r.startsAt!, applicantId: r.applicant.id, name: r.applicant.name, track: r.applicant.track, role }]);
    }
  if (!byMember.size) return { interviews: 0, sent: 0 };
  const members = await prisma.member.findMany({ where: { id: { in: [...byMember.keys()] }, active: true }, select: { id: true, email: true } });
  let sent = 0;
  for (const m of members) if (m.email && (await dmByEmail(m.email, interviewDmText(byMember.get(m.id)!)))) sent += 1;
  return { interviews: rows.length, sent };
}
