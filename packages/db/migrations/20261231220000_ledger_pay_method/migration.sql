-- 직접 적은 지출의 결제 수단(biz_card | personal_card | biz_transfer). 청구서에서 온 행은 claims.pay_method를 쓴다.
ALTER TABLE "nut"."ledger_entries" ADD COLUMN "pay_method" TEXT;
