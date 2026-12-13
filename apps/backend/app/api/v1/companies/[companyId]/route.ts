import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { ApiError } from "@/dh/lib/errors";
import { successBody } from "@/dh/lib/listup/errors";
import { prisma } from "@/lib/prisma";
import { serializeCompany } from "@/dh/lib/serializers/company";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import { parseInput } from "@/dh/lib/crm/engagement";

// GET /companies/{id} — 명세 §6.7의 기업 식별 정보 조회.
// 예전에 여기서 같이 내려주던 발송용 필드(product·제외 플래그·과거 협업 등)는
// GET /outreaches/{id}의 company 하위 객체로 옮겼다.
export const GET = withListupApiHandler<{ companyId: string }>(async (_req, { params }) => {
  const company = await prisma.company.findUnique({ where: { id: params.companyId } });
  if (!company) throw new ApiError("NOT_FOUND", "기업을 찾을 수 없습니다.");

  return { body: successBody(serializeCompany(company)) };
});

const patchInput = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    aliases: z.array(z.string().trim().min(1).max(200)).max(30).optional(),
    // 홈페이지와 다른 메일 도메인(수주 메일함이 회신을 이 기업에 잇는다).
    emailDomains: z.array(z.string().trim().toLowerCase().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/)).max(20).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0);

// PATCH /companies/{id} — 기업 관리에서 기업명·별칭·메일 도메인·한 줄 설명을 고친다. 대외협력 팀원 누구나 고칠 수 있다.
// 별칭은 기업명과 같거나 겹치는 값을 빼고 저장한다. 같은 이름의 다른 기업이 있으면 sameName으로 알려
// 화면이 합치기를 권하게 한다(막지는 않는다).
export const PATCH = withListupApiHandler<{ companyId: string }>(async (req, { member, params }) => {
  requireExternalReader(member);
  const input = parseInput(patchInput, await req.json().catch(() => null), "기업 정보를 다시 확인해주세요.");
  const current = await prisma.company.findUnique({ where: { id: params.companyId }, select: { name: true, aliases: true } });
  if (!current) throw new ApiError("NOT_FOUND", "기업을 찾을 수 없습니다.");
  const name = input.name ?? current.name;
  const key = (s: string) => s.replace(/\s+/g, "").toLocaleLowerCase();
  const aliases = input.aliases
    ? [...new Map(input.aliases.filter((a) => key(a) !== key(name)).map((a) => [key(a), a])).values()]
    : undefined;
  const company = await prisma.company.update({
    where: { id: params.companyId },
    data: {
      name,
      ...(aliases ? { aliases } : {}),
      ...(input.emailDomains ? { emailDomains: [...new Set(input.emailDomains)] } : {}),
      ...(input.description !== undefined ? { product: input.description || null } : {}),
      version: { increment: 1 },
    },
  });
  const sameName = input.name
    ? await prisma.company.findMany({
        where: { id: { not: company.id }, name: { equals: name, mode: "insensitive" } },
        select: { id: true, name: true },
        take: 5,
      })
    : [];
  return { body: successBody({ ...serializeCompany(company), description: company.product, sameName }) };
});
