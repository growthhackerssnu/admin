import { withApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { getPeopleList } from "@/hr/lib/peopleCache";
import { prisma } from "@/lib/prisma";

// GET /api/v1/people — 디렉토리(/hr) 화면의 목록·검색·필터가 전부 이 응답
// 하나로 처리된다(ARCHITECTURE.md §12.2). 검색어나 필터 값을 쿼리 파라미터로
// 안 받는 이유: 281명 규모에선 서버가 필터링해줄 필요가 없고, 프런트가 전체를
// 한 번 받아서 메모리에서 걸러내는 쪽이 훨씬 단순하다(DB_SCHEMA_HR.md §2.1).
// actingCohorts: 지금 활동 중(acting)인 회원이 있는 기수 — 디렉토리가 그 기수에만 초록 점을 찍는다.
export const GET = withApiHandler(async (_req, { requestId }) => {
  const [people, acting] = await Promise.all([
    getPeopleList(),
    prisma.member.findMany({
      where: { role: "acting", active: true, claimedPersonEntry: { isNot: null } },
      select: { claimedPersonEntry: { select: { cohortNormalized: true } } },
    }),
  ]);
  const actingCohorts = [...new Set(acting.map((m) => Number(m.claimedPersonEntry?.cohortNormalized)).filter((c) => Number.isInteger(c) && c > 0))];
  return { body: successBody({ people, actingCohorts }, requestId) };
});
