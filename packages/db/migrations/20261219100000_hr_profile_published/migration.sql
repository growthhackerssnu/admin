-- 초대로 막 만든 빈 프로필이 ghsnu.com에 바로 뜨지 않게, 첫 승인 전까지는 null.
ALTER TABLE "hr"."profiles" ADD COLUMN "published_at" TIMESTAMP(3);
-- 지금 있는 사람은 이미 홈페이지에 보이고 있었다.
UPDATE "hr"."profiles" SET "published_at" = "created_at";
