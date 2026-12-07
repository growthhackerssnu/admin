import { withApiHandler } from "@/dh/lib/apiHandler";
import { listBody } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";
import { loadPhotoFinder } from "@/hr/lib/memberPhotos";
import { externalLeadId, externalTeamWhere } from "@/dh/lib/crm/engagement";

// GET /members?active&team
// 담당자 선택용 짧은 목록이라 페이지네이션하지 않는다 — page는 형식을 맞추기 위해 싣는다.
// team=external이면 지금 대외협력 팀장·팀원인 활동 회원만 준다(담당자·사전조사 담당자 고르기용).
export const GET = withApiHandler(async (req) => {
  const { searchParams } = new URL(req.url);
  const activeOnly = searchParams.get("active") !== "false";
  const externalTeam = searchParams.get("team") === "external";

  const [members, photo, leadId] = await Promise.all([
    prisma.member.findMany({
      where: { master: false, ...(externalTeam ? externalTeamWhere : activeOnly ? { active: true } : {}) },
      select: { id: true, displayName: true, claimedPersonEntry: { select: { notionPageId: true } } },
      orderBy: { displayName: "asc" },
    }),
    loadPhotoFinder(),
    externalTeam ? externalLeadId(prisma) : Promise.resolve(null),
  ]);

  return {
    body: listBody(
      // photo: 그핵드인 프로필 사진(이름 옆 동그란 썸네일). 프로필을 인증하지 않았으면 null.
      members.map((m) => ({
        id: m.id,
        displayName: m.displayName,
        photo: m.claimedPersonEntry ? photo(m.claimedPersonEntry.notionPageId) : null,
        // 대외협력팀장: 재수주 컨택의 기본 담당자.
        lead: m.id === leadId,
      })),
      null,
    ),
  };
});
