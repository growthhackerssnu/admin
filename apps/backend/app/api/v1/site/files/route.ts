import { randomUUID } from "node:crypto";
import { z } from "zod";
import { withApiHandler } from "@/hr/lib/apiHandler";
import { ApiError, successBody } from "@/hr/lib/errors";
import { getStorageAdminClient } from "@/hr/lib/profileImage";
import { siteEditAccess } from "@/pr/site";

// POST /api/v1/site/files {name, type, size} — 홈페이지 내려받기 파일(설명회 자료 PDF 등)을 올릴 자리를 만든다.
// 서버(service role)가 공개 버킷 site-files에 서명된 업로드 주소를 만들고, 브라우저가 그 주소로 파일을 바로 올린다.
// 파일 몸통이 백엔드를 거치지 않는 건 Cloud Run 요청 크기 제한(32MB) 때문이다. 홈페이지 저장과 같은 권한.
// 버킷 자체도 PDF만·50MB까지로 묶여 있다(여기 검사를 건너뛴 업로드도 버킷이 막는다).
const BUCKET = "site-files";
const MAX_BYTES = 50 * 1024 * 1024;

export const POST = withApiHandler(async (req, { member, requestId }) => {
  if (!siteEditAccess.allow(member)) throw new ApiError("FORBIDDEN", siteEditAccess.message);
  const parsed = z
    .object({ name: z.string().max(300), type: z.string(), size: z.number().int().positive() })
    .safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "올릴 파일 정보가 올바르지 않습니다.");
  if (parsed.data.type !== "application/pdf") throw new ApiError("VALIDATION_ERROR", "PDF 파일만 올릴 수 있습니다.");
  if (parsed.data.size > MAX_BYTES) throw new ApiError("VALIDATION_ERROR", "파일은 50MB까지 올릴 수 있습니다.");
  const storage = getStorageAdminClient();
  if (!storage) throw new Error("파일 저장소가 설정되지 않았습니다.");
  const path = `${new Date().toISOString().slice(0, 7).replace("-", "")}/${randomUUID()}.pdf`;
  const { data, error } = await storage.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) throw error ?? new Error("업로드 주소를 만들지 못했습니다.");
  const publicUrl = storage.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  return { status: 201, body: successBody({ bucket: BUCKET, path, token: data.token, publicUrl }, requestId) };
});
