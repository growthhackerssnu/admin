// 프로필 사진 한 장을 "Notion 본문 → 리사이즈 → Supabase Storage → 공개 URL"로
// 옮기는 공용 조각. 일회성 스크립트(scripts/hr/migrateProfileImages.ts)와
// 신규 등록 자동 동기화(profileImageSync.ts)가 같은 규칙을 쓰도록 한 곳에 둔다.
import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { makeThumbnail } from "./logoThumbnail";
import { callNotionRateLimited, getNotionClient } from "./notion";

export const PROFILE_IMAGE_BUCKET = "hr-profile-photos";
export const PROFILE_IMAGE_PROPERTY = "Profile Image URL";
const RESIZE_SIZE = 800; // 프로필 상세 헤더 크기 기준(가장 크게 쓰는 곳), 카드는 이걸 축소해서 씀
const JPEG_QUALITY = 82;

// 서버 런타임에서 Storage에 쓰려면 service_role 키가 필요하다(RLS 우회). 없으면
// null — 호출부가 "이번엔 건너뜀"으로 처리한다(키 미설정이 서비스 장애가 되면 안 됨).
export function getStorageAdminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export type FirstImage = {
  url: string;
  // 사진이 교체됐는지 알아내는 데 쓴다. URL은 Notion이 조회 때마다 새로 서명해서 매번
  // 달라지므로 비교할 수 없고, 블록 id(다른 사진으로 교체=새 블록)와 블록 수정 시각
  // (같은 블록의 파일을 바꿈)으로 비교한다.
  blockId: string;
  blockEditedTime: string;
};

// 본문 맨 앞 블록이 image면 그 정보, 아니면 null. Notion 자체 업로드 파일의
// 서명 URL은 약 1시간 뒤 만료되므로 받은 즉시 내려받아야 한다.
export async function fetchFirstImage(pageId: string): Promise<FirstImage | null> {
  const notion = getNotionClient();
  const children = await callNotionRateLimited(() =>
    notion.blocks.children.list({ block_id: pageId, page_size: 1 }),
  );
  const first = children.results[0] as
    | {
        id?: string;
        last_edited_time?: string;
        type?: string;
        image?: { type?: string; file?: { url?: string }; external?: { url?: string } };
      }
    | undefined;
  if (!first || first.type !== "image" || !first.image || !first.id) return null;
  const url =
    first.image.type === "file"
      ? first.image.file?.url
      : first.image.type === "external"
        ? first.image.external?.url
        : undefined;
  if (!url) return null;
  return { url, blockId: first.id, blockEditedTime: first.last_edited_time ?? "" };
}

/** 우리 Storage에 올린 그림인가. 자동으로 Notion에 넣은 로고(notionLogos.ts)를 사람이 넣은 것과 가른다. */
export const isOurImage = (url: string) => url.includes(`/storage/v1/object/public/${PROFILE_IMAGE_BUCKET}/`);

export async function fetchFirstImageUrl(pageId: string): Promise<string | null> {
  return (await fetchFirstImage(pageId))?.url ?? null;
}

// 노션 "Profile Image URL"로 쓸 수 있는 주소인가. 로컬 Supabase(http://127.0.0.1:54399/…)로 띄운 백엔드가
// 동기화를 돌려 노션에 로컬 주소를 써 버린 일이 있었다(2026-11, 20기 사진이 안 보임). 그런 주소는 없는 것으로
// 보고(목록엔 기본 프로필, 동기화는 다시 올림), 로컬 저장소로는 아예 올리지 않는다.
export function publicImageUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol !== "https:" || hostname === "localhost" || hostname.startsWith("127.")) return null;
    return url;
  } catch {
    return null;
  }
}

// 내려받기 → 리사이즈 → 업로드까지 하고 공개 URL을 돌려준다(Notion 속성 쓰기는
// 호출부가 한다 — 스크립트와 자동 동기화가 각자 방식이 달라서).
export async function uploadProfileImage(
  storage: SupabaseClient,
  pageId: string,
  sourceUrl: string,
): Promise<{ publicUrl: string; originalBytes: number; resizedBytes: number }> {
  if (!publicImageUrl(process.env.NEXT_PUBLIC_SUPABASE_URL))
    throw new Error("로컬 Supabase에는 프로필 사진을 올리지 않습니다(노션에 로컬 주소가 남는다).");
  const original = await fetch(sourceUrl);
  if (!original.ok) throw new Error(`이미지 다운로드 실패: HTTP ${original.status}`);
  return uploadProfilePhoto(storage, pageId, Buffer.from(await original.arrayBuffer()));
}

/** 사진 파일 하나를 프로필 사진(정사각형)과 홈페이지 세로 사진으로 올린다. 프로필 화면에서 직접 올릴 때도 쓴다. */
export async function uploadProfilePhoto(storage: SupabaseClient, pageId: string, source: Buffer) {
  await uploadSitePortrait(storage, pageId, source);
  return uploadResizedImage(storage, {
    path: `${pageId}.jpg`,
    source,
    width: RESIZE_SIZE,
    height: RESIZE_SIZE,
    fit: "cover",
  });
}

/** 수정 요청 diff에서 프로필 사진을 가리키는 key(화면·슬랙에도 이 이름으로 보인다). */
export const PHOTO_FIELD = "프로필 사진";

/** 승인을 기다리는 사진을 따로 올려 둔다. 지금 프로필 사진은 그대로다. 비율을 남겨 승인할 때 두 크기로 자른다. */
export function uploadPendingPhoto(storage: SupabaseClient, pageId: string, source: Buffer) {
  return uploadResizedImage(storage, { path: `pending/${pageId}/${randomUUID()}.jpg`, source, width: 2000, height: 2000, fit: "inside" });
}

