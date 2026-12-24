import sharp from "sharp";
import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { prisma } from "@/lib/prisma";
import { callNotionRateLimited, getNotionClient } from "@/hr/lib/notion";
import { submitPhotoRequest } from "@/hr/lib/editRequests";
import { notifyEditRequest } from "@/hr/lib/slack";
import { dashedId, invalidatePeople } from "@/hr/lib/peopleCache";
import { getStorageAdminClient, PROFILE_IMAGE_PROPERTY, publicImageUrl, uploadPendingPhoto, uploadProfilePhoto } from "@/hr/lib/profileImage";
import { hasOpsRole } from "@/portal/lib/opsRoles";

// POST /api/v1/people/:notionPageId/photo — 그핵드인 프로필 사진 올리기(multipart "file").
// 본인(가입 때 인증한 프로필)이 올리면 수정 요청에 들어가 승인 뒤에 바뀐다(editRequestApproval.ts).
// 다른 사람 사진은 승인하는 쪽인 관리자·PR 팀장만 바꾸며, 바로 원본(hr.profiles)에 들어가고 Notion "Profile Image URL"에도 복사해 둔다(실패해도 사진은 바뀐다). 저장 위치는 Notion 사진 동기화와 같다
// (hr-profile-photos/<페이지 ID>.jpg + site/<페이지 ID>.jpg, profileImage.ts).
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];
const FORMATS = ["jpeg", "png", "webp"];

export const POST = withApiHandler<{ notionPageId: string }>(async (req, { member, params, requestId }) => {
  const notionPageId = dashedId(params.notionPageId);
  const profile = await prisma.profile.findUnique({ where: { notionPageId }, select: { notionPageId: true, profileImageUrl: true } });
  if (!profile) throw new ApiError("NOT_FOUND", "해당 프로필을 찾을 수 없습니다.");
  const own = await prisma.peopleDirectory.findFirst({ where: { claimedByMemberId: member.id }, select: { notionPageId: true } });
  const mine = own ? dashedId(own.notionPageId) === notionPageId : false;
  if (!mine && member.role !== "admin" && !hasOpsRole(member, "pr_lead"))
    throw new ApiError("FORBIDDEN", "본인, 관리자, PR 팀장만 프로필 사진을 바꿀 수 있습니다.");

  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES + 64 * 1024)
    throw new ApiError("VALIDATION_ERROR", "사진은 5MB까지 올릴 수 있습니다.");
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) throw new ApiError("VALIDATION_ERROR", "올릴 사진을 고르세요.");
  if (!TYPES.includes(file.type)) throw new ApiError("VALIDATION_ERROR", "JPG·PNG·WEBP 사진만 올릴 수 있습니다.");
  if (file.size === 0 || file.size > MAX_BYTES) throw new ApiError("VALIDATION_ERROR", "사진은 5MB까지 올릴 수 있습니다.");
  const source = Buffer.from(await file.arrayBuffer());
  // 브라우저가 알려 준 형식은 바꿔 보낼 수 있으니 실제 내용으로 한 번 더 본다.
  const format = await sharp(source).metadata().then((m) => m.format, () => undefined);
  if (!format || !FORMATS.includes(format)) throw new ApiError("VALIDATION_ERROR", "사진 파일을 읽을 수 없습니다.");

  const storage = getStorageAdminClient();
  if (!storage) throw new Error("파일 저장소(SUPABASE_SERVICE_ROLE_KEY)가 설정되지 않았습니다.");
  if (mine) {
    const { publicUrl } = await uploadPendingPhoto(storage, notionPageId, source);
    const editRequest = await submitPhotoRequest(member, own!.notionPageId, { before: profile.profileImageUrl, after: publicUrl });
    await notifyEditRequest(editRequest.id);
    return { status: 201, body: successBody({ profileImageUrl: profile.profileImageUrl, editRequest }, requestId) };
  }

  const { publicUrl } = await uploadProfilePhoto(storage, notionPageId, source);
  const profileImageUrl = publicImageUrl(publicUrl);
  await prisma.profile.update({ where: { notionPageId }, data: { profileImageUrl } });
  invalidatePeople(notionPageId);

  await callNotionRateLimited(() =>
    getNotionClient().pages.update({ page_id: notionPageId, properties: { [PROFILE_IMAGE_PROPERTY]: { url: publicUrl } } }),
  ).catch((error) => console.error(`[profile-photo] Notion 사본에 사진 주소를 못 썼습니다(${notionPageId})`, error));

  return { status: 201, body: successBody({ profileImageUrl, editRequest: null }, requestId) };
});
