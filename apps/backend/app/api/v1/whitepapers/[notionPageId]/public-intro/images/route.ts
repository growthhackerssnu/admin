import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { uploadIntroImage } from "@/pr/introImages";
import { introProject } from "@/pr/publicIntroInput";
import { MAX_UPLOAD_BYTES, UploadError, uploadProblem } from "@/pr/siteImages";

// POST /api/v1/whitepapers/:notionPageId/public-intro/images — 공개 소개에 넣을 이미지 하나(multipart "file").
// 공개 소개를 쓸 수 있는 사람(관리자·PR팀·참여자 — introProject)이 올린다. 승인 전까지는 비공개 임시 버킷에 두고
// 잠깐 쓰는 서명 주소를 준다. PR팀이 요청을 승인할 때 공개 버킷으로 옮긴다(src/pr/introImages.ts).
// ?kind=thumbnail이면 썸네일 크기로, 아니면 본문 이미지 크기로 줄인다.
export const POST = withApiHandler<{ notionPageId: string }>(async (req, { member, params, requestId }) => {
  const project = await introProject(member, params.notionPageId);
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES + 64 * 1024)
    throw new ApiError("VALIDATION_ERROR", "이미지는 10MB까지 올릴 수 있습니다.");
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) throw new ApiError("VALIDATION_ERROR", "올릴 이미지를 고르세요.");
  const problem = uploadProblem(file);
  if (problem) throw new ApiError("VALIDATION_ERROR", problem);
  const kind = req.nextUrl.searchParams.get("kind") === "thumbnail" ? "thumbnail" : "body";
  try {
    const url = await uploadIntroImage(project.notionPageId, Buffer.from(await file.arrayBuffer()), kind);
    return { status: 201, body: successBody({ url }, requestId) };
  } catch (error) {
    if (error instanceof UploadError) throw new ApiError("VALIDATION_ERROR", error.message);
    throw error;
  }
});
