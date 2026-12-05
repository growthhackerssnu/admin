// 세금 탭의 기한 표시·CSV 도우미.

export function daysLeft(date: string, today: string) {
  const diff = (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
  return diff < 0 ? null : diff;
}

export function dDayLabel(date: string, today: string) {
  const left = daysLeft(date, today);
  return left === null ? "지남" : left === 0 ? "D-day" : `D-${left}`;
}

// 엑셀에서 바로 열리는 CSV. 쉼표·따옴표·줄바꿈이 든 칸은 따옴표로 감싼다.
export function toCsv(rows: Array<Array<string | number>>) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const text = String(cell);
          return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
        })
        .join(","),
    )
    .join("\n");
}
