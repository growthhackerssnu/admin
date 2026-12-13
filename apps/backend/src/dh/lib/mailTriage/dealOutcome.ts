// 수주 메일(받은 것·우리가 보낸 것)이 프로젝트 확정이나 무산을 분명히 말하면 컨택 단계를 그대로 옮긴다.
// 사람에게 묻지 않는다(2026-12-13 Jay: "슬랙으로 굳이 묻지 말고 알아서 옮기도록"). 대신 근거 문장을 컨택 활동에 남겨
// 잘못 옮겼으면 사람이 보고 되돌릴 수 있게 한다. 판단은 Gemini(대협봇과 같은 모델·한도·사용량 기록).
import type { Prisma } from "@/generated/prisma";
import { changeEngagementStage, engagementStage, type StageInput } from "@/dh/lib/crm/engagement";
import { lostReasons, type LostReason } from "@/dh/lib/crm/sales";
import { runStructuredOutput } from "@/dh/lib/listup/gemini";
import { transitionOutcome } from "@/dh/lib/humanReview/outcome";
import { latestReply, type ParsedMail } from "./parse";

export type DealOutcome = { outcome: "won" | "lost" | "none"; lostReason: LostReason | null; evidence: string };
type Direction = "received" | "sent";

const NONE: DealOutcome = { outcome: "none", lostReason: null, evidence: "" };
/** 아직 열려 있는 단계에서만 옮긴다. 확정·완료·무산은 사람이 다시 연다. */
const OPEN = new Set(["contacted", "discussing"]);

const SCHEMA = {
  type: "object",
  properties: {
    outcome: { type: "string", enum: ["won", "lost", "none"] },
    lostReason: { type: "string", enum: [...lostReasons, "none"] },
    evidence: { type: "string" },
  },
  required: ["outcome", "lostReason", "evidence"],
};

export function outcomePrompt(input: { direction: Direction; companyName: string; subject: string; body: string }) {
  const who =
    input.direction === "received"
      ? `${input.companyName}이(가) 그로스해커스(서울대 학회, 기업과 산학 프로젝트를 한다)에 보낸 메일`
      : `그로스해커스(서울대 학회, 기업과 산학 프로젝트를 한다)가 ${input.companyName}에 보낸 메일`;
  return `아래는 ${who}이다. 이 메일이 두 쪽의 산학 프로젝트 진행 여부를 분명히 정하는지 판단하라.

- won: 프로젝트를 하기로 확정했다고 분명히 말한다. 예: "참여하는 것으로 확정", "진행하겠습니다", "계약 진행하시죠".
- lost: 이번 프로젝트를 하지 않기로 분명히 말한다(어느 쪽이 거절하든). 예: "이번에는 어렵겠습니다", "진행하지 않기로", "다음 기회에".
- none: 그 밖의 모든 경우. 일정 조율, 자료 요청, 검토 중, 긍정적이지만 아직 정하지 않음, 미팅 한 번만 거절, 애매함은 모두 none이다.
확신이 없으면 none이다.

lostReason은 lost일 때만 고른다(아니면 none): cost(비용), no_data(데이터가 없거나 적음), their_side(회사 사정·일정), no_reply(답 없음), other(기타).
evidence는 판단 근거가 된 메일 속 문장을 그대로 한 문장 옮긴다. none이면 빈 문자열.

제목: ${input.subject}
본문(인용된 이전 메일은 뺐다):
${input.body.slice(0, 6000)}`;
}

/** 실패(한도 초과·네트워크)는 none으로 본다: 단계를 안 옮길 뿐 메일 기록은 그대로 남는다. */
export async function judgeDealOutcome(
  mail: ParsedMail,
  direction: Direction,
  companyName: string,
  run = runStructuredOutput<{ outcome: string; lostReason: string; evidence: string }>,
): Promise<DealOutcome> {
  const body = latestReply(mail.text);
  if (!body && !mail.subject) return NONE;
  try {
    const { value } = await run(outcomePrompt({ direction, companyName, subject: mail.subject, body }), SCHEMA, {
      operation: "mail_deal_outcome",
    });
    if (value.outcome !== "won" && value.outcome !== "lost") return NONE;
    const lostReason = value.outcome === "lost" ? ((lostReasons as readonly string[]).includes(value.lostReason) ? (value.lostReason as LostReason) : "other") : null;
    return { outcome: value.outcome, lostReason, evidence: value.evidence.trim().slice(0, 500) };
  } catch (error) {
    console.error("[mail-triage] deal outcome judge failed", mail.id, error);
    return NONE;
  }
}

/** 판단할 만한 컨택인가: 열린 단계일 때만(LLM 호출을 아낀다). */
export const isOpenStage = (input: StageInput) => OPEN.has(engagementStage(input));

/**
 * 판단 결과대로 단계를 옮기고 근거를 메모로 남긴다. 옮겼으면 true.
 * 대협봇 컨택은 수주 결과(won·rejected)도 같이 바꿔 두 화면이 어긋나지 않게 한다.
 */
export async function applyDealOutcome(
  tx: Prisma.TransactionClient,
  engagement: { id: string; outreachId: string | null } & StageInput,
  verdict: DealOutcome,
  ctx: { actorId: string; at: Date; direction: Direction; subject: string },
): Promise<boolean> {
  if (verdict.outcome === "none" || !OPEN.has(engagementStage(engagement))) return false;
  const to = verdict.outcome === "won" ? "won" : "closed";
  if (verdict.outcome === "lost") await tx.engagement.update({ where: { id: engagement.id }, data: { lostReason: verdict.lostReason } });
  const label = verdict.outcome === "won" ? "확정" : "무산";
  const mailWord = ctx.direction === "received" ? "받은 메일" : "보낸 메일";
  if (engagement.outreachId) {
    const outreach = await tx.outreach.findUnique({ where: { id: engagement.outreachId }, select: { outcomeStatus: true, version: true } });
    const target = verdict.outcome === "won" ? "won" : "rejected";
    if (outreach && outreach.outcomeStatus !== target)
      await transitionOutcome(tx, {
        outreachId: engagement.outreachId,
        expectedVersion: outreach.version,
        from: outreach.outcomeStatus,
        to: target,
        source: "manual",
        actorId: ctx.actorId,
        note: `${mailWord}을 보고 자동으로 ${label}`,
      });
  }
  // 결과를 먼저 바꾸고 단계를 지금 시각으로 바꾼다(대협봇 컨택은 둘 중 새것을 보이는데, 어느 쪽이든 같은 단계다).
  await changeEngagementStage(tx, engagement, to, ctx.actorId);
  await tx.engagementActivity.create({
    data: {
      engagementId: engagement.id,
      type: "note",
      body: `${mailWord}을 보고 자동으로 ${label}(으)로 옮김 — "${verdict.evidence || ctx.subject}"`.slice(0, 2000),
      occurredAt: ctx.at,
      authorId: ctx.actorId,
    },
  });
  return true;
}
