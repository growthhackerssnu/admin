/** 앱 전체 날짜·시각 표기: "2026.10.29 11:31"(24시간제, 표 칸에서도 한 줄). */
export function formatStamp(value: string | number | Date): string {
  const d = new Date(value);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
