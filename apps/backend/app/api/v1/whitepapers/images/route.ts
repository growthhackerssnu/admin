import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { ApiError } from "@/dh/lib/errors";
import { canCreateProject } from "@/dh/lib/projects";
import { uploadImageToNotion } from "@/hr/lib/notionUpload";
import { notionErrorMessage } from "@/hr/lib/projectNotion";
import { assertImage, MAX_UPLOAD_BYTES, UploadError, uploadProblem } from "@/pr/siteImages";

// POST /api/v1/whitepapers/images — 프로젝트 만들기 폼의 썸네일(multipart "file"). Notion에 올리고 id를 준다.
// 만들기 본문의 imageId로 보내면 백서 맨 앞 이미지가 된다(= 썸네일, whitepaperThumbnails.ts).
export const POST = withListupApiHandler(async (req, { member }) => {
  if (!canCreateProject(member)) throw new ApiError("FORBIDDEN", "관리자·대외협력 팀장만 프로젝트를 만들 수 있습니다.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES + 64 * 1024)
    throw new ApiError("VALIDATION_ERROR", "이미지는 10MB까지 올릴 수 있습니다.");
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) throw new ApiError("VALIDATION_ERROR", "올릴 이미지를 고르세요.");
  const problem = uploadProblem(file);
  if (problem) throw new ApiError("VALIDATION_ERROR", problem);
  const source = Buffer.from(await file.arrayBuffer());
  try {
    await assertImage(source);
  } catch (err) {
    if (err instanceof UploadError) throw new ApiError("VALIDATION_ERROR", err.message);
    throw err;
  }
  try {
    return { status: 201, body: { data: { imageId: await uploadImageToNotion(source) } } };
  } catch (err) {
    throw new ApiError("SERVICE_UNAVAILABLE", notionErrorMessage(err, "이미지를 올리"));
  }
});
