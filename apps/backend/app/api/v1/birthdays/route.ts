import { z } from "zod";
import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { todaysBirthdays, visibleBirthdays } from "@/hr/lib/birthdays";
import { loadPhotoFinder } from "@/hr/lib/memberPhotos";
import { getPeopleList } from "@/hr/lib/peopleCache";
import { prisma } from "@/lib/prisma";

// GET /api/v1/birthdays — 오늘(한국 시간) 생일인 acting·alumni 회원 [{ notionPageId, name, photo }].
// 그 사람 기수 ±1 기수 회원에게만 준다(보는 사람의 그핵드인 기수로 가른다. 기수를 모르면 아무도 안 준다).
// 사진에 파티 모자를 씌우고, 생일 테마(그날 모두에게 켜진다)가 이름·사진을 띄운다.
// 마스터가 오늘 누군가의 생일 테마를 켰으면(POST) 기수와 상관없이 모두에게 그 사람이 맨 앞에 온다.
const OVERRIDE = "birthday-override";
const kstToday = () => new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
const norm = (id: string) => id.replace(/-/g, "");

export const GET = withApiHandler(async (_req, { member, requestId }) => {
  const [all, photo, setting, mine] = await Promise.all([
    todaysBirthdays(),
    loadPhotoFinder(),
    prisma.appSetting.findUnique({ where: { key: OVERRIDE } }),
    prisma.peopleDirectory.findUnique({ where: { claimedByMemberId: member.id }, select: { cohortNormalized: true } }),
  ]);
  // 마스터 계정은 19기로 본다(Jay 2026-12-17) — 18·19·20기 생일이 보인다. 특정 회원으로 볼 땐 그 회원의 기수.
  const born = visibleBirthdays(all, mine?.cohortNormalized ?? (member.master ? "19" : null));
  const override = setting?.data as { date?: string; notionPageId?: string; name?: string } | undefined;
  const forced =
    override?.date === kstToday() && override.notionPageId && override.name
      ? [{ notionPageId: override.notionPageId, name: override.name }]
      : [];
  const people = [...forced, ...born.filter((p) => !forced.some((f) => norm(f.notionPageId) === norm(p.notionPageId)))];
  return { body: successBody(people.map((p) => ({ notionPageId: p.notionPageId, name: p.name, photo: photo(p.notionPageId) ?? null })), requestId) };
});

// POST /api/v1/birthdays { notionPageId | null } — 마스터 계정만: 오늘 하루 그 사람의 생일 테마를 모두에게 켠다(null이면 끈다).
export const POST = withApiHandler(async (req, { member, requestId }) => {
  if (!member.master) throw new ApiError("FORBIDDEN", "생일 테마는 마스터 계정만 켤 수 있습니다.");
  const parsed = z.object({ notionPageId: z.string().min(1).nullable() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "사람을 고르세요.");
  const { notionPageId } = parsed.data;
  if (!notionPageId) {
    await prisma.appSetting.deleteMany({ where: { key: OVERRIDE } });
    return { body: successBody({ ok: true }, requestId) };
  }
  const person = (await getPeopleList()).find((p) => norm(p.notionPageId) === norm(notionPageId));
  if (!person) throw new ApiError("NOT_FOUND", "그핵드인에서 그 사람을 찾지 못했습니다.");
  const data = { date: kstToday(), notionPageId: person.notionPageId, name: person.name };
  await prisma.appSetting.upsert({ where: { key: OVERRIDE }, create: { key: OVERRIDE, data }, update: { data } });
  return { body: successBody({ ok: true }, requestId) };
});
