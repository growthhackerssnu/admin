import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { successBody } from "@/dh/lib/listup/errors";
import { requireExternalLead } from "@/dh/lib/humanReview/access";
import { mergeCompanies, previewCompanyMerge } from "@/dh/lib/crm/merge";
import { parseInput } from "@/dh/lib/crm/engagement";
import { ApiError } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";

// 기업 합치기 — {companyId}(남는 기업)로 sourceCompanyId(없어지는 기업)를 합친다. 관리자·대외협력 팀장만.
// GET은 옮겨질 기록 수와 막는 이유를 미리 보여 주고, POST가 한 트랜잭션으로 합친다.
export const GET = withListupApiHandler<{ companyId: string }>(async (req, { member, params }) => {
  requireExternalLead(member);
  const sourceId = new URL(req.url).searchParams.get("sourceCompanyId");
  if (!sourceId) throw new ApiError("VALIDATION_ERROR", "합칠 기업을 골라주세요.");
  return { body: successBody(await previewCompanyMerge(prisma, params.companyId, sourceId)) };
});

const input = z.object({ sourceCompanyId: z.string().min(1) }).strict();
export const POST = withListupApiHandler<{ companyId: string }>(async (req, { member, params }) => {
  requireExternalLead(member);
  const { sourceCompanyId } = parseInput(input, await req.json().catch(() => null), "합칠 기업을 골라주세요.");
  const result = await prisma.$transaction((tx) => mergeCompanies(tx, params.companyId, sourceCompanyId), {
    maxWait: 10_000,
    timeout: 30_000,
  });
  return { body: successBody(result) };
});
