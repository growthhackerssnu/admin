// 오늘(한국 시간) 생일인 acting 회원. 생일은 Notion People "생일"(date)에만 있다(DB엔 저장하지 않는다).
// 사이드바·목록의 사진에 파티 모자를 씌우는 데만 쓴다 — 날짜(연도)는 내보내지 않는다.
// 19기는 졸업(alumni)한 뒤에도 생일 테마가 켜진다. 그때는 19기에게만 보인다(onlyCohort, Jay 2026-12-17).
import { prisma } from "@/lib/prisma";
import { memoryGet, memorySet } from "./memoryCache";
import { callNotionRateLimited, getNotionClient } from "./notion";

const KST = 9 * 60 * 60 * 1000;

/** 한국 시간 "MM-DD". */
export const kstMonthDay = (now: Date) => new Date(now.getTime() + KST).toISOString().slice(5, 10);

/** Notion date("1999-12-03" 또는 시각 포함)가 오늘(한국 시간)과 월·일이 같은지. */
export const isBirthday = (date: string, now: Date) => date.slice(5, 10) === kstMonthDay(now);

const norm = (id: string) => id.replace(/-/g, "");

/** 졸업한 뒤에도 생일을 챙기는 기수. 그 기수 회원에게만 보인다. */
export const ALUMNI_BIRTHDAY_COHORTS = ["19"];

/** onlyCohort가 있으면 그 기수 회원에게만 보인다(졸업한 19기). */
export type BirthdayPerson = { notionPageId: string; name: string; onlyCohort?: string };

/** 이 기수(모르면 null)의 회원에게 보일 생일자. */
export const visibleBirthdays = <P extends BirthdayPerson>(people: P[], viewerCohort: string | null) =>
  people.filter((p) => !p.onlyCohort || p.onlyCohort === viewerCohort);

export async function todaysBirthdays(now = new Date()): Promise<BirthdayPerson[]> {
  const key = `birthdays:${kstMonthDay(now)}`;
  const cached = memoryGet<BirthdayPerson[]>(key, 10 * 60 * 1000);
  if (cached) return cached;

  const databaseId = process.env.NOTION_PEOPLE_DATABASE_ID;
  if (!databaseId) throw new Error("NOTION_PEOPLE_DATABASE_ID가 설정되지 않았습니다.");
  const notion = getNotionClient();
  const born: BirthdayPerson[] = [];
  let cursor: string | undefined;
  do {
    const page = await callNotionRateLimited(() =>
      notion.databases.query({
        database_id: databaseId,
        filter: { property: "생일", date: { is_not_empty: true } },
        start_cursor: cursor,
        page_size: 100,
      }),
    );
    for (const row of page.results) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const props = (row as { properties?: Record<string, any> }).properties ?? {};
      const date: string | undefined = props["생일"]?.date?.start;
      if (!date || !isBirthday(date, now)) continue;
      const name = (props.Name?.title ?? []).map((t: { plain_text?: string }) => t.plain_text ?? "").join("");
      born.push({ notionPageId: row.id, name });
    }
    cursor = page.has_more ? (page.next_cursor ?? undefined) : undefined;
  } while (cursor);

  // acting 회원(가입 때 인증한 그핵드인 페이지)만. 졸업한 19기(alumni)는 19기에게만 보이게 표시해 둔다.
  const members = await prisma.member.findMany({
    where: { role: { in: ["acting", "alumni"] }, active: true, claimedPersonEntry: { isNot: null } },
    select: { role: true, claimedPersonEntry: { select: { notionPageId: true, cohortNormalized: true } } },
  });
  const byPage = new Map(members.map((m) => [norm(m.claimedPersonEntry!.notionPageId), m]));
  const result: BirthdayPerson[] = [];
  for (const p of born) {
    const m = byPage.get(norm(p.notionPageId));
    if (m?.role === "acting") result.push(p);
    else if (m && ALUMNI_BIRTHDAY_COHORTS.includes(m.claimedPersonEntry!.cohortNormalized))
      result.push({ ...p, onlyCohort: m.claimedPersonEntry!.cohortNormalized });
  }
  memorySet(key, result);
  return result;
}
