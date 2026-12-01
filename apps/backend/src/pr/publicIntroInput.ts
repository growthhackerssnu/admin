import { ApiError } from "@/hr/lib/errors";
import { normalizeId, publicProjectSchema, type PublicProjectRecord } from "@/hr/lib/publicProjects";
import { getViewer, listWhitepapersFor } from "@/hr/lib/whitepapers";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { canWritePublicIntro } from "./projectRequests";

// 공개 소개 요청(POST public-intro)과 임시저장(PUT public-intro/draft)이 같이 쓰는 권한·입력 검사.
export async function introProject(member: MemberWithOpsRoles, notionPageId: string) {
  const project = (await listWhitepapersFor(await getViewer(member))).find(
    (w) => normalizeId(w.notionPageId) === normalizeId(notionPageId),
  );
  if (!project) throw new ApiError("NOT_FOUND", "해당 백서를 찾을 수 없습니다.");
  if (!canWritePublicIntro(member, project.isMine))
    throw new ApiError("FORBIDDEN", "관리자, PR팀, 이 프로젝트 참여자만 공개 소개를 쓸 수 있습니다.");
  return project;
}

export function parseIntro(body: unknown, notionPageId: string): PublicProjectRecord {
  const parsed = publicProjectSchema.safeParse(body);
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "입력값을 확인하세요.");
  if (normalizeId(parsed.data.notionPageId) !== normalizeId(notionPageId))
    throw new ApiError("VALIDATION_ERROR", "다른 프로젝트의 소개는 올릴 수 없습니다.");
  if (JSON.stringify(parsed.data).length > 200_000) throw new ApiError("VALIDATION_ERROR", "내용이 너무 깁니다.");
  return { ...parsed.data, notionPageId };
}
