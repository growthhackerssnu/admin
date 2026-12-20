-- 사람을 이름으로 가리키던 옛 칸을 지운다(축소 단계, 20261231250000·20261231260000 다음).
-- 명단에 있는 사람은 ID만, 명단에 없는 사람만 이름을 남긴다.

-- 옛 백엔드가 확장 마이그레이션과 배포 사이에 이름으로만 쓴 행이 있으면 이름 칸으로 옮긴다
-- (명단 ID 찾기는 다음에 그 행을 고칠 때 서버가 한다).
UPDATE "nut"."ledger_entries" SET "claimant_name" = btrim("claimant")
WHERE "claimant_id" IS NULL AND "claimant_name" IS NULL AND btrim(coalesce("claimant", '')) <> '';
UPDATE "nut"."claims" SET "claimant_name" = btrim("claimant")
WHERE "claimant_id" IS NULL AND "claimant_name" IS NULL AND btrim(coalesce("claimant", '')) <> '';

ALTER TABLE "nut"."ledger_entries" DROP COLUMN "claimant";
ALTER TABLE "nut"."claims" DROP COLUMN "claimant";

-- 환급 계좌·출석 기록: 명단에 있는 사람의 이름(·기수)은 비운다. 명단에서 읽는다.
UPDATE "nut"."refund_accounts" SET "name" = NULL, "cohort" = NULL WHERE "person_id" IS NOT NULL;
DROP INDEX IF EXISTS "nut"."refund_accounts_name_idx";
UPDATE "nut"."attendance_records" SET "name" = NULL WHERE "person_id" IS NOT NULL;
