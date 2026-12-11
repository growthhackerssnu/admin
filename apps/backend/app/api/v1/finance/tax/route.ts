import { z } from "zod";
import { withApiHandler } from "@/nut/lib/apiHandler";
import { successBody } from "@/nut/lib/errors";
import { canSeeTax } from "@/nut/lib/auth";
import { canEditFinance, parseBody } from "@/nut/lib/respond";
import { getTaxOverview, setTaxInput, TAX_INPUT_KEY } from "@/nut/lib/taxRepository";

// ?fy=2026 (= 2025-12-01 ~ 2026-11-30). 보기는 admin·회장·부회장·총무, 입력값 저장은 그중 총무·admin.
const access = {
  allow: (member: Parameters<typeof canSeeTax>[0], method: string) =>
    canSeeTax(member) && (method === "GET" || canEditFinance(member)),
  message: "세금은 회장단·총무와 관리자만 볼 수 있고, 입력값은 총무와 관리자만 고칠 수 있습니다.",
};

export const GET = withApiHandler(async (req, { requestId }) => {
  const fy = Number(req.nextUrl.searchParams.get("fy")) || null;
  return { body: successBody(await getTaxOverview(fy), requestId) };
}, access);

const key = z.string().regex(TAX_INPUT_KEY);

export const POST = withApiHandler(async (req, { requestId }) => {
  const body = await parseBody(req, z.object({ fy: z.number().int(), key, value: z.number().finite().nonnegative().nullable() }));
  await setTaxInput(body.key, body.value);
  return { body: successBody(await getTaxOverview(body.fy), requestId) };
}, access);
