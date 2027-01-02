import { withPublicApiHandler } from "@/hr/lib/apiHandler";
import { successBody } from "@/hr/lib/errors";
import { ApiError } from "@/hr/lib/errors";
import { deleteFile, fileUrl, putFile, sessionForm } from "@/hr/lib/recruitForm";
import { MAX_FILE_BYTES } from "@/hr/lib/recruitFormSpec";

type Params = { slot: string };

// PUT ?name=파일이름, 본문은 파일 그대로 — 그 칸의 파일을 올리거나 바꾼다. DELETE — 빼기. GET — 올린 파일을 다시 받을 주소.
export const PUT = withPublicApiHandler<Params>(async (req, { requestId, params }) => {
  const formId = await sessionForm(req.headers.get("authorization"));
  if (Number(req.headers.get("content-length")) > MAX_FILE_BYTES) throw new ApiError("VALIDATION_ERROR", `파일이 너무 커요. ${MAX_FILE_BYTES / 1024 / 1024}MB까지 올릴 수 있어요.`);
  const bytes = Buffer.from(await req.arrayBuffer());
  return { body: successBody(await putFile(formId, params.slot, req.nextUrl.searchParams.get("name") ?? "", bytes), requestId) };
});
export const DELETE = withPublicApiHandler<Params>(async (req, { requestId, params }) => ({
  body: successBody(await deleteFile(await sessionForm(req.headers.get("authorization")), params.slot), requestId),
}));
export const GET = withPublicApiHandler<Params>(async (req, { requestId, params }) => ({
  body: successBody(await fileUrl(await sessionForm(req.headers.get("authorization")), params.slot), requestId),
}));
