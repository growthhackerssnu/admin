import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { successBody } from "@/dh/lib/listup/errors";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import { pipelineStages } from "@/dh/lib/humanReview/pipeline";
import { ApiError } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";

// null이면 사람이 정한 단계를 지우고 기록으로 계산한 단계로 돌아간다.
const input = z.object({ stage: z.enum(pipelineStages).nullable() });

// PATCH /companies/{id}/pipeline-stage — 보드에서 카드를 옮긴다. 노션 보드처럼 대외협력 팀원 누구나 옮길 수 있고
// 누가·언제 옮겼는지 남긴다. 마지막에 옮긴 값이 남는다(버전 검사 없음).
// 발견 쪽 소유인 updated_at을 건드리지 않으려고 Prisma update 대신 SQL로 쓴다.
export const PATCH = withListupApiHandler<{ companyId: string }>(async (req, { member, params }) => {
  requireExternalReader(member);
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "단계를 다시 선택해주세요.");
  const { stage } = parsed.data;
  const setAt = stage ? new Date() : null;
  const setById = stage ? member.id : null;
  const count = await prisma.$executeRaw`
    UPDATE "dh"."companies"
    SET pipeline_stage = ${stage}::"dh"."PipelineStage", pipeline_stage_set_at = ${setAt}, pipeline_stage_set_by_id = ${setById}
    WHERE id = ${params.companyId}`;
  if (count !== 1) throw new ApiError("NOT_FOUND", "기업을 찾을 수 없습니다.");
  return { body: successBody({ companyId: params.companyId, stage, setAt: setAt?.toISOString() ?? null }) };
});
