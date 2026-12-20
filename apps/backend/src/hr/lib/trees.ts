// 트리 꾸미기(Jay 2026-12-17). 19·20기 회원과 마스터 계정만 트리를 열고, 19·20기 프로필에만 트리가 있다.
// 19기와 20기는 서로의 트리에도 편지를 단다(Jay 2026-12-21).
// 편지 내용은 쓴 사람과 마스터(쓴 사람 이름까지), 받는 사람(트리 주인)만 읽는다. 다른 사람은 공개 뒤에도 못 읽는다.
// 받는 사람은 공개(19기 트리 2027-01-16 18시, 20기 트리 2027-01-08 18시, KST) 전엔 하루에 한 통씩만 열고(누가 썼는지는 모른 채),
// 공개되면 모두와 쓴 사람이 보인다(Jay 2026-12-20).
// 장식(편지봉투·선물상자 모양의 편지, 스티커)은 언제나 모두에게 보인다.
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { ApiError } from "./errors";

/** 트리가 있는 기수와 그 기수 트리의 편지가 열리는 때. */
export const TREE_REVEAL_AT = {
  "19": new Date("2027-01-16T18:00:00+09:00"),
  "20": new Date("2027-01-08T18:00:00+09:00"),
};
export type TreeCohort = keyof typeof TREE_REVEAL_AT;
export const isTreeCohort = (cohort: string | number | null | undefined): boolean =>
  cohort != null && Object.hasOwn(TREE_REVEAL_AT, String(cohort));

export const TREE_WRAPS = ["envelope", "gift"] as const;
export const TREE_PAPERS = ["snowman", "candy", "ginger", "airmail", "holly", "starry", "manuscript", "knit"] as const;
// 슬랙 커스텀 이모지(Jay 큐레이션): 19기 15개, 20기 13개. 그림은 apps/frontend/public/tree/emoji/<key>.png.
export const TREE_EMOJIS = [
  "jiyun-mazayong", "tired-shrew", "yoyo-seohyun", "rabbit-giseo", "ming-mole", "jaewook-princess", "haircut-minseong",
  "ignore-taesu", "miffy", "waang-jiwon", "awaken-yongeun", "sloth-yeseong", "happy-sujeong", "juicy-yonggeol", "celeb-juhyung",
  "combat-mingi", "cute-hojun", "moist-narim", "chicken-jaehun", "busy-yunju", "duck-yunseo", "scream-taeyoung",
  "catch-minjae", "gomyam-miyoung", "punch-jiwon", "waang-minjun", "union-chaeyeon", "zzz-youngseo",
] as const;
export const TREE_CLASSICS = ["bauble", "star", "candycane", "bell", "gift", "stocking", "pinecone", "snowflake"] as const;

const norm = (id: string) => id.replace(/-/g, "");

export type TreeViewer = { memberId: string; pageId: string | null; master: boolean };

/** 트리를 열 수 있는 사람인지(19·20기 또는 마스터). 아니면 403. */
export async function treeViewer(member: MemberWithOpsRoles): Promise<TreeViewer> {
  const entry = await prisma.peopleDirectory.findUnique({
    where: { claimedByMemberId: member.id },
    select: { notionPageId: true, cohortNormalized: true },
  });
  if (!member.master && !isTreeCohort(entry?.cohortNormalized))
    throw new ApiError("FORBIDDEN", "트리 꾸미기는 19·20기만 쓸 수 있어요.");
  return { memberId: member.id, pageId: entry?.notionPageId ?? null, master: member.master };
}

export type TreeOwner = { notionPageId: string; name: string; cohort: number; revealAt: Date };

/** 트리가 있는 프로필(19·20기)인지. 없으면 404. Notion 페이지 ID 원래 모양(하이픈 포함)과 그 트리가 열리는 때를 돌려준다. */
export async function treeOwner(ownerPageId: string): Promise<TreeOwner> {
  const candidates = await prisma.profile.findMany({
    where: { cohort: { in: Object.keys(TREE_REVEAL_AT).map(Number) } },
    select: { notionPageId: true, name: true, cohort: true },
  });
  const owner = candidates.find((p) => norm(p.notionPageId) === norm(ownerPageId));
  if (!owner || !isTreeCohort(owner.cohort)) throw new ApiError("NOT_FOUND", "트리를 찾지 못했어요.");
  const cohort = Number(owner.cohort);
  return { notionPageId: owner.notionPageId, name: owner.name, cohort, revealAt: TREE_REVEAL_AT[String(cohort) as TreeCohort] };
}

