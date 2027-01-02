import { withApiHandler } from "@/portal/lib/apiHandler";
import { canInviteMembers, requireAdmin } from "@/portal/lib/auth";
import { z } from "zod";
import { ApiError, successBody } from "@/portal/lib/errors";
import { prisma } from "@/lib/prisma";
import { sortOpsRoles } from "@/portal/lib/opsRoles";
import { inviteMembers } from "@/portal/lib/registerMember";
import { photoFinder } from "@/hr/lib/memberPhotos";
import { getPeopleList } from "@/hr/lib/peopleCache";
import { pastOpsRoles } from "@/portal/lib/notionOpsRoles";

// GET /api/v1/admin/members — 회원 명단(admin 전용). 관리 화면용으로
// role·운영팀 직책·활성여부·가입일·최근 접속일·기수(있으면)를 내려준다.
//
// opsRoles는 acting에게만 있다(직책 하나까지 + 팀원 여럿, 표시 순서대로). 직책의 cohort는
// 그 직책의 운영팀 기수이고, 옛 데이터라 모르면 null이다. acting인데 빈 배열이면 아직
// 직책을 지정하지 않은 회원이다 — 화면에서 "미지정"으로 보인다.
//
// pastRoles는 노션 명단의 직책·소속팀 이력이다(알럼나이도 있다. 권한과는 상관없다). unregistered는 이력이 있지만
// 아직 회원이 아닌 사람으로, 전체 보기에서 직책으로 거를 때 같이 보인다.
export const GET = withApiHandler(async (req, { member, requestId }) => {
  requireAdmin(member);

  const { searchParams } = new URL(req.url);
  const limit = Math.min(Number(searchParams.get("limit") ?? 100), 200);
  const cursor = searchParams.get("cursor");

  const [rows, people, claimed] = await Promise.all([
    prisma.member.findMany({
      // 마스터 계정은 명단에 보이지 않는다.
      where: { master: false },
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      orderBy: { createdAt: "desc" },
      include: { claimedPersonEntry: { select: { cohort: true, notionPageId: true } }, opsRoles: true },
    }),
    // 그핵드인 명단을 못 읽어도 회원은 보인다(사진·이력만 빠진다).
    getPeopleList().catch(() => []),
    prisma.peopleDirectory.findMany({ where: { claimedByMemberId: { not: null } }, select: { notionPageId: true } }),
  ]);
  const photo = photoFinder(people);
  const past = pastOpsRoles(people, claimed.map((row) => row.notionPageId));

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;

  return {
    body: successBody(
      {
        items: page.map((m) => ({
          id: m.id,
          displayName: m.displayName,
          cohort: m.claimedPersonEntry?.cohort ?? null,
          // 그핵드인 프로필(인증한 회원만)과 사진 — 이름 옆 동그란 사진·프로필 링크.
          personId: m.claimedPersonEntry?.notionPageId ?? null,
          photo: m.claimedPersonEntry ? photo(m.claimedPersonEntry.notionPageId) : null,
          email: m.email,
          role: m.role,
          // 관리자 계정은 마스터만 바꿀 수 있다(role·비활성화 API와 같은 규칙).
          locked: m.role === "admin" && !member.master,
          // 본인 행 — 삭제(비활성화) API가 본인을 막으므로 화면에서 고르지 못하게 한다.
          self: m.id === member.id,
          opsRoles: sortOpsRoles(m.opsRoles).map((r) => ({ opsRole: r.opsRole, cohort: r.cohort })),
          pastRoles: m.claimedPersonEntry ? past.of(m.claimedPersonEntry.notionPageId) : [],
          active: m.active,
          createdAt: m.createdAt.toISOString(),
          lastLoginAt: m.lastLoginAt?.toISOString() ?? null,
        })),
        unregistered: past.unregistered,
        nextCursor: hasMore ? page[page.length - 1]!.id : null,
        // 관리자로 올리기(POST /admin/members/promote)는 마스터만.
        canPromote: member.master,
        // 회원 활동 기록(GET /admin/members/:id/events)도 마스터만.
        canViewActivity: member.master,
      },
      requestId,
    ),
  };
});

const inviteSchema = z.object({
  people: z
    .array(
      z.object({
        email: z.string().trim().toLowerCase().email("이메일 형식이 아닌 줄이 있습니다."),
        name: z.string().trim().min(1, "이름이 빈 줄이 있습니다."),
        cohort: z.coerce.number().int().min(1, "기수를 숫자로 입력하세요."),
      }),
    )
    .min(1, "초대할 사람을 한 명 이상 적어 주세요.")
    .max(100, "한 번에 100명까지 초대할 수 있습니다."),
});

// POST /api/v1/admin/members — 회원 일괄 초대(관리자·회장·부회장·총무·HR 팀장, canInviteMembers). 한 사람마다 그핵드인 프로필(DB 원본 + Notion 사본
// 페이지)과 회원을 만들고(명단에 이미 있는 사람은 그 줄에 연결) Supabase 초대 메일을 보낸다(src/portal/lib/registerMember.ts). 결과는 사람마다 돌려준다.
export const POST = withApiHandler(async (req, { member, requestId }) => {
  if (!canInviteMembers(member))
    throw new ApiError("FORBIDDEN", "회원 초대는 관리자·회장·부회장·총무·HR 팀장만 할 수 있습니다.");
  const parsed = inviteSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "입력값을 확인하세요.");
  const emails = parsed.data.people.map((p) => p.email);
  if (new Set(emails).size !== emails.length) throw new ApiError("VALIDATION_ERROR", "같은 이메일이 두 번 들어 있습니다.");
  return { status: 201, body: successBody({ results: await inviteMembers(parsed.data.people) }, requestId) };
});
