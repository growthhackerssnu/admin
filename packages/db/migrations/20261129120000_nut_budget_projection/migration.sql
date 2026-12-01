-- NUT 예상 잔액. 더 쓰거나 받을 돈이 없는 항목은 '종료'로, 횟수가 정해진 지출은 '회당 금액 × 횟수'로 적는다.
-- 모두 기본값이 있어 기존 행은 그대로(진행 중, 정기 지출 없음)다.
ALTER TABLE "nut"."budget_nodes" ADD COLUMN "closed" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "nut"."budget_nodes" ADD COLUMN "recurring_amount" BIGINT;
ALTER TABLE "nut"."budget_nodes" ADD COLUMN "recurring_count" INTEGER;
ALTER TABLE "nut"."income_lines" ADD COLUMN "closed" BOOLEAN NOT NULL DEFAULT false;
