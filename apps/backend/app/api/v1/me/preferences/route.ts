import { withApiHandler } from "@/portal/lib/apiHandler";
import { ApiError, successBody } from "@/portal/lib/errors";
import { memberPreferencesSchema, mergePreferences, readPreferences } from "@/portal/lib/memberPreferences";
import { prisma } from "@/lib/prisma";

// GET/PATCH /api/v1/me/preferences — 내 화면 설정(라이트·다크, 장식 테마). 폰과 컴퓨터에서 같게 보이도록 계정에 둔다.
// "다른 권한으로 보기" 중에는 프론트가 부르지 않는다(lib/accountPrefs.ts).
export const GET = withApiHandler(async (_req, { member, requestId }) => {
  const row = await prisma.memberPreference.findUnique({ where: { memberId: member.id } });
  return { body: successBody(readPreferences(row?.data), requestId) };
});

export const PATCH = withApiHandler(async (req, { member, requestId }) => {
  const parsed = memberPreferencesSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "화면 설정 형식이 맞지 않습니다.");
  const saved = await prisma.$transaction(async (tx) => {
    const row = await tx.memberPreference.findUnique({ where: { memberId: member.id } });
    const data = mergePreferences(row?.data, parsed.data);
    await tx.memberPreference.upsert({
      where: { memberId: member.id },
      create: { memberId: member.id, data },
      update: { data },
    });
    return data;
  });
  return { body: successBody(saved, requestId) };
});
