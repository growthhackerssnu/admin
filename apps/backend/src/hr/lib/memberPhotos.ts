import { prisma } from "@/lib/prisma";
import { getPeopleList, type PersonSummary } from "./peopleCache";

// 사람 이름 옆 동그란 사진. 회원(core.members) → 가입 때 인증한 그핵드인 페이지(people_directory)
// → 그핵드인 명단(서버 캐시)의 사진 순서로 찾는다. 이름으로 찾는 것보다 정확하다(동명이인).
export type MemberPerson = { personId: string; photo: string | null };

const idKey = (id: string) => id.replace(/-/g, "");

/** 노션 페이지 ID(대시 유무 무관) → 사진 URL. 없으면 null. */
export function photoFinder(people: Pick<PersonSummary, "notionPageId" | "profileImageUrl">[]) {
  const photos = new Map(people.map((p) => [idKey(p.notionPageId), p.profileImageUrl]));
  return (notionPageId: string) => photos.get(idKey(notionPageId)) ?? null;
}

/** 그핵드인 명단을 못 불러와도(노션 장애) 화면은 사진 없이 보인다. */
export async function loadPhotoFinder() {
  return photoFinder(await getPeopleList().catch(() => []));
}

/** 회원 ID → 사진 URL(사진 있는 사람만). 응답에 그대로 싣는다. */
export async function memberPhotos(memberIds: (string | null | undefined)[]): Promise<Record<string, string>> {
  const people = await memberPeople(memberIds).catch(() => new Map<string, MemberPerson>());
  return Object.fromEntries([...people].flatMap(([id, p]) => (p.photo ? [[id, p.photo]] : [])));
}

/** 회원 ID → 그핵드인 페이지·사진. 프로필을 인증하지 않은 회원은 빠진다. */
export async function memberPeople(memberIds: (string | null | undefined)[]): Promise<Map<string, MemberPerson>> {
  const ids = [...new Set(memberIds.filter((id): id is string => !!id))];
  if (ids.length === 0) return new Map();
  const [rows, photo] = await Promise.all([
    prisma.peopleDirectory.findMany({
      where: { claimedByMemberId: { in: ids } },
      select: { claimedByMemberId: true, notionPageId: true },
    }),
    loadPhotoFinder(),
  ]);
  return new Map(
    rows.map((row) => [row.claimedByMemberId!, { personId: row.notionPageId, photo: photo(row.notionPageId) }]),
  );
}
