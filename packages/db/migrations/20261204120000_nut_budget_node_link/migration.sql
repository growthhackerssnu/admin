-- 거래 내역·청구서를 예산 항목에 이름 대신 id(budget_node_id)로 잇는다. 항목 이름을 바꿔도 실제 지출 집계가 끊기지 않는다.
-- bucket(이름) 열은 그대로 둔다: 기록 당시 이름(화면 툴팁)·가져오기·수입 계획 줄 이름에 쓴다.
-- 집계는 budget_node_id가 있으면 그것으로, 없으면(못 이은 행) 예전처럼 같은 반기의 같은 이름으로 한다.
--
-- 운영 적용: 다시 돌려도 안전하다(IF NOT EXISTS, budget_node_id가 빈 행만 채움, 제약은 없을 때만 만든다).
-- nullable 열 추가는 메타데이터만 바꾼다. 표가 작아(수천 행) 인덱스·채우기도 금방 끝난다.
-- 다른 트랜잭션이 표를 오래 잡고 있으면 기다리지 않고 실패하게 lock_timeout을 둔다 — 실패하면 그냥 다시 돌리면 된다.
SET lock_timeout = '5s';

ALTER TABLE "nut"."ledger_entries" ADD COLUMN IF NOT EXISTS "budget_node_id" TEXT;
ALTER TABLE "nut"."claims" ADD COLUMN IF NOT EXISTS "budget_node_id" TEXT;

-- 채우기 규칙(거래·청구서 같음). 같은 반기(period_id)의 활성(active) 항목만 본다 — 지금 집계도 활성 항목만 센다.
-- 거래는 지출 행만 잇는다. 수입 행의 bucket은 수입 계획 줄(income_lines) 이름이라 지금처럼 이름으로 맞춘다.
-- 1) 이름이 정확히 같은 항목이 그 반기에 하나뿐이면 잇는다.
-- 2) 남은 행은 공백(앞뒤·중간)·대소문자·유니코드 정규화(NFC) 차이를 무시하고 비교해, 하나뿐이면 잇는다.
-- 같은 이름의 항목이 둘 이상이면(예: 대분류마다 '기타') 어느 쪽인지 모르므로 잇지 않는다 → 이름 집계가 그대로 이어진다.
-- '미분류'처럼 맞는 항목이 없는 행도 비워 둔다. 못 이은 행 수는 같은 폴더 README.md의 확인 쿼리로 본다.
WITH unique_names AS (
  SELECT "period_id", "name", min("id") AS "id"
  FROM "nut"."budget_nodes" WHERE "active"
  GROUP BY "period_id", "name" HAVING count(*) = 1
)
UPDATE "nut"."ledger_entries" e SET "budget_node_id" = u."id"
FROM unique_names u
WHERE e."budget_node_id" IS NULL AND e."type" = 'expense' AND e."period_id" = u."period_id" AND e."bucket" = u."name";

WITH unique_keys AS (
  SELECT "period_id", lower(regexp_replace(normalize("name", NFC), '\s', '', 'g')) AS "key", min("id") AS "id"
  FROM "nut"."budget_nodes" WHERE "active"
  GROUP BY 1, 2 HAVING count(*) = 1
)
UPDATE "nut"."ledger_entries" e SET "budget_node_id" = u."id"
FROM unique_keys u
WHERE e."budget_node_id" IS NULL AND e."type" = 'expense' AND e."period_id" = u."period_id"
  AND lower(regexp_replace(normalize(e."bucket", NFC), '\s', '', 'g')) = u."key";

WITH unique_names AS (
  SELECT "period_id", "name", min("id") AS "id"
  FROM "nut"."budget_nodes" WHERE "active"
  GROUP BY "period_id", "name" HAVING count(*) = 1
)
UPDATE "nut"."claims" c SET "budget_node_id" = u."id"
FROM unique_names u
WHERE c."budget_node_id" IS NULL AND c."period_id" = u."period_id" AND c."bucket" = u."name";

WITH unique_keys AS (
  SELECT "period_id", lower(regexp_replace(normalize("name", NFC), '\s', '', 'g')) AS "key", min("id") AS "id"
  FROM "nut"."budget_nodes" WHERE "active"
  GROUP BY 1, 2 HAVING count(*) = 1
)
UPDATE "nut"."claims" c SET "budget_node_id" = u."id"
FROM unique_keys u
WHERE c."budget_node_id" IS NULL AND c."period_id" = u."period_id"
  AND lower(regexp_replace(normalize(c."bucket", NFC), '\s', '', 'g')) = u."key";

CREATE INDEX IF NOT EXISTS "ledger_entries_budget_node_id_idx" ON "nut"."ledger_entries"("budget_node_id");
CREATE INDEX IF NOT EXISTS "claims_budget_node_id_idx" ON "nut"."claims"("budget_node_id");

-- 항목 행이 실제로 지워지면 연결만 풀린다(이름 집계로 돌아감). 화면의 '삭제'는 active=false라 이 경우가 아니다 —
-- 연결된 거래·청구서가 있으면 앱이 삭제를 막는다.
-- NOT VALID로 먼저 걸고 VALIDATE는 따로 해서 검사 동안 쓰기를 막지 않는다.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ledger_entries_budget_node_id_fkey') THEN
    ALTER TABLE "nut"."ledger_entries" ADD CONSTRAINT "ledger_entries_budget_node_id_fkey"
      FOREIGN KEY ("budget_node_id") REFERENCES "nut"."budget_nodes"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'claims_budget_node_id_fkey') THEN
    ALTER TABLE "nut"."claims" ADD CONSTRAINT "claims_budget_node_id_fkey"
      FOREIGN KEY ("budget_node_id") REFERENCES "nut"."budget_nodes"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;
  END IF;
END $$;
ALTER TABLE "nut"."ledger_entries" VALIDATE CONSTRAINT "ledger_entries_budget_node_id_fkey";
ALTER TABLE "nut"."claims" VALIDATE CONSTRAINT "claims_budget_node_id_fkey";

RESET lock_timeout;
