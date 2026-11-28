// 프로젝트 분기 선택지. 값은 "2026-4", 보이는 이름은 Notion 분기 속성과 같은 "26-4Q".
export type QuarterChoice = { value: string; label: string; year: number; quarter: number };

const choice = (year: number, quarter: number): QuarterChoice => ({
  value: `${year}-${quarter}`,
  label: `${String(year % 100).padStart(2, "0")}-${quarter}Q`,
  year,
  quarter,
});

// 다음 분기부터 2020-1Q까지 최신순.
export function quarterChoices(now = new Date()): QuarterChoice[] {
  let year = now.getFullYear();
  let quarter = Math.floor(now.getMonth() / 3) + 2;
  if (quarter > 4) {
    year += 1;
    quarter = 1;
  }
  const out: QuarterChoice[] = [];
  for (; year >= 2020; year--, quarter = 4) {
    for (; quarter >= 1; quarter--) out.push(choice(year, quarter));
  }
  return out;
}

// "26-4Q" → 2026년 4분기. 형식이 다르면 null.
export function parseQuarterLabel(label: string | null): QuarterChoice | null {
  const match = label?.match(/^(\d{2})-([1-4])Q/);
  return match ? choice(2000 + Number(match[1]), Number(match[2])) : null;
}
