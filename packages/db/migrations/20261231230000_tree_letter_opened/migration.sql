-- 받는 사람이 공개 전에 편지를 연 시각(하루에 한 통).
ALTER TABLE "hr"."tree_letters" ADD COLUMN "opened_at" TIMESTAMP(3);
