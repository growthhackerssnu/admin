-- 보내기 전 미배정으로 돌린 후보(다음 배정 때 최우선).
ALTER TABLE "dh"."candidates" ADD COLUMN "returned_at" TIMESTAMP(3);
