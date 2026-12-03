// 구글폼 응답 시트(CSV로 받은 것) → 면접 가능 시간·지인. 순수 함수라 recruitForms.test.ts로 확인한다.
//
// 시간 그리드: 열 머리가 "9월 3일 토요일 면접 '불가능' 시간을 모두 체크해주세요. [10시]"처럼 날짜와 시(또는 [10:30])를 담고,
//   칸에는 체크한 항목("0분~20분, 20분~40분")이 쉼표로 들어간다. 범위가 겹치는 30분 블록을 칠하고,
//   범위를 못 읽는 글자가 있으면 그 시간 전체를 칠한다. 머리에 '불가'가 있으면 불가 시간, 없으면 가능 시간으로 본다.
// 지인: 줄마다 이름 한 칸 + 아는 지원자 이름들(쉼표) 칸.

export type Day = { date: string; from: string; to: string };

/** RFC 4180 CSV(따옴표 안 쉼표·줄바꿈). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") row.push(cell), (cell = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) row.push(cell), rows.push(row);
  return rows.filter((r) => r.some((x) => x.trim()));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 열 머리 → { 그 날, 시작 분(하루 기준), 길이(분), 불가 여부 }. 날짜·시각이 없으면 null. */
export function parseHeader(header: string, days: Day[]) {
  const md = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(header) ?? /(\d{1,2})\s*\/\s*(\d{1,2})/.exec(header);
  const hm = /\[\s*(\d{1,2})\s*(?:시|:(\d{2}))/.exec(header);
  if (!md || !hm) return null;
  const day = days.find((d) => Number(d.date.slice(5, 7)) === Number(md[1]) && Number(d.date.slice(8, 10)) === Number(md[2]));
  if (!day) return null;
  const start = Number(hm[1]) * 60 + Number(hm[2] ?? 0);
  return { day, start, length: hm[2] ? 30 : 60, negative: /불가/.test(header) };
}

/** 그 칸에서 칠할 30분 블록들. */
function blocksFor(cell: string, day: Day, start: number, length: number): string[] {
  const value = cell.trim();
  if (!value) return [];
  const ranges: [number, number][] = [];
  for (const m of value.matchAll(/(\d{1,2})\s*분?\s*[~\-–]\s*(\d{1,2})?\s*분?/g)) ranges.push([Number(m[1]), m[2] ? Number(m[2]) : length]);
  const covered = ranges.length ? ranges : [[0, length] as [number, number]];
  const out = new Set<string>();
  for (let b = start - (start % 30); b < start + length; b += 30)
    if (covered.some(([from, to]) => start + from < b + 30 && start + to > b)) out.add(`${day.date}T${pad(Math.floor(b / 60))}:${pad(b % 60)}`);
  return [...out];
}

/** 그 날 시간대 안의 모든 30분 블록 */
export function allBlocks(days: Day[]) {
  const out: string[] = [];
  for (const d of days) {
    const [fh, fm] = d.from.split(":").map(Number);
    const [th, tm] = d.to.split(":").map(Number);
    for (let t = fh! * 60 + fm!; t < th! * 60 + tm!; t += 30) out.push(`${d.date}T${pad(Math.floor(t / 60))}:${pad(t % 60)}`);
  }
  return out;
}

/**
 * 시간 그리드 시트 → 줄마다 { 이름 칸들(식별용 글자), 가능 블록, 불가 블록 }.
 * 가능 시간을 묻는 폼이면 available에, 불가를 묻는 폼이면 unavailable에 쌓인다.
 */
export function parseTimeGrid(rows: string[][], days: Day[]) {
  const [head, ...body] = rows;
  if (!head) return { rows: [], timeColumns: 0 };
  const cols = head.map((h) => parseHeader(h, days));
  const timeColumns = cols.filter(Boolean).length;
  return {
    timeColumns,
    rows: body.map((r) => {
      const available = new Set<string>();
      const unavailable = new Set<string>();
      r.forEach((cell, i) => {
        const c = cols[i];
        if (!c) return;
        for (const b of blocksFor(cell, c.day, c.start, c.length)) (c.negative ? unavailable : available).add(b);
      });
      return { cells: r.filter((_, i) => !cols[i]), available: [...available].sort(), unavailable: [...unavailable].sort() };
    }),
  };
}

/** 지인 시트 → { 학회원 이름 칸 글자들, 아는 지원자 이름들 } — 이름 칸은 시트마다 달라 호출하는 쪽이 회원 이름과 맞춘다. */
export function parseAcquaintance(rows: string[][]) {
  const [, ...body] = rows;
  return body.map((r) => ({ cells: r, names: r.flatMap((c) => c.split(/[,，、\n]/).map((x) => x.trim()).filter(Boolean)) }));
}

/** 줄의 칸들에서 사람 찾기: 이메일이 맞으면 그 사람, 아니면 칸 하나가 이름과 같은 사람. */
export function matchPerson<T extends { name: string; email?: string }>(cells: string[], people: T[]): T | undefined {
  const lower = cells.map((c) => c.trim().toLowerCase());
  return (
    people.find((p) => p.email && lower.includes(p.email.toLowerCase())) ??
    people.find((p) => cells.some((c) => c.trim() === p.name)) ??
    people.find((p) => cells.some((c) => c.replace(/\s/g, "") === p.name.replace(/\s/g, "")))
  );
}

/** 드라이브 링크 → 파일 id. */
export function driveFileId(url: string): string | null {
  const m = /\/d\/([A-Za-z0-9_-]{20,})/.exec(url) ?? /[?&]id=([A-Za-z0-9_-]{20,})/.exec(url) ?? /^([A-Za-z0-9_-]{20,})$/.exec(url.trim());
  return m?.[1] ?? null;
}
