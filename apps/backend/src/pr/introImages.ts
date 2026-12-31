import { randomUUID } from "node:crypto";
import { ApiError } from "@/hr/lib/errors";
import { getStorageAdminClient, uploadResizedImage } from "@/hr/lib/profileImage";
import { normalizeId, type PublicProjectRecord } from "@/hr/lib/publicProjects";
import { assertImage, imageFit, SITE_IMAGE_BUCKET } from "./siteImages";

// 공개 소개 요청(프로젝트 상세 → 공개 소개 탭)에 참여자가 올리는 이미지.
// 승인 전에는 비공개 버킷 site-intro-staging의 "{프로젝트 id}/{uuid}.jpg"에 두고, 임시저장·요청에는 주소 대신
// "staging://{경로}" 참조로 적는다. 화면에 보낼 때만 잠깐 쓰는 서명 주소로 바꾸고(signIntroImages), 받을 때 다시
// 참조로 되돌린다(unsignIntroImages). PR팀이 승인하면 공개 버킷 site-assets로 복사해 공개 주소로 바꾼 뒤 홈페이지에
// 반영한다(publishIntroImages — projectRequests.ts reviewProjectRequest). 아무 데서도 안 쓰는 임시 파일은 승인·반려 때
// 그 프로젝트 폴더에서 지운다(sweepIntroImages).

export const INTRO_STAGING_BUCKET = "site-intro-staging";
const REF_PREFIX = "staging://";
// 서명 주소는 편집기를 오래 열어 둬도 깨지지 않을 만큼. 다시 열면 새로 받는다.
const SIGNED_SECONDS = 7 * 24 * 60 * 60;
// 막 올리고 아직 임시저장 전인 파일은 지우지 않는다.
const SWEEP_GRACE_MS = 24 * 60 * 60 * 1000;

const folderOf = (notionPageId: string) => normalizeId(notionPageId);
export const isStagingRef = (url: string | null | undefined): url is string => !!url?.startsWith(REF_PREFIX);
// 주소 끝 "#w=50" 같은 조각은 화면 쪽 표시 정보(이미지 크기 — 홈페이지 site.js)라 파일 경로와 따로 다루고 그대로 지킨다.
const splitHash = (url: string) => {
  const at = url.indexOf("#");
  return at < 0 ? { base: url, hash: "" } : { base: url.slice(0, at), hash: url.slice(at) };
};
const refPath = (ref: string) => splitHash(ref).base.slice(REF_PREFIX.length);

/** 서명 주소(…/storage/v1/object/sign/site-intro-staging/{경로}?token=…) → 참조. 우리 임시 버킷 주소가 아니면 null. */
export function refFromSignedUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const m = parsed.pathname.match(new RegExp(`/storage/v1/object/sign/${INTRO_STAGING_BUCKET}/(.+)$`));
    return m ? `${REF_PREFIX}${decodeURIComponent(m[1]!)}${parsed.hash}` : null;
  } catch {
    return null;
  }
}

/** 소개 안의 이미지 주소(썸네일·본문 이미지)를 하나씩 바꾼다. */
export async function mapImages(
  record: PublicProjectRecord,
  change: (url: string) => string | Promise<string>,
): Promise<PublicProjectRecord> {
  return {
    ...record,
    thumbnailUrl: record.thumbnailUrl ? await change(record.thumbnailUrl) : record.thumbnailUrl,
    blocks: await Promise.all(record.blocks.map(async (b) => (b.type === "image" ? { ...b, url: await change(b.url) } : b))),
  };
}

/** 소개가 쓰는 임시 이미지 참조 전부 */
export function stagedRefs(record: PublicProjectRecord): string[] {
  return [record.thumbnailUrl, ...record.blocks.map((b) => (b.type === "image" ? b.url : null))].filter(isStagingRef);
}

/**
 * 받은 소개(임시저장·요청)의 서명 주소를 참조로 되돌리고, 참조가 이 프로젝트 폴더만 가리키는지 본다
 * (다른 프로젝트의 임시 이미지를 끌어다 쓰지 못하게).
 */
export async function unsignIntroImages(record: PublicProjectRecord, notionPageId: string): Promise<PublicProjectRecord> {
  const next = await mapImages(record, (url) => refFromSignedUrl(url) ?? url);
  const folder = `${folderOf(notionPageId)}/`;
  if (stagedRefs(next).some((ref) => !refPath(ref).startsWith(folder) || refPath(ref).includes("..")))
    throw new ApiError("VALIDATION_ERROR", "이 프로젝트에 올린 이미지만 쓸 수 있습니다.");
  return next;
}

