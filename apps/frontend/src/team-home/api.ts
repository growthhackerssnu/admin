import { supabase } from "../lib/supabase";

// 팀 홈 API(/api/v1/ops-tasks). 사람마다 자기가 담당자인 할 일과 운영진 회의만 온다.
const baseUrl = (import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");

export type HomeTeam = "DH" | "HR" | "PR" | "NUT";
export type TaskKind = "schedule" | "work" | "meeting";
export type TaskStatus = "todo" | "doing" | "done";

export interface OpsTask {
  id: string;
  title: string;
  kind: TaskKind;
  status: TaskStatus;
  teams: string[];
  category: string | null;
  allDay: boolean;
  /** 하루 종일이면 YYYY-MM-DD, 아니면 ISO 시각. */
  startsAt: string | null;
  endsAt: string | null;
  assignees: { id: string | null; name: string }[];
  /** 노션에서 옮겨 온 것이면 원래 페이지(회의록 본문 등). */
  notionUrl: string | null;
}

export interface TeamMember {
  id: string;
  name: string;
  /** 팀장·회장·총무·"에듀" 같은 이름표. 팀원이면 null. */
  title: string | null;
  profileId: string | null;
  cohort: number | null;
  photo: string | null;
}

export interface TeamHomeData {
  me: string;
  today: string;
  /** 지금 운영 기수 */
  cohort: number | null;
  upcoming: OpsTask[];
  todo: OpsTask[];
  meetings: OpsTask[];
  timeline: OpsTask[];
  previous: { cohort: number | null; tasks: { id: string; title: string; kind: TaskKind; startsAt: string; originalDate: string }[] };
  links: { id: string; title: string; url: string; kind: string | null; common: boolean }[];
  members: TeamMember[];
  /** 담당자 고르기 명단(관리자 계정 제외). groups는 "@gh" 같은 묶음 키. */
  people: { id: string; name: string; hint?: string; groups: string[] }[];
  groups: { key: string; label: string }[];
}

export interface TaskInput {
  title: string;
  kind: TaskKind;
  date: string | null;
  time: string | null;
  endDate: string | null;
  assigneeIds: string[];
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const session = (await supabase.auth.getSession()).data.session;
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
    },
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) throw new Error(payload?.error?.message ?? "서버에 연결하지 못했어요.");
  return payload.data as T;
}

export const teamHomeApi = {
  load: (team: HomeTeam) => request<TeamHomeData>(`/api/v1/ops-tasks?team=${team}`),
  create: (team: HomeTeam, input: TaskInput) => request<{ id: string }>("/api/v1/ops-tasks", { method: "POST", body: JSON.stringify({ ...input, team }) }),
  update: (id: string, patch: Partial<TaskInput> & { status?: TaskStatus }) =>
    request<{ id: string }>(`/api/v1/ops-tasks/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  remove: (id: string) => request<{ id: string }>(`/api/v1/ops-tasks/${id}`, { method: "DELETE" }),
  addLink: (team: HomeTeam, link: { title: string; url: string }) => request<{ id: string }>("/api/v1/ops-links", { method: "POST", body: JSON.stringify({ ...link, team }) }),
  removeLink: (id: string) => request<{ id: string }>(`/api/v1/ops-links/${id}`, { method: "DELETE" }),
};
