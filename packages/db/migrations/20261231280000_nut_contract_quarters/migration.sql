-- 프로젝트 계약의 대금·부가세·인건비가 오가는 분기를 따로 정한다("2027-1q").
-- 인건비는 이번 분기에 주고 대금은 다음 해에 받는 계약이 있다. 비우면 지금처럼 부가세·인건비가 대금을 따라간다.
-- nullable 열만 더해서 기존 행과 옛 코드에 영향이 없다.
SET lock_timeout = '5s';
ALTER TABLE "nut"."project_contracts" ADD COLUMN "receipt_quarter" TEXT;
ALTER TABLE "nut"."project_contracts" ADD COLUMN "vat_quarter" TEXT;
ALTER TABLE "nut"."project_contracts" ADD COLUMN "payout_quarter" TEXT;
ALTER TABLE "nut"."project_contracts" ADD CONSTRAINT "project_contracts_receipt_quarter_check" CHECK ("receipt_quarter" ~ '^[0-9]{4}-[1-4]q$');
ALTER TABLE "nut"."project_contracts" ADD CONSTRAINT "project_contracts_vat_quarter_check" CHECK ("vat_quarter" ~ '^[0-9]{4}-[1-4]q$');
ALTER TABLE "nut"."project_contracts" ADD CONSTRAINT "project_contracts_payout_quarter_check" CHECK ("payout_quarter" ~ '^[0-9]{4}-[1-4]q$');
RESET lock_timeout;
