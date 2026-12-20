-- NUT 사람을 이름 대신 그핵드인 명단(core.people_directory) ID로 가리킨다(확장 단계).
-- 이름 칸(claimant·name)은 다음 마이그레이션에서 지운다. 명단에 없는 사람만 *_name에 이름을 남긴다.

-- 1. 노션에서 두 번 들어온 20기 4명(최민재·성호준·한태영·홍채연): 가입·프로필이 이어진 행만 남긴다.
--    지우는 행은 그핵드인 명단(hr.profiles)에 없어 동기화가 다시 만들지 않는다.
DELETE FROM "core"."people_directory"
WHERE "id" IN ('cmvsxh75l0019783pbsum7ul8', 'cmvsxg8xf0014783pnca5be5o', 'cmux11ee30004p6d6s416mc0f', 'cmux12u1x0009p6d6xi3c999c')
  AND "claimed_by_member_id" IS NULL;

-- 이름 + 날짜 → 명단 ID. 이름이 한 사람이면 그 사람, 동명이인이면 그날 반기의 운영 기수, 없으면 그다음 기수(신입).
-- 그래도 못 정하면 NULL(이름으로 남긴다). apps/backend/src/nut/lib/people.ts findPersonId와 같은 규칙.
CREATE FUNCTION pg_temp.person_for(raw TEXT, day DATE) RETURNS TEXT LANGUAGE sql STABLE AS $$
  WITH c AS (
    SELECT "id", "cohort_normalized"::INT AS cohort FROM "core"."people_directory"
    WHERE "name_normalized" = regexp_replace(coalesce(raw, ''), '\s+', '', 'g') AND "cohort_normalized" ~ '^[0-9]+$'
  ), p AS (
    SELECT "operating_cohort" AS oc FROM "nut"."finance_periods" WHERE day BETWEEN "period_start" AND "period_end" LIMIT 1
  )
  SELECT CASE
    WHEN (SELECT count(*) FROM c) = 1 THEN (SELECT "id" FROM c)
    ELSE coalesce(
      (SELECT min(c."id") FROM c, p WHERE c.cohort = p.oc HAVING count(*) = 1),
      (SELECT min(c."id") FROM c, p WHERE c.cohort = p.oc + 1 HAVING count(*) = 1)
    )
  END
$$;

-- 2. 거래 내역 청구인
ALTER TABLE "nut"."ledger_entries" ADD COLUMN "claimant_id" TEXT, ADD COLUMN "claimant_name" TEXT;
ALTER TABLE "nut"."ledger_entries" ADD CONSTRAINT "ledger_entries_claimant_id_fkey"
  FOREIGN KEY ("claimant_id") REFERENCES "core"."people_directory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "ledger_entries_claimant_id_idx" ON "nut"."ledger_entries"("claimant_id");

-- 청구서로 지급한 행은 청구한 회원으로.
UPDATE "nut"."ledger_entries" e SET "claimant_id" = d."id"
FROM "nut"."claims" c JOIN "core"."people_directory" d ON d."claimed_by_member_id" = c."member_id"
WHERE c."ledger_entry_id" = e."id" AND btrim(coalesce(e."claimant", '')) <> '';
UPDATE "nut"."ledger_entries" SET "claimant_id" = pg_temp.person_for("claimant", "transaction_date")
WHERE "claimant_id" IS NULL AND btrim(coalesce("claimant", '')) <> '';
UPDATE "nut"."ledger_entries" SET "claimant_name" = btrim("claimant")
WHERE "claimant_id" IS NULL AND btrim(coalesce("claimant", '')) <> '';

-- 3. 청구서 청구인
ALTER TABLE "nut"."claims" ALTER COLUMN "claimant" DROP NOT NULL;
ALTER TABLE "nut"."claims" ADD COLUMN "claimant_id" TEXT, ADD COLUMN "claimant_name" TEXT;
ALTER TABLE "nut"."claims" ADD CONSTRAINT "claims_claimant_id_fkey"
  FOREIGN KEY ("claimant_id") REFERENCES "core"."people_directory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "claims_claimant_id_idx" ON "nut"."claims"("claimant_id");

UPDATE "nut"."claims" c SET "claimant_id" = d."id"
FROM "core"."people_directory" d WHERE d."claimed_by_member_id" = c."member_id";
UPDATE "nut"."claims" SET "claimant_id" = pg_temp.person_for("claimant", "date")
WHERE "claimant_id" IS NULL AND btrim(coalesce("claimant", '')) <> '';
UPDATE "nut"."claims" SET "claimant_name" = btrim("claimant")
WHERE "claimant_id" IS NULL AND btrim(coalesce("claimant", '')) <> '';

-- 4. 환급 계좌: 한 사람에 한 계좌. 이름·기수로 찾는다.
ALTER TABLE "nut"."refund_accounts" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "nut"."refund_accounts" ADD COLUMN "person_id" TEXT;
ALTER TABLE "nut"."refund_accounts" ADD CONSTRAINT "refund_accounts_person_id_fkey"
  FOREIGN KEY ("person_id") REFERENCES "core"."people_directory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE UNIQUE INDEX "refund_accounts_person_id_key" ON "nut"."refund_accounts"("person_id");

UPDATE "nut"."refund_accounts" r SET "person_id" = (
  SELECT min(d."id") FROM "core"."people_directory" d
  WHERE d."name_normalized" = regexp_replace(r."name", '\s+', '', 'g')
    AND d."cohort_normalized" = regexp_replace(coalesce(r."cohort", ''), '[^0-9]', '', 'g')
  HAVING count(*) = 1
);
