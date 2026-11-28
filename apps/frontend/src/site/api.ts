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
