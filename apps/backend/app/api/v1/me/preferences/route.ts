import { withApiHandler } from "@/portal/lib/apiHandler";
import { ApiError, successBody } from "@/portal/lib/errors";
import { memberPreferencesSchema, mergePreferences, readPreferences } from "@/portal/lib/memberPreferences";
import { prisma } from "@/lib/prisma";

// GET/PATCH /api/v1/me/preferences — 내 화면 설정(라이트·다크, 장식 테마). 폰과 컴퓨터에서 같게 보이도록 계정에 둔다.
// 다른 권한(role·직책)으로 볼 때 프론트는 X-View-As: off로 불러 진짜 내 설정을 쓴다.
// 마스터가 특정 회원으로 볼 때("member:<id>")는 그 헤더 그대로 GET해서 그 회원 설정을 화면에만 적용한다(lib/accountPrefs.ts).
// 남의 설정을 바꾸면 안 되니 그때의 PATCH는 막는다.
export const GET = withApiHandler(async (_req, { member, requestId }) => {
  const row = await prisma.memberPreference.findUnique({ where: { memberId: member.id } });
  return { body: successBody(readPreferences(row?.data), requestId) };
});

export const PATCH = withApiHandler(async (req, { member, requestId }) => {
  if (req.headers.get("x-view-as")?.startsWith("member:")) {
    throw new ApiError("FORBIDDEN", "다른 회원으로 보는 중에는 화면 설정을 바꿀 수 없습니다.");
  }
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