/** 대기 사진 주소 → 버킷 안 경로. 대기 사진이 아니면 null. */
export function pendingPhotoPath(url: unknown): string | null {
  return typeof url === "string" ? (/\/(pending\/[\w-]+\/[\w-]+\.jpg)(?:\?|$)/.exec(url)?.[1] ?? null) : null;
}

/** 승인된 대기 사진을 실제 프로필 사진·홈페이지 사진으로 올리고 새 주소를 돌려준다. */
export async function publishPendingPhoto(storage: SupabaseClient, pageId: string, pendingUrl: unknown) {
  const path = pendingPhotoPath(pendingUrl);
  if (!path) throw new Error("대기 중인 사진 주소가 아닙니다.");
  const { data, error } = await storage.storage.from(PROFILE_IMAGE_BUCKET).download(path);
  if (error) throw error;
  return (await uploadProfilePhoto(storage, pageId, Buffer.from(await data.arrayBuffer()))).publicUrl;
}

// ghsnu.com 멤버 사진용 세로 원본(옛 사이트와 같은 670×1005). 노션 원본이 2:3이라
// 거의 안 잘린다. 사이트는 정사각형 경로의 "site/" 쪽을 먼저 쓰고 없으면 정사각형으로.
export function uploadSitePortrait(storage: SupabaseClient, pageId: string, source: Buffer) {
  return uploadResizedImage(storage, { path: `site/${pageId}.jpg`, source, width: 670, height: 1005, fit: "cover" });
}

// 프로필 사진·프로젝트 썸네일(whitepaperThumbnails.ts)·홈페이지 소개 복사본
// (scripts/hr/importPublicProjects.ts)이 같이 쓰는 본체. 모두 같은 공개 버킷에 경로만
// 나눠 둔다("whitepapers/"·"public-projects/" — 버킷을 새로 만들지 않으려고).
export async function uploadResizedImage(
  storage: SupabaseClient,
  opts: {
    path: string;
    // 내려받을 주소, 또는 이미 받은 파일(직접 올린 이미지 — src/pr/siteImages.ts).
    sourceUrl?: string;
    source?: Buffer;
    // 기본은 공개 버킷(PROFILE_IMAGE_BUCKET). 백서 본문 이미지는 비공개 버킷에 둔다.
    bucket?: string;
    width: number;
    height: number;
    // cover: 꽉 채우고 잘라냄(사진). contain: 전부 보이게 줄이고 남는 곳은 흰색(로고).
    // inside: 비율 그대로 이 크기 안에 들어가게만 줄임(본문 이미지, 작으면 키우지 않음).
    // logo: 프로젝트 썸네일(logoThumbnail.ts) — 흰 카드에 같은 여백으로 로고를 둔다. 사진이면 cover.
    fit: "cover" | "contain" | "inside" | "logo";
  },
): Promise<{ publicUrl: string; path: string; originalBytes: number; resizedBytes: number; photo: boolean }> {
  const bucket = opts.bucket ?? PROFILE_IMAGE_BUCKET;
  let originalBuffer = opts.source;
  if (!originalBuffer) {
    const original = await fetch(opts.sourceUrl!);
    if (!original.ok) throw new Error(`이미지 다운로드 실패: HTTP ${original.status}`);
    originalBuffer = Buffer.from(await original.arrayBuffer());
  }

  // .rotate(): 폰 사진은 픽셀은 가로로 둔 채 EXIF Orientation 태그로 "세워서 보라"고만
  // 적어 두는 경우가 많다. sharp는 출력할 때 EXIF를 버리므로, 그 전에 태그대로 픽셀을
  // 실제로 돌려 두지 않으면 사진이 옆으로 누운 채 저장된다.
  const thumbnail = opts.fit === "logo" ? await makeThumbnail(originalBuffer, opts.width, opts.height, JPEG_QUALITY) : null;
  const resized =
    opts.fit === "logo"
      ? thumbnail!.image
      : await sharp(originalBuffer)
          .rotate()
          .resize(opts.width, opts.height, {
            fit: opts.fit,
            background: "#ffffff",
            withoutEnlargement: opts.fit === "inside",
          })
          .flatten({ background: "#ffffff" }) // 투명 PNG 로고가 JPEG에서 검게 나오지 않게
          .jpeg({ quality: JPEG_QUALITY })
          .toBuffer();

  const { error } = await storage.storage
    .from(bucket)
    // cacheControl 1년: 같은 경로를 덮어쓰지 않는 한 안 바뀐다 — egress 절약.
    .upload(opts.path, resized, { contentType: "image/jpeg", upsert: true, cacheControl: "31536000" });
  if (error) throw error;

  const {
    data: { publicUrl },
  } = storage.storage.from(bucket).getPublicUrl(opts.path);

  // 같은 경로에 덮어쓰므로(사진 교체 시) 브라우저가 1년 캐시(cacheControl)를 든 채
  // 옛 사진을 계속 보여주지 않도록, 저장하는 URL에 버전(?v=)을 붙인다. 브라우저는 주소
  // 전체를 열쇠로 캐시하므로 ?v 값이 바뀌면 새 파일로 받는다. Storage는 쿼리스트링을
  // 무시하고 같은 파일을 준다.
  return {
    photo: thumbnail?.photo ?? false, // fit "logo"로 줬는데 로고가 아니라 사진이었는지
    publicUrl: `${publicUrl}?v=${Date.now()}`,
    path: opts.path,
    originalBytes: originalBuffer.length,
    resizedBytes: resized.length,
  };
}
