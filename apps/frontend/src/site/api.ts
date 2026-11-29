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

type Saved = SiteLists & {
  content: SiteContent;
  updatedAt?: string;
  // 편집 탭(all)에서만 온다.
  publicProjects: PublicProject[];
  whitepapers: WhitepaperOption[];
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
    throw new Error(payload?.error?.message ?? "홈페이지 내용을 불러오지 못했습니다.");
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
  };
}

// 공개 화면: 숨긴 항목은 서버가 뺀다. 편집 탭(all): 숨긴 항목·모든 기수까지 받아 화면이 거른다.
export const fetchSite = (all = false) => call(all ? "?all=1" : "");
// publicProjects는 이 화면에서 공개 소개를 고쳤을 때만 보낸다. 안 고쳤는데 보내면, 그사이 '승인 요청'에서
// 승인된 소개를 옛 목록으로 덮어쓴다.
export const saveSite = (content: SiteContent, publicProjects?: PublicProject[]) =>
  call("", { method: "PUT", body: JSON.stringify({ content, publicProjects }) });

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
};

export const fetchProjectRequests = async (): Promise<ProjectRequest[]> =>
  (await send("/project-requests")).data.requests;
export const reviewProjectRequest = async (
  id: string,
  action: "approve" | "reject",
  note?: string,
): Promise<ProjectRequest> =>
  (await send(`/project-requests/${id}/${action}`, { method: "POST", body: JSON.stringify({ note }) }).finally(() => void refreshNotifications())).data;

// /pr 편집기에서 직접 올리는 이미지(백엔드 src/pr/siteImages.ts). 진행률을 보이려고 fetch 대신 XHR.
export async function uploadSiteImage(file: File, kind: "thumbnail" | "body", onProgress?: (percent: number) => void): Promise<string> {
  if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) throw new Error("PNG·JPG·WEBP·GIF 이미지만 올릴 수 있습니다.");
  if (file.size > 10 * 1024 * 1024) throw new Error("이미지는 10MB까지 올릴 수 있습니다.");
  const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token : undefined;
  const form = new FormData();
  form.append("file", file);
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${baseUrl}/api/v1/site/images${kind === "thumbnail" ? "?kind=thumbnail" : ""}`);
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
      else reject(new Error(payload?.error?.message ?? "이미지를 올리지 못했습니다."));
    };
    xhr.onerror = () => reject(new Error("이미지를 올리지 못했습니다. 연결을 확인하세요."));
    xhr.send(form);
  });
}

export type ThumbnailCandidate = { url: string; label: string; notionPageId: string | null; names: string[] };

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
