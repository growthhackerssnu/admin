import { supabase } from "../lib/supabase";

// 팀 홈 API(/api/v1/ops-tasks). 사람마다 자기가 담당자인 할 일과 운영진 회의만 온다.
const baseUrl = (import.meta.env.VITE_API_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");

export type HomeTeam = "DH" | "HR" | "PR";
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
}

export interface TeamHomeData {
  me: string;
  today: string;
  upcoming: OpsTask[];
  todo: OpsTask[];
  lastYear: { id: string; title: string; kind: TaskKind; startsAt: string | null }[];
  people: { id: string; name: string; hint?: string }[];
  /** 팀원(팀장 먼저, 기수·이름 순). profileId는 그핵드인 페이지. */
  members: { id: string; name: string; lead: boolean; edu: boolean; profileId: string | null; cohort: number | null; department: string | null; photo: string | null }[];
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
};
