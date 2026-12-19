-- 쓴 사람이 직접 적는 서명. 이미 달린 편지는 그동안 서명 자리에 보이던 이름(쓴 사람 이름, 없으면 Master)으로 채운다.
ALTER TABLE "hr"."tree_letters" ADD COLUMN "signature" TEXT;
UPDATE "hr"."tree_letters" t
SET "signature" = COALESCE(
  (SELECT p."name" FROM "core"."people_directory" p WHERE p."claimed_by_member_id" = t."author_member_id"),
  (SELECT CASE WHEN m."is_master" THEN 'Master' END FROM "core"."members" m WHERE m."id" = t."author_member_id")
);
