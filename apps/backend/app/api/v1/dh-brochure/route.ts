import { randomUUID } from "node:crypto";
import { z } from "zod";
import { withListupApiHandler } from "@/dh/lib/listup/apiHandler";
import { requireExternalLead, requireExternalReader } from "@/dh/lib/humanReview/access";
import { ApiError } from "@/dh/lib/errors";
import { getStorageAdminClient } from "@/hr/lib/profileImage";
import { prisma } from "@/lib/prisma";

// 학회소개서(PDF) 한 개. 이메일 수신자에게 '메일 보내기'를 하면 첨부한다.
//   GET                     → 지금 파일
//   POST {name, type, size} → 서명된 업로드 주소(공개 버킷 site-files, 브라우저가 직접 올린다 — Cloud Run 요청 크기 제한 때문)
//   PUT  {url, name}        → 올린 파일로 바꾸고, 저장소의 이전 파일은 지운다(한 버전만 둔다)
//   DELETE                  → 빼고 파일도 지운다
const BUCKET = "site-files";
const DIR = "dh-brochures";
const MAX_BYTES = 25 * 1024 * 1024; // Gmail 첨부 한도
const SETTING_ID = "default";

const current = async () => {
  const row = await prisma.salesSetting.findUnique({ where: { id: SETTING_ID }, select: { brochureUrl: true, brochureName: true } });
  return { url: row?.brochureUrl ?? null, name: row?.brochureName ?? null };
};

function storage() {
  const client = getStorageAdminClient();
  if (!client) throw new Error("파일 저장소가 설정되지 않았습니다.");
  return client.storage.from(BUCKET);
}

/** keepPath만 남기고 dh-brochures/ 아래 파일을 모두 지운다. */
async function removeOthers(keepPath: string | null) {
  const bucket = storage();
  const { data } = await bucket.list(DIR, { limit: 1000 });
  const stale = (data ?? []).map((file) => `${DIR}/${file.name}`).filter((path) => path !== keepPath);
  if (stale.length) await bucket.remove(stale);
}

export const GET = withListupApiHandler(async (_req, { member }) => {
  requireExternalReader(member);
  return { body: { data: await current() } };
});

export const POST = withListupApiHandler(async (req, { member }) => {
  requireExternalLead(member);
  const parsed = z.object({ name: z.string().max(300), type: z.string(), size: z.number().int().positive() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "올릴 파일 정보가 올바르지 않습니다.");
  if (parsed.data.type !== "application/pdf") throw new ApiError("VALIDATION_ERROR", "PDF 파일만 올릴 수 있습니다.");
  if (parsed.data.size > MAX_BYTES) throw new ApiError("VALIDATION_ERROR", "메일 첨부 한도 때문에 25MB까지 올릴 수 있습니다.");
  const bucket = storage();
  const path = `${DIR}/${randomUUID()}.pdf`;
  const { data, error } = await bucket.createSignedUploadUrl(path);
  if (error || !data) throw error ?? new Error("업로드 주소를 만들지 못했습니다.");
  return { status: 201, body: { data: { bucket: BUCKET, path, token: data.token, publicUrl: bucket.getPublicUrl(path).data.publicUrl } } };
});

export const PUT = withListupApiHandler(async (req, { member }) => {
  requireExternalLead(member);
  const parsed = z.object({ url: z.string().url().max(1000), name: z.string().min(1).max(300) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", "학회소개서 정보가 올바르지 않습니다.");
  // 이 화면에서 올린 파일만 받는다(아무 주소나 첨부로 내려받지 않게).
  const prefix = storage().getPublicUrl(`${DIR}/`).data.publicUrl;
  if (!parsed.data.url.startsWith(prefix)) throw new ApiError("VALIDATION_ERROR", "이 화면에서 올린 파일만 쓸 수 있습니다.");
  const name = parsed.data.name.toLowerCase().endsWith(".pdf") ? parsed.data.name : `${parsed.data.name}.pdf`;
  await prisma.salesSetting.upsert({
    where: { id: SETTING_ID },
    create: { id: SETTING_ID, brochureUrl: parsed.data.url, brochureName: name, changedById: member.id },
    update: { brochureUrl: parsed.data.url, brochureName: name, changedById: member.id },
  });
  await removeOthers(`${DIR}/${parsed.data.url.slice(prefix.length)}`).catch((error) => console.error("[dh] old brochure cleanup failed", error));
  return { body: { data: await current() } };
});

export const DELETE = withListupApiHandler(async (_req, { member }) => {
  requireExternalLead(member);
  await prisma.salesSetting.updateMany({ where: { id: SETTING_ID }, data: { brochureUrl: null, brochureName: null, changedById: member.id } });
  await removeOthers(null).catch((error) => console.error("[dh] brochure cleanup failed", error));
  return { body: { data: { url: null, name: null } } };
});
