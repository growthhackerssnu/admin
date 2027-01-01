import { refreshNotifications } from "@/components/ui/use-notifications";
import { supabase } from "../lib/supabase";
import {
  withDefaults,
  type PublicProject,
  type SiteContent,
  type SiteLists,
  type WhitepaperOption,
} from "./content";

const baseUrl = (
  import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000"
).replace(/\/$/, "");

export type DraftState = { pending: boolean; updatedAt: string | null; updatedBy: string | null };

export type Saved = SiteLists & {
  content: SiteContent;
  updatedAt?: string;
  // 편집 탭(all)에서만 온다. content·publicProjects는 초안(없으면 공개본), published는 지금 ghsnu.com에 보이는 것.
  publicProjects: PublicProject[];
  whitepapers: WhitepaperOption[];
  published: { content: SiteContent; publicProjects: PublicProject[]; updatedAt: string | null; leaders: SiteLists["leaders"] };
  draft: DraftState;
  canPublish: boolean;
};

async function send(path: string, init?: RequestInit) {
  const token = supabase
    ? (await supabase.auth.getSession()).data.session?.access_token
    : undefined;
  const response = await fetch(`${baseUrl}/api/v1/site${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(payload?.error?.message ?? "홈페이지 내용을 불러오지 못했어요.");
  return payload;
}

async function call(query: string, init?: RequestInit): Promise<Saved> {
  const payload = await send(query, init);
  // 저장한 적이 없으면 data가 null — 기본 내용(ghsnu.com 복제본)을 쓴다.
  return {
    content: withDefaults(payload?.data?.content),
    updatedAt: payload?.data?.updatedAt ?? undefined,
    projects: payload?.data?.projects ?? [],
    people: payload?.data?.people ?? [],
    leaders: payload?.data?.leaders ?? null,
    publicProjects: payload?.data?.publicProjects ?? [],
    whitepapers: payload?.data?.whitepapers ?? [],
    published: {
      content: withDefaults(payload?.data?.published?.content),
      publicProjects: payload?.data?.published?.publicProjects ?? [],
      updatedAt: payload?.data?.published?.updatedAt ?? null,
      leaders: payload?.data?.published?.leaders ?? null,
    },
    draft: payload?.data?.draft ?? { pending: false, updatedAt: null, updatedBy: null },
    canPublish: Boolean(payload?.data?.canPublish),
  };
}

// 공개 화면: 숨긴 항목은 서버가 뺀다. 편집 탭(all): 숨긴 항목·모든 기수까지 받아 화면이 거른다.
export const fetchSite = (all = false) => call(all ? "?all=1" : "");
// publicProjects는 이 화면에서 공개 소개를 고쳤을 때만 보낸다. 안 고쳤는데 보내면, 그사이 '승인 요청'에서
// 승인된 소개를 옛 목록으로 덮어쓴다.
export const saveSite = (content: SiteContent, publicProjects?: PublicProject[]) =>
  call("", { method: "PUT", body: JSON.stringify({ content, publicProjects }) }).finally(() => void refreshNotifications());

// 초안 공개(관리자·PR 팀장) · 예전 공개본으로 되돌리기 · 초안 버리기 · 공개 기록. 백엔드 src/pr/sitePublish.ts.
export type PublishRecord = { id: string; kind: "publish" | "restore"; at: string; by: string | null };
export const fetchPublishHistory = async (): Promise<PublishRecord[]> => (await send("/publish")).data.history;
export const publishSite = async (): Promise<PublishRecord[]> =>
  (await send("/publish", { method: "POST", body: JSON.stringify({ action: "publish" }) })).data.history;
export const restoreSite = async (id: string): Promise<PublishRecord[]> =>
  (await send("/publish", { method: "POST", body: JSON.stringify({ action: "restore", id }) })).data.history;
export const discardDraft = async () => {
  await send("/publish", { method: "DELETE" });
};

// 프로젝트 앱에서 올라온 공개 소개 수정 요청(관리자·PR팀만). 백엔드 src/pr/projectRequests.ts.
export type ProjectRequest = {
  id: string;
  notionPageId: string;
  record: PublicProject;
  requestedBy: string;
  // 요청자의 그핵드인 페이지·사진(목록 응답에만 있다).
  requestedByPersonId?: string | null;
  requestedByPhoto?: string | null;
  requestedAt: string;
  status: "pending" | "approved" | "rejected";
  reviewedBy?: string;
  reviewedAt?: string;
  note?: string;
  // 대기 중에 PR팀이나 PM이 내용을 고쳤으면
  editedBy?: string;
  editedAt?: string;
};

// canReview: 승인·반려할 수 있는 사람(관리자·PR 팀장)인지. PR 팀원은 목록만 본다.
export const fetchProjectRequests = async (): Promise<{ requests: ProjectRequest[]; canReview: boolean }> =>
  (await send("/project-requests")).data;
export const reviewProjectRequest = async (
  id: string,
  action: "approve" | "reject",
  note?: string,
  version?: string,
): Promise<ProjectRequest> =>
  (await send(`/project-requests/${id}/${action}${version ? `?version=${encodeURIComponent(version)}` : ""}`, { method: "POST", body: JSON.stringify({ note }) }).finally(() => void refreshNotifications())).data;

/** 요청 내용의 버전. 내가 본 뒤에 다른 사람이 고쳤으면 서버가 저장·승인을 막는다. */
export const requestVersion = (r: { requestedAt: string; editedAt?: string }) => r.editedAt ?? r.requestedAt;

/** 대기 중인 요청의 내용을 고친다(PR팀·프로젝트 PM). 공개되지는 않는다. */
export const editProjectRequest = async (id: string, record: PublicProject, version: string): Promise<ProjectRequest> =>
  (await send(`/project-requests/${id}?version=${encodeURIComponent(version)}`, { method: "PUT", body: JSON.stringify(record) })).data;

export type ImageUploader = (file: File, kind: "thumbnail" | "body", onProgress?: (percent: number) => void) => Promise<string>;

// /pr 편집기에서 직접 올리는 이미지(백엔드 src/pr/siteImages.ts) — 바로 공개 버킷에.
export const uploadSiteImage: ImageUploader = (file, kind, onProgress) =>
  uploadImage(`/api/v1/site/images${kind === "thumbnail" ? "?kind=thumbnail" : ""}`, file, onProgress);

// 프로젝트 상세 공개 소개 탭에서 참여자가 올리는 이미지(백엔드 src/pr/introImages.ts) — 승인 전까지 비공개 임시 버킷에,
// 잠깐 쓰는 서명 주소로 돌려받는다. PR팀이 요청을 승인할 때 공개된다.
export const introImageUploader =
  (notionPageId: string): ImageUploader =>
  (file, kind, onProgress) =>
    uploadImage(`/api/v1/whitepapers/${notionPageId}/public-intro/images${kind === "thumbnail" ? "?kind=thumbnail" : ""}`, file, onProgress);

// 진행률을 보이려고 fetch 대신 XHR.
async function uploadImage(path: string, file: File, onProgress?: (percent: number) => void): Promise<string> {
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) throw new Error("PNG·JPG·WEBP·GIF 이미지만 올릴 수 있어요.");
  if (file.size > 10 * 1024 * 1024) throw new Error("이미지는 10MB까지 올릴 수 있어요.");
  const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token : undefined;
  const form = new FormData();
  form.append("file", file);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${baseUrl}${path}`);
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      const payload = (() => {
        try {
          return JSON.parse(xhr.responseText);
        } catch {
          return null;
        }
      })();
      if (xhr.status >= 200 && xhr.status < 300 && payload?.data?.url) resolve(payload.data.url);
      else reject(new Error(payload?.error?.message ?? "이미지를 올리지 못했어요."));
    };
    xhr.onerror = () => reject(new Error("이미지를 올리지 못했어요. 연결을 확인하세요."));
    xhr.send(form);
  });
}

