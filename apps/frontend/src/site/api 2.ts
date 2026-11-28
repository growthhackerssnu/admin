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

async function call(query: string, init?: RequestInit): Promise<Saved> {
  const token = supabase
    ? (await supabase.auth.getSession()).data.session?.access_token
    : undefined;
  const response = await fetch(`${baseUrl}/api/v1/site${query}`, {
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
  // 저장한 적이 없으면 data가 null — 기본 내용(ghsnu.com 복제본)을 쓴다.
  return {
    content: withDefaults(payload?.data?.content),
    updatedAt: payload?.data?.updatedAt ?? undefined,
    projects: payload?.data?.projects ?? [],
    people: payload?.data?.people ?? [],
    publicProjects: payload?.data?.publicProjects ?? [],
    whitepapers: payload?.data?.whitepapers ?? [],
  };
}

// 공개 화면: 숨긴 항목은 서버가 뺀다. 편집 탭(all): 숨긴 항목·모든 기수까지 받아 화면이 거른다.
export const fetchSite = (all = false) => call(all ? "?all=1" : "");
export const saveSite = (content: SiteContent, publicProjects: PublicProject[]) =>
  call("", { method: "PUT", body: JSON.stringify({ content, publicProjects }) });
