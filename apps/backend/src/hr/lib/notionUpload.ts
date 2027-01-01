import sharp from "sharp";
import { callNotionRateLimited, getNotionClient } from "./notion";

// 이미지를 Notion에 직접 올린다(File Upload API). 사람이 노션에서 넣은 것과 똑같이 노션이 파일을 들고 있다.
// 돌려준 id는 한 시간 안에 블록에 붙여야 하고, 안 붙이면 Notion이 지운다. SDK 2.3에는 이 API가 없어 직접 부른다.
const MAX_SIDE = 1600;

/** 방향을 바로잡고 줄인다. 투명한 로고는 PNG로 남긴다. */
export async function prepareImage(source: Buffer): Promise<{ data: Buffer; type: "image/png" | "image/jpeg"; name: string }> {
  const image = sharp(source).rotate().resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true });
  return (await sharp(source).metadata()).hasAlpha
    ? { data: await image.png().toBuffer(), type: "image/png", name: "image.png" }
    : { data: await image.jpeg({ quality: 88 }).toBuffer(), type: "image/jpeg", name: "image.jpg" };
}

/** 페이지 본문 맨 앞에 이미지를 넣고 블록 id를 준다. 맨 앞에 넣기(position)는 새 API 버전에만 있어 SDK로 못 부른다. */
export async function insertFirstImage(pageId: string, url: string): Promise<string> {
  return callNotionRateLimited(async () => {
    const res = await fetch(`https://api.notion.com/v1/blocks/${pageId}/children`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${process.env.NOTION_API_KEY}`, "Notion-Version": "2026-03-11", "Content-Type": "application/json" },
      body: JSON.stringify({ children: [{ type: "image", image: { type: "external", external: { url } } }], position: { type: "start" } }),
    });
    const body = (await res.json().catch(() => null)) as { results?: { id: string }[]; code?: string; message?: string } | null;
    const id = body?.results?.[0]?.id;
    if (!res.ok || !id) throw Object.assign(new Error(body?.message ?? `Notion HTTP ${res.status}`), { code: body?.code, headers: res.headers });
    return id;
  });
}

export async function uploadImageToNotion(source: Buffer): Promise<string> {
  const { data, type, name } = await prepareImage(source);
  const created = await callNotionRateLimited(() =>
    getNotionClient().request<{ id: string }>({ path: "file_uploads", method: "post", body: { filename: name, content_type: type } }),
  );
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(data)], { type }), name);
  const sent = await fetch(`https://api.notion.com/v1/file_uploads/${created.id}/send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.NOTION_API_KEY}`, "Notion-Version": "2022-06-28" },
    body: form,
  });
  const result = (await sent.json().catch(() => null)) as { status?: string; code?: string; message?: string } | null;
  if (!sent.ok || result?.status !== "uploaded")
    throw Object.assign(new Error(result?.message ?? `Notion 파일 올리기 실패: HTTP ${sent.status}`), { code: result?.code });
  return created.id;
}