// 내려받기 파일(PDF). 서버가 site-files 버킷에 서명된 업로드 주소를 만들고(백엔드 site/files), 파일은 여기서 바로 올린다
// (50MB짜리가 Cloud Run 요청 크기 제한에 걸리지 않게).
export async function uploadSiteFile(file: File): Promise<string> {
  if (file.type !== "application/pdf") throw new Error("PDF 파일만 올릴 수 있어요.");
  if (file.size > 50 * 1024 * 1024) throw new Error("파일은 50MB까지 올릴 수 있어요.");
  const { data } = await send("/files", {
    method: "POST",
    body: JSON.stringify({ name: file.name, type: file.type, size: file.size }),
  });
  const { bucket, path, token, publicUrl } = data as { bucket: string; path: string; token: string; publicUrl: string };
  const { error } = await supabase.storage.from(bucket).uploadToSignedUrl(path, token, file, { contentType: file.type });
  if (error) throw new Error(`파일을 올리지 못했어요: ${error.message}`);
  return publicUrl;
}

export type ThumbnailCandidate ={ url: string; label: string; notionPageId: string | null; names: string[] };

// 후보는 편집기를 여는 동안 한 번만 받는다(이름을 칠 때마다 부르지 않는다 — 고르는 건 화면에서).
let candidates: Promise<ThumbnailCandidate[]> | null = null;
export function fetchThumbnailCandidates(): Promise<ThumbnailCandidate[]> {
  candidates ??= send("/thumbnail-candidates").then(
    (payload) => payload?.data?.candidates ?? [],
    (error) => {
      candidates = null;
      throw error;
    },
  );
  return candidates;
}

// /pr/publish: staging 브랜치에만 있는 커밋과 운영 반영(관리자·PR 팀장). 백엔드 src/pr/staging.ts.
export type StagingStatus = {
  configured: boolean;
  compareUrl: string;
  ahead: { sha: string; message: string; author: string | null; date: string | null }[];
  canPromote: boolean;
};
export const fetchStaging = async (): Promise<StagingStatus> => (await send("/staging")).data;
export const promoteStaging = async (): Promise<StagingStatus & { result: string }> => (await send("/staging", { method: "POST", body: "{}" })).data;

// ghsnu.com이 읽는 공개 내용 그대로(GET /api/v1/site, 로그인 없이 된다). 공개 소개 미리보기가 홈페이지 나머지(글·다른 프로젝트·숫자)를 채우는 데 쓴다.
export type PublicSite = SiteLists & { content: unknown; stats?: unknown };
let publicSite: Promise<PublicSite> | null = null;
export function fetchPublicSite(): Promise<PublicSite> {
  publicSite ??= fetch(`${baseUrl}/api/v1/site`, { headers: { Accept: "application/json" } })
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error("홈페이지 내용을 불러오지 못했어요."))))
    .then((payload) => {
      const data = payload?.data ?? {};
      return { content: data.content ?? null, stats: data.stats, projects: data.projects ?? [], people: data.people ?? [], leaders: data.leaders ?? null, recent: data.recent ?? null, internal: data.internal ?? [] };
    })
    .catch((e) => {
      publicSite = null; // 다음에 다시 시도한다
      throw e;
    });
  return publicSite;
}