/** 화면에 보낼 소개: 참조를 서명 주소로. 파일이 없거나 저장소가 없으면 참조 그대로(깨진 이미지로 보인다). */
export async function signIntroImages<T extends PublicProjectRecord | null | undefined>(record: T): Promise<T> {
  if (!record) return record;
  const refs = [...new Set(stagedRefs(record).map((ref) => `${REF_PREFIX}${refPath(ref)}`))];
  const storage = getStorageAdminClient();
  if (!refs.length || !storage) return record;
  const { data } = await storage.storage.from(INTRO_STAGING_BUCKET).createSignedUrls(refs.map(refPath), SIGNED_SECONDS);
  const signed = new Map((data ?? []).filter((d) => d.signedUrl && d.path).map((d) => [d.path!, d.signedUrl]));
  return (await mapImages(record, (url) => {
    const hit = isStagingRef(url) && signed.get(refPath(url));
    return hit ? `${hit}${splitHash(url).hash}` : url;
  })) as T;
}

let bucketReady: Promise<void> | null = null;
function ensureBucket(storage: NonNullable<ReturnType<typeof getStorageAdminClient>>): Promise<void> {
  bucketReady ??= storage.storage
    .createBucket(INTRO_STAGING_BUCKET, { public: false })
    .then(({ error }) => {
      if (error && !/already exists|duplicate/i.test(error.message)) throw error;
    })
    .catch((err: unknown) => {
      bucketReady = null;
      throw err;
    });
  return bucketReady;
}

/** 참여자가 올린 이미지를 임시 버킷에 줄여 두고, 화면에 쓸 서명 주소를 준다. */
export async function uploadIntroImage(notionPageId: string, source: Buffer, kind: "thumbnail" | "body"): Promise<string> {
  await assertImage(source);
  const storage = getStorageAdminClient();
  if (!storage) throw new Error("파일 저장소가 설정되지 않았습니다.");
  await ensureBucket(storage);
  const path = `${folderOf(notionPageId)}/${randomUUID()}.jpg`;
  await uploadResizedImage(storage, { bucket: INTRO_STAGING_BUCKET, path, source, ...imageFit(kind) });
  const { data, error } = await storage.storage.from(INTRO_STAGING_BUCKET).createSignedUrl(path, SIGNED_SECONDS);
  if (error || !data) throw error ?? new Error("이미지 주소를 만들지 못했습니다.");
  return data.signedUrl;
}

/** 승인할 소개의 임시 이미지를 공개 버킷으로 복사하고 공개 주소로 바꾼다. 하나라도 실패하면 throw(깨진 채 공개하지 않는다). */
export async function publishIntroImages(record: PublicProjectRecord): Promise<PublicProjectRecord> {
  if (!stagedRefs(record).length) return record;
  const storage = getStorageAdminClient();
  if (!storage) throw new Error("파일 저장소가 설정되지 않았습니다.");
  const month = new Date().toISOString().slice(0, 7).replace("-", "");
  const done = new Map<string, string>();
  return mapImages(record, async (url) => {
    if (!isStagingRef(url)) return url;
    const { hash } = splitHash(url);
    const cached = done.get(refPath(url));
    if (cached) return `${cached}${hash}`;
    const { data: file, error } = await storage.storage.from(INTRO_STAGING_BUCKET).download(refPath(url));
    if (error || !file) throw new ApiError("VALIDATION_ERROR", "요청에 올린 이미지를 찾지 못했습니다. 이미지를 다시 올려 달라고 해 주세요.");
    const path = `site/uploads/${month}/${randomUUID()}.jpg`;
    const { error: upError } = await storage.storage
      .from(SITE_IMAGE_BUCKET)
      .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: "image/jpeg", cacheControl: "31536000" });
    if (upError) throw upError;
    const publicUrl = storage.storage.from(SITE_IMAGE_BUCKET).getPublicUrl(path).data.publicUrl;
    done.set(refPath(url), publicUrl);
    return `${publicUrl}${hash}`;
  });
}

/** 프로젝트 폴더에서 keep에 없는 임시 파일을 지운다(막 올린 파일은 남긴다). 실패해도 다음 번에 다시 지우니 던지지 않는다. */
export async function sweepIntroImages(notionPageId: string, keep: Set<string>): Promise<void> {
  const storage = getStorageAdminClient();
  if (!storage) return;
  const folder = folderOf(notionPageId);
  const keepPaths = new Set([...keep].map(refPath));
  try {
    const { data } = await storage.storage.from(INTRO_STAGING_BUCKET).list(folder, { limit: 1000 });
    const old = (data ?? []).filter(
      (f) => !keepPaths.has(`${folder}/${f.name}`) && Date.now() - new Date(f.created_at ?? 0).getTime() > SWEEP_GRACE_MS,
    );
    if (old.length) await storage.storage.from(INTRO_STAGING_BUCKET).remove(old.map((f) => `${folder}/${f.name}`));
  } catch (err) {
    console.error("[intro-images] 임시 이미지 정리 실패", err instanceof Error ? err.message : err);
  }
}