export const isRevealed = (revealAt: Date, now = new Date()) => now >= revealAt;

/** "1월 16일"(KST). 안내 문구에 쓴다. */
export function revealDay(revealAt: Date) {
  const [, m, d] = kstDay(revealAt).split("-").map(Number);
  return `${m}월 ${d}일`;
}

type LetterAccess = { ownerPageId: string; authorMemberId: string; openedAt: Date | null };

export const isTreeOwner = (ownerPageId: string, viewer: TreeViewer) =>
  viewer.pageId !== null && norm(viewer.pageId) === norm(ownerPageId);

/** 이 편지 내용을 읽을 수 있는지: 마스터(모든 트리), 쓴 사람, 받는 사람은 연 편지만(공개 뒤엔 모두). 다른 사람은 못 읽는다. */
export function canRead(letter: LetterAccess, viewer: TreeViewer, revealAt: Date, now = new Date()) {
  if (viewer.master || letter.authorMemberId === viewer.memberId) return true;
  return isTreeOwner(letter.ownerPageId, viewer) && (isRevealed(revealAt, now) || letter.openedAt !== null);
}

/** 쓴 사람 이름을 보여 줄지: 마스터, 쓴 사람 본인, 받는 사람은 공개 뒤에만. */
export function canSeeAuthor(letter: LetterAccess, viewer: TreeViewer, revealAt: Date, now = new Date()) {
  return viewer.master || letter.authorMemberId === viewer.memberId || (isTreeOwner(letter.ownerPageId, viewer) && isRevealed(revealAt, now));
}

/** 한국 시간 날짜(YYYY-MM-DD). 받는 사람이 하루에 한 통 여는 기준. */
export const kstDay = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

/** 받는 사람이 오늘 새 편지를 열 수 있는지: 공개 전, 오늘(KST) 연 편지가 없을 때. */
export function canOpenToday(openedAts: Array<Date | null>, revealAt: Date, now = new Date()) {
  return !isRevealed(revealAt, now) && !openedAts.some((d) => d !== null && kstDay(d) === kstDay(now));
}

const pos = z.number().min(0).max(1);
export const letterInput = z.object({
  wrap: z.enum(TREE_WRAPS),
  paper: z.enum(TREE_PAPERS),
  body: z.string().trim().min(1, "편지를 써 주세요.").max(1000, "편지는 1000자까지 쓸 수 있어요."),
  // 편지 아래 서명. 쓴 사람이 직접 적고, 비우면 서명 없이 보인다.
  signature: z.string().trim().max(30, "서명은 30자까지 쓸 수 있어요.").optional(),
  x: pos,
  y: pos,
});
export const letterPatch = letterInput.partial();
export const decorationInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("emoji"), key: z.enum(TREE_EMOJIS), x: pos, y: pos }),
  z.object({ kind: z.literal("classic"), key: z.enum(TREE_CLASSICS), x: pos, y: pos }),
]);

export function parseOr400<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new ApiError("VALIDATION_ERROR", parsed.error.issues[0]?.message ?? "입력을 확인하세요.");
  return parsed.data;
}

/** 고치기·삭제는 쓴 사람만. 고치기는 공개 전까지, 삭제(anyTime)는 언제든. */
export function assertEditable(
  row: { authorMemberId: string } | null,
  viewer: TreeViewer,
  revealAt: Date,
  now = new Date(),
  { anyTime = false } = {},
) {
  if (!row) throw new ApiError("NOT_FOUND", "찾지 못했어요.");
  if (row.authorMemberId !== viewer.memberId) throw new ApiError("FORBIDDEN", "내가 쓴 편지만 고치거나 삭제할 수 있어요.");
  if (!anyTime && isRevealed(revealAt, now)) throw new ApiError("FORBIDDEN", `${revealDay(revealAt)}에 편지가 열린 뒤엔 고칠 수 없어요.`);
}
