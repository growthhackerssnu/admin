import { prisma } from "@/lib/prisma";

/** 지원자 검토에 보일 온라인 지원서 현황: 아직 제출 안 한 것, 제출 뒤 고치고 다시 안 낸 것, 확인 메일이 안 나간 것. */
export async function formStatus(cohort: number) {
  const rows = await prisma.recruitForm.findMany({
    where: { cohort },
    select: { email: true, draft: true, version: true, submittedVersion: true, submittedAt: true, receiptMailAt: true, updatedAt: true },
    orderBy: { updatedAt: "desc" },
  });
  return rows.flatMap((r) => {
    const state = !r.submittedAt ? "작성 중" : !r.receiptMailAt ? "확인 메일 실패" : r.version !== r.submittedVersion ? "제출 후 수정 중" : null;
    const draft = (r.draft ?? {}) as { name?: string; track?: string };
    return state ? [{ email: r.email, name: draft.name ?? "", track: draft.track ?? null, state, updatedAt: r.updatedAt }] : [];
  });
}
