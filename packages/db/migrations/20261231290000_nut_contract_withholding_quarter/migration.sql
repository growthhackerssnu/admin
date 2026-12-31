-- 원천세를 내는 분기를 인건비와 따로 정한다(12월에 준 인건비의 원천세는 1월에 낸다). 비우면 인건비와 같이.
-- 지금까지는 payout_quarter가 원천세 분기도 정했으므로, 정해 둔 값은 그대로 이어받는다.
SET lock_timeout = '5s';
ALTER TABLE "nut"."project_contracts" ADD COLUMN "withholding_quarter" TEXT;
ALTER TABLE "nut"."project_contracts" ADD CONSTRAINT "project_contracts_withholding_quarter_check" CHECK ("withholding_quarter" ~ '^[0-9]{4}-[1-4]q$');
UPDATE "nut"."project_contracts" SET "withholding_quarter" = "payout_quarter" WHERE "payout_quarter" IS NOT NULL;
RESET lock_timeout;
