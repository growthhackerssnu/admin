import type { Prisma, PrismaClient } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { loadPhotoFinder } from "@/hr/lib/memberPhotos";
import { normalizeName } from "@/portal/lib/normalize";

// NUT이 가리키는 사람은 그핵드인 명단(core.people_directory) ID로 저장한다. 이름은 명단에서 읽는다.
// 명단에 없는 사람(외부인·명단에서 빠진 사람)만 이름을 따로 저장한다.
// 화면과 주고받는 ID는 그핵드인 페이지 ID(personId = notion_page_id)다: 화면의 사람 목록·프로필 주소가 이 ID를 쓴다.

type Db = PrismaClient | Prisma.TransactionClient;

export type PersonView = { personId: string; name: string; cohort: string; photo: string | null };

/** 명단 ID → 화면에 보일 사람(그핵드인 페이지 ID·이름·기수·사진). */
export async function directoryPeople(ids: (string | null | undefined)[], db: Db = prisma) {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (wanted.length === 0) return new Map<string, PersonView>();
  const [rows, photo] = await Promise.all([
    db.peopleDirectory.findMany({ where: { id: { in: wanted } }, select: { id: true, notionPageId: true, name: true, cohort: true } }),
    loadPhotoFinder(),
  ]);
  return new Map(
    rows.map((row) => [row.id, { personId: row.notionPageId, name: row.name, cohort: row.cohort, photo: photo(row.notionPageId) }]),
  );
}

/** 저장된 (ID, 이름) → 화면 값. ID가 있으면 명단의 이름, 없으면 따로 적힌 이름. */
export function personFields(
  people: Map<string, PersonView>,
  id: string | null | undefined,
  name: string | null | undefined,
) {
  const person = id ? people.get(id) : undefined;
  return person
    ? { name: person.name, personId: person.personId, photo: person.photo ?? undefined }
    : { name: name?.trim() || undefined, personId: undefined, photo: undefined };
}

/** 그핵드인 페이지 ID → 명단 ID. */
export async function directoryIdForPage(pageId: string, db: Db = prisma) {
  return (await db.peopleDirectory.findUnique({ where: { notionPageId: pageId }, select: { id: true } }))?.id ?? null;
}

/**
 * 이름(공백 무시)과 날짜로 명단 ID를 찾는다. 한 사람이면 그 사람, 동명이인이면 그날 반기의 운영 기수,
 * 없으면 그다음 기수(신입). 그래도 못 정하면 null. 마이그레이션 20261231250000의 person_for와 같은 규칙.
 */
export async function findPersonId(name: string, date: string | Date, db: Db = prisma) {
  const key = normalizeName(name);
  if (!key) return null;
  const candidates = await db.peopleDirectory.findMany({ where: { nameNormalized: key }, select: { id: true, cohortNormalized: true } });
  if (candidates.length <= 1) return candidates[0]?.id ?? null;
  const day = typeof date === "string" ? new Date(`${date}T00:00:00Z`) : date;
  const period = await db.nutFinancePeriod.findFirst({
    where: { periodStart: { lte: day }, periodEnd: { gte: day } },
    select: { operatingCohort: true },
  });
  if (!period) return null;
  for (const cohort of [period.operatingCohort, period.operatingCohort + 1]) {
    const hits = candidates.filter((candidate) => Number(candidate.cohortNormalized) === cohort);
    if (hits.length === 1) return hits[0]!.id;
  }
  return null;
}

/**
 * 화면이 보낸 사람 → 저장할 (명단 ID, 이름). personId(그핵드인 페이지 ID)가 있으면 그 사람,
 * 이름만 있으면 명단에서 찾고(옛 화면·명단에 없는 사람), 못 찾으면 이름만 남긴다. 둘 다 비면 사람 없음.
 */
export async function resolvePerson(
  input: { personId?: string | null; name?: string | null },
  date: string | Date,
  db: Db = prisma,
): Promise<{ id: string | null; name: string | null }> {
  if (input.personId) {
    const id = await directoryIdForPage(input.personId, db);
    if (id) return { id, name: null };
  }
  const name = input.name?.trim();
  if (!name) return { id: null, name: null };
  const id = await findPersonId(name, date, db);
  return id ? { id, name: null } : { id: null, name };
}
