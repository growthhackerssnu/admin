import type { OpsTask } from "./api";

// 팀 홈 날짜 표시(KST). 하루 종일 값은 "YYYY-MM-DD", 시각 값은 ISO다.
const WEEKDAY = "일월화수목금토";

/** 값의 KST 날짜(YYYY-MM-DD). */
export const dayOf = (value: string) => (value.length === 10 ? value : new Date(Date.parse(value) + 9 * 3_600_000).toISOString().slice(0, 10));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
export const weekday = (day: string) => WEEKDAY[new Date(`${day}T00:00:00Z`).getUTCDay()]!;
export const shortDate = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))} (${weekday(day)})`;
export const timeOf = (value: string) => (value.length === 10 ? null : new Date(Date.parse(value) + 9 * 3_600_000).toISOString().slice(11, 16));

/** 할 일 기한: "3일 지남"(danger)·"오늘"(warning)·"내일"·"12/5 (금)"·"날짜 없음". 기간이면 끝 날짜 기준. */
export function dueLabel(task: Pick<OpsTask, "startsAt" | "endsAt">, today: string): { text: string; tone?: "danger" | "warning" } {
  const due = task.endsAt ?? task.startsAt;
  if (!due) return { text: "날짜 없음" };
  const d = daysBetween(today, dayOf(due));
  if (d < 0) return { text: `${-d}일 지남`, tone: "danger" };
  if (d === 0) return { text: "오늘", tone: "warning" };
  if (d === 1) return { text: "내일" };
  return { text: shortDate(dayOf(due)) };
}

/** 일정 한 줄의 때: "16:00"·"종일"·"~12/18 (금)". 오늘 이전에 시작한 기간 일정도 끝까지 보인다. */
export function whenLabel(task: Pick<OpsTask, "startsAt" | "endsAt" | "allDay">) {
  if (!task.startsAt) return "";
  if (task.endsAt && dayOf(task.endsAt) !== dayOf(task.startsAt)) return `~${shortDate(dayOf(task.endsAt))}`;
  return timeOf(task.startsAt) ?? "종일";
}

/** 일정 목록을 날짜별로(오늘 전에 시작한 기간 일정은 오늘 칸에). */
export function groupByDay<T extends Pick<OpsTask, "startsAt">>(tasks: T[], today: string) {
  const groups = new Map<string, T[]>();
  for (const t of tasks) {
    if (!t.startsAt) continue;
    const day = dayOf(t.startsAt) < today ? today : dayOf(t.startsAt);
    groups.set(day, [...(groups.get(day) ?? []), t]);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b));
}
