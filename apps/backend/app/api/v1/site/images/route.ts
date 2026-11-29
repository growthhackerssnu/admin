import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { siteEditAccess } from "@/pr/site";
import { MAX_UPLOAD_BYTES, UploadError, uploadProblem, uploadSiteImage } from "@/pr/siteImages";

// POST /api/v1/site/images — multipart "file" 이미지 하나를 site-assets에 올리고 공개 URL을 준다.
// ?kind=thumbnail이면 600px, 아니면(본문·홈페이지 이미지) 1600px 안으로 줄인다. 홈페이지 저장과 같은 권한.
export const POST = withApiHandler(async (req, { member, requestId }) => {
  if (!siteEditAccess.allow(member)) throw new ApiError("FORBIDDEN", siteEditAccess.message);
  // 받기 전에 크기부터 본다(multipart 머리말 몫 64KB 여유). ponytail: content-length 없는 chunked 요청은 받은 뒤 file.size로만 거른다.
  if (Number(req.headers.get("content-length") ?? 0) > MAX_UPLOAD_BYTES + 64 * 1024)
    throw new ApiError("VALIDATION_ERROR", "이미지는 10MB까지 올릴 수 있습니다.");
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) throw new ApiError("VALIDATION_ERROR", "올릴 이미지를 고르세요.");
  const problem = uploadProblem(file);
  if (problem) throw new ApiError("VALIDATION_ERROR", problem);
  const kind = req.nextUrl.searchParams.get("kind") === "thumbnail" ? "thumbnail" : "body";
  try {
    const url = await uploadSiteImage(Buffer.from(await file.arrayBuffer()), kind);
    return { status: 201, body: successBody({ url }, requestId) };
  } catch (error) {
    if (error instanceof UploadError) throw new ApiError("VALIDATION_ERROR", error.message);
    throw error;
  }
});
