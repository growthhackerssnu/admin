import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { successBody } from "@/dh/lib/listup/errors";
import { requireExternalReader } from "@/dh/lib/humanReview/access";
import {
  engagementInclude,
  memberNames,
  ownerIdsOf,
  serializeActivity,
  serializeEngagement,
  visibleEngagementWhere,
} from "@/dh/lib/crm/engagement";
import { ApiError } from "@/dh/lib/errors";
import { prisma } from "@/lib/prisma";
import { hasOpsRole } from "@/portal/lib/opsRoles";

// GET /companies/{id}/engagements — 기업 상세의 기업 정보·컨택·활동 기록·상대 담당자 목록.
// ponytail: 한 기업의 컨택·활동은 수십 건이라 페이지 없이 전부 준다. 수백 건이 되면 활동에 커서를 붙인다.
export const GET = withListupApiHandler<{ companyId: string }>(async (_req, { member, params }) => {
  requireExternalReader(member);
  const [company, engagements, activities] = await Promise.all([
    prisma.company.findUnique({
      where: { id: params.companyId },
      select: {
        id: true,
        name: true,
        aliases: true,
        emailDomains: true,
        product: true,
        websiteUrl: true,
        contacts: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            name: true,
            title: true,
            department: true,
            phone: true,
            endpoints: { where: { channel: "email" }, select: { address: true }, take: 1 },
          },
        },
      },
    }),
    prisma.engagement.findMany({
      where: { companyId: params.companyId, ...visibleEngagementWhere },
      include: engagementInclude,
      orderBy: [{ startedAt: "desc" }, { id: "desc" }],
    }),
    prisma.engagementActivity.findMany({
      where: { engagement: { companyId: params.companyId, ...visibleEngagementWhere } },
      orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    }),
  ]);
  if (!company) throw new ApiError("NOT_FOUND", "기업을 찾을 수 없습니다.");
  const names = await memberNames(prisma, [
    ...engagements.flatMap(ownerIdsOf),
    ...activities.flatMap((a) => [a.authorId, ...a.ourAttendeeIds]),
  ]);
  const contactNames = new Map(company.contacts.map((c) => [c.id, c.name]));
  return {
    body: successBody({
      company: {
        id: company.id,
        name: company.name,
        aliases: company.aliases,
        emailDomains: company.emailDomains,
        description: company.product,
        websiteUrl: company.websiteUrl,
      },
      contacts: company.contacts.map(({ endpoints, ...c }) => ({ ...c, email: endpoints[0]?.address ?? null })),
      engagements: engagements.map((e) => serializeEngagement(e, names)),
      activities: activities.map((a) => serializeActivity(a, names, contactNames)),
      // 관리자·대외협력 팀장: 기업 합치기와 남의 활동 기록 고치기·삭제(컨택 상세 화면이 버튼을 보이고 숨긴다).
      canManage: member.role === "admin" || (member.role === "acting" && hasOpsRole(member, "external_lead")),
      viewerId: member.id,
    }),
  };
});
