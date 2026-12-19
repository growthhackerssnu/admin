// 19기 트리 꾸미기(Jay 2026-12-17). 19기 회원과 마스터 계정만 트리를 열고, 19기 프로필에만 트리가 있다.
// 편지 내용은 쓴 사람과 마스터(쓴 사람 이름까지), 받는 사람(트리 주인)만 읽는다. 다른 19기는 공개 뒤에도 못 읽는다.
// 받는 사람은 2027-01-16 18시(KST) 공개 전엔 하루에 한 통씩만 열고(누가 썼는지는 모른 채), 공개되면 모두와 쓴 사람이 보인다(Jay 2026-12-20).
// 장식(편지봉투·선물상자 모양의 편지, 스티커)은 언제나 모두에게 보인다.
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { MemberWithOpsRoles } from "@/portal/lib/opsRoles";
import { ApiError } from "./errors";

export const TREE_COHORT = "19";
export const TREE_REVEAL_AT = new Date("2027-01-16T18:00:00+09:00");

export const TREE_WRAPS = ["envelope", "gift"] as const;
export const TREE_PAPERS = ["snowman", "candy", "ginger", "airmail", "holly", "starry", "manuscript", "knit"] as const;
// 슬랙 커스텀 이모지 15개(Jay 큐레이션). 그림은 apps/frontend/public/tree/emoji/<key>.png.
export const TREE_EMOJIS = [
  "jiyun-mazayong", "tired-shrew", "yoyo-seohyun", "rabbit-giseo", "ming-mole", "jaewook-princess", "haircut-minseong",
  "ignore-taesu", "miffy", "waang-jiwon", "awaken-yongeun", "sloth-yeseong", "happy-sujeong", "juicy-yonggeol", "celeb-juhyung",
] as const;
export const TREE_CLASSICS = ["bauble", "star", "candycane", "bell", "gift", "stocking", "pinecone", "snowflake"] as const;

const norm = (id: string) => id.replace(/-/g, "");

export type TreeViewer = { memberId: string; pageId: string | null; master: boolean };

/** 트리를 열 수 있는 사람인지(19기 또는 마스터). 아니면 403. */
export async function treeViewer(member: MemberWithOpsRoles): Promise<TreeViewer> {
  const entry = await prisma.peopleDirectory.findUnique({
    where: { claimedByMemberId: member.id },
    select: { notionPageId: true, cohortNormalized: true },
  });
  if (!member.master && entry?.cohortNormalized !== TREE_COHORT)
    throw new ApiError("FORBIDDEN", "트리 꾸미기는 19기만 쓸 수 있어요.");
  return { memberId: member.id, pageId: entry?.notionPageId ?? null, master: member.master };
}

/** 트리가 있는 프로필(19기)인지. 없으면 404. Notion 페이지 ID 원래 모양(하이픈 포함)을 돌려준다. */
export async function treeOwner(ownerPageId: string): Promise<{ notionPageId: string; name: string; profileImageUrl: string | null }> {
  const candidates = await prisma.profile.findMany({
    where: { cohort: Number(TREE_COHORT) },
    select: { notionPageId: true, name: true, profileImageUrl: true },
  });
  const owner = candidates.find((p) => norm(p.notionPageId) === norm(ownerPageId));
  if (!owner) throw new ApiError("NOT_FOUND", "19기 트리를 찾지 못했어요.");
  return owner;
}

export const isRevealed = (now = new Date()) => now >= TREE_REVEAL_AT;

type LetterAccess = { ownerPageId: string; authorMemberId: string; openedAt: Date | null };

export const isTreeOwner = (ownerPageId: string, viewer: TreeViewer) =>
  viewer.pageId !== null && norm(viewer.pageId) === norm(ownerPageId);

/** 이 편지 내용을 읽을 수 있는지: 마스터(모든 트리), 쓴 사람, 받는 사람은 연 편지만(공개 뒤엔 모두). 다른 사람은 못 읽는다. */
export function canRead(letter: LetterAccess, viewer: TreeViewer, now = new Date()) {
  if (viewer.master || letter.authorMemberId === viewer.memberId) return true;
  return isTreeOwner(letter.ownerPageId, viewer) && (isRevealed(now) || letter.openedAt !== null);
}

/** 쓴 사람 이름을 보여 줄지: 마스터, 쓴 사람 본인, 받는 사람은 공개 뒤에만. */
export function canSeeAuthor(letter: LetterAccess, viewer: TreeViewer, now = new Date()) {
  return viewer.master || letter.authorMemberId === viewer.memberId || (isTreeOwner(letter.ownerPageId, viewer) && isRevealed(now));
}

/** 한국 시간 날짜(YYYY-MM-DD). 받는 사람이 하루에 한 통 여는 기준. */
export const kstDay = (d: Date) => new Date(d.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

/** 받는 사람이 오늘 새 편지를 열 수 있는지: 공개 전, 오늘(KST) 연 편지가 없을 때. */
export function canOpenToday(openedAts: Array<Date | null>, now = new Date()) {
  return !isRevealed(now) && !openedAts.some((d) => d !== null && kstDay(d) === kstDay(now));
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
export function assertEditable(row: { authorMemberId: string } | null, viewer: TreeViewer, now = new Date(), { anyTime = false } = {}) {
  if (!row) throw new ApiError("NOT_FOUND", "찾지 못했어요.");
  if (row.authorMemberId !== viewer.memberId) throw new ApiError("FORBIDDEN", "내가 쓴 편지만 고치거나 삭제할 수 있어요.");
  if (!anyTime && isRevealed(now)) throw new ApiError("FORBIDDEN", "1월 16일에 편지가 열린 뒤엔 고칠 수 없어요.");
}
