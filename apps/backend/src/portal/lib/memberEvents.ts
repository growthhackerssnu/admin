import { z } from "zod";
import { prisma } from "@/lib/prisma";

// 회원 활동 기록(core.member_events). 프론트가 페이지 조회와 성공한 저장·제출·삭제 요청을 모아 보내고,
// 마스터가 회원 관리에서 본다. 180일이 지나면 지운다.
export const MEMBER_EVENT_RETENTION_DAYS = 180;

export const memberEventsSchema = z.object({
  events: z
    .array(
      z.object({
        type: z.enum(["page_view", "action"]),
        path: z.string().min(1).max(300),
        label: z.string().max(200).optional(),
        at: z.string().datetime().optional(),
      }),
    )
    .min(1)
    .max(50),
});

// 브라우저 시계는 믿지 않는다 — 한 시간 안쪽이고 미래가 아닐 때만 그 순서를 쓰고, 아니면 받은 시각.
export function eventTime(at: string | undefined, now: Date) {
  const t = at ? new Date(at) : null;
  if (!t || t > new Date(now.getTime() + 60_000) || t < new Date(now.getTime() - 3_600_000)) return now;
  return t;
}

export async function deleteOldMemberEvents(now = new Date()) {
  const cutoff = new Date(now.getTime() - MEMBER_EVENT_RETENTION_DAYS * 86_400_000);
  const { count } = await prisma.memberEvent.deleteMany({ where: { at: { lt: cutoff } } });
  return { deleted: count };
}
