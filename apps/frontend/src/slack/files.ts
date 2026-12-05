// 첨부 파일 분류(사진·동영상·파일), 폴더 안 경로, 사진 압축.
// 압축한 사진은 확장자를 .webp로 바꿔 저장한다(뷰어는 .webp를 먼저 찾고, 없으면 원래 이름을 찾는다).
import { safeName } from "./folder";
import type { SlackFile } from "./types";

export type FileKind = "photos" | "videos" | "files";
export type FileOptions = Record<FileKind, boolean> & {
  compressPhotos: boolean;
};
export const DEFAULT_FILE_OPTIONS: FileOptions = {
  photos: true,
  videos: true,
  files: true,
  compressPhotos: true,
};

export function fileKind(file: SlackFile): FileKind {
  const type = file.mimetype ?? "";
  if (type.startsWith("image/")) return "photos";
  if (type.startsWith("video/")) return "videos";
  return "files";
}

export const filePath = (file: SlackFile) =>
  `files/${file.id}/${safeName(file.name ?? file.id)}`;

// GIF(움직일 수 있음)·SVG·HEIC(브라우저가 못 읽음)는 그대로 둔다.
const COMPRESSIBLE = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/bmp",
]);

// 아이폰 동영상(.mov)은 H.264 mp4로 다시 인코딩한다(용량 절반 이하, 어느 브라우저에서나 재생).
export const isMov = (file: SlackFile) =>
  file.mimetype === "video/quicktime" || /\.mov$/i.test(file.name ?? "");

export function compressedPath(file: SlackFile) {
  if (isMov(file)) return filePath(file).replace(/(\.[^./]*)?$/, ".mp4");
  if (!COMPRESSIBLE.has(file.mimetype ?? "")) return null;
  return filePath(file).replace(/(\.[^./]*)?$/, ".webp");
}

// 글로 된 첨부는 gzip으로(무손실). 이미 압축된 형식(pptx·docx·zip·pdf·사진·동영상)은 줄지 않아 그대로 둔다.
const TEXT_EXT = /\.(csv|tsv|txt|md|json|ipynb|html?|xml|log|sql|py|js|ts|svg|yaml|yml)$/i;
export function gzipPath(file: SlackFile) {
  const path = filePath(file);
  return TEXT_EXT.test(path) || (file.mimetype ?? "").startsWith("text/") ? `${path}.gz` : null;
}

/** 저장됐을 수 있는 경로들. 압축본을 먼저 본다. */
export function savedFilePaths(file: SlackFile) {
  return [compressedPath(file), gzipPath(file), filePath(file)].filter(
    (p, i, all): p is string => !!p && all.indexOf(p) === i,
  );
}

const MAX_SIDE = 2048;
const QUALITY = 0.8;

/** 긴 변 2048px, WebP 품질 0.8. 더 작아지지 않거나 못 읽으면 null(원본을 쓴다). */
export async function compressImage(blob: Blob): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(
      Math.round(bitmap.width * scale),
      Math.round(bitmap.height * scale),
    );
    canvas
      .getContext("2d")!
      .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const out = await canvas.convertToBlob({
      type: "image/webp",
      quality: QUALITY,
    });
    return out.type === "image/webp" && out.size < blob.size ? out : null;
  } catch {
    return null;
  }
}

const MAX_VIDEO_SIDE = 1920;

/** .mov를 긴 변 1920px(1080p), H.264 높은 화질 mp4로. 더 작아지지 않거나 못 바꾸면 null(원본을 쓴다). */
export async function compressVideo(blob: Blob): Promise<Blob | null> {
  try {
    // 동영상 라이브러리는 무거워서 처음 쓸 때만 불러온다.
    const mb = await import("mediabunny");
    const input = new mb.Input({ source: new mb.BlobSource(blob), formats: mb.ALL_FORMATS });
    const target = new mb.BufferTarget();
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target });
    const conversion = await mb.Conversion.init({
      input,
      output,
      video: (track) => {
        const scale = Math.min(1, MAX_VIDEO_SIDE / Math.max(track.displayWidth, track.displayHeight));
        return { codec: "avc", quality: mb.QUALITY_HIGH, width: Math.round((track.displayWidth * scale) / 2) * 2 };
      },
      audio: { codec: "aac", quality: mb.QUALITY_HIGH },
      showWarnings: false,
    });
    if (!conversion.isValid) return null;
    await conversion.execute();
    const out = new Blob([target.buffer!], { type: "video/mp4" });
    return out.size < blob.size ? out : null;
  } catch {
    return null;
  }
}
