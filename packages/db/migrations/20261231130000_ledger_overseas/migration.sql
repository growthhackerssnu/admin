-- 직접 적은 서비스 지출의 국내·해외(청구서에서 온 행은 claims.overseas).
ALTER TABLE "nut"."ledger_entries" ADD COLUMN "overseas" BOOLEAN;
