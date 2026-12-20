-- 출석 기록의 사람을 이름 대신 그핵드인 명단(core.people_directory) ID로 가리킨다(확장 단계).
-- name은 명단에 없는 사람만 쓰는 칸이 된다(명단에 있는 사람의 이름은 다음 마이그레이션에서 비운다).

-- 이름 + 날짜 → 명단 ID. 20261231250000_nut_person_ids와 같은 규칙(동명이인은 그날 반기의 운영 기수, 그다음 신입 기수).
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

ALTER TABLE "nut"."attendance_records" ALTER COLUMN "name" DROP NOT NULL;
ALTER TABLE "nut"."attendance_records" ADD COLUMN "person_id" TEXT;
ALTER TABLE "nut"."attendance_records" ADD CONSTRAINT "attendance_records_person_id_fkey"
  FOREIGN KEY ("person_id") REFERENCES "core"."people_directory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "attendance_records_person_id_idx" ON "nut"."attendance_records"("person_id");

-- 이메일이 가입한 회원이면 그 회원의 프로필.
UPDATE "nut"."attendance_records" r SET "person_id" = d."id"
FROM "core"."members" m JOIN "core"."people_directory" d ON d."claimed_by_member_id" = m."id"
WHERE lower(m."email") = lower(r."email");
-- 아니면 노션 명단 이메일이 한 사람과 맞을 때.
UPDATE "nut"."attendance_records" r SET "person_id" = (
  SELECT min(d."id") FROM "core"."people_directory" d WHERE lower(d."known_email") = lower(r."email") HAVING count(*) = 1
) WHERE r."person_id" IS NULL AND r."email" IS NOT NULL;
-- 그래도 없으면 이름과 날짜로.
UPDATE "nut"."attendance_records" SET "person_id" = pg_temp.person_for("name", "date")
WHERE "person_id" IS NULL;
