-- 인건비를 '프로젝트 지원비 > 26-2 비정규 프로젝트' 아래에서 꺼내 따로 대분류로 둔다.
-- '인건비' 대분류 아래 첫 항목(프로젝트 인건비)의 예산은 손으로 적지 않고 프로젝트 계약에서 계산한다
-- (financeRepository periodPayout: 이 반기에 들어오는 프로젝트의 공급가액 − 학회 몫). 저장된 budget은 쓰지 않는다.
-- 기존 '인건비' 항목은 id를 그대로 두고 옮긴다(이은 거래·청구서가 끊기지 않게). 비게 된 부모 항목은 끈다.

-- 1) 예산이 있는 반기마다 '인건비' 대분류(맨 뒤).
INSERT INTO "nut"."budget_nodes" ("id", "name", "parent_id", "level", "kind", "tax_class", "budget", "spent", "sort_order", "period_id")
SELECT 'budget-major-payroll-' || n."period_id", '인건비', NULL, 'major', 'expense', 'tax_deductible_expense', 0, 0, MAX(n."sort_order") + 1, n."period_id"
FROM "nut"."budget_nodes" n
WHERE n."active" AND n."level" = 'major'
  AND NOT EXISTS (
    SELECT 1 FROM "nut"."budget_nodes" m
    WHERE m."period_id" = n."period_id" AND m."active" AND m."level" = 'major' AND btrim(m."name") = '인건비'
  )
GROUP BY n."period_id";

-- 2) 다른 곳 아래 있던 '인건비' 가장 아래 항목을 새 대분류 아래로 옮긴다.
CREATE TEMP TABLE "moved_payroll" ON COMMIT DROP AS
SELECT n."id", n."parent_id" AS "old_parent_id", p."id" AS "major_id"
FROM "nut"."budget_nodes" n
JOIN "nut"."budget_nodes" p ON p."period_id" = n."period_id" AND p."active" AND p."level" = 'major' AND btrim(p."name") = '인건비'
WHERE n."active" AND n."kind" = 'expense' AND btrim(n."name") = '인건비' AND n."level" <> 'major'
  AND n."parent_id" IS DISTINCT FROM p."id"
  AND NOT EXISTS (SELECT 1 FROM "nut"."budget_nodes" c WHERE c."parent_id" = n."id" AND c."active");

UPDATE "nut"."budget_nodes" n
SET "parent_id" = m."major_id", "level" = 'middle', "name" = '프로젝트 인건비', "sort_order" = 1,
    "note" = NULL, "formula" = NULL, "formula_key" = NULL, "formula_expression" = NULL
FROM "moved_payroll" m
WHERE n."id" = m."id";

-- 3) 옮길 항목이 없던 반기는 새로 만든다.
INSERT INTO "nut"."budget_nodes" ("id", "name", "parent_id", "level", "kind", "tax_class", "budget", "spent", "sort_order", "period_id")
SELECT 'budget-middle-payroll-' || p."period_id", '프로젝트 인건비', p."id", 'middle', 'expense', 'tax_deductible_expense', 0, 0, 1, p."period_id"
FROM "nut"."budget_nodes" p
WHERE p."active" AND p."level" = 'major' AND btrim(p."name") = '인건비'
  AND NOT EXISTS (SELECT 1 FROM "nut"."budget_nodes" c WHERE c."parent_id" = p."id" AND c."active");

-- 4) 옮기고 나서 빈 부모(예: '26-2 비정규 프로젝트')는 끈다. 거래·청구서가 이어진 항목은 그대로 둔다.
UPDATE "nut"."budget_nodes" n
SET "active" = false
WHERE n."id" IN (SELECT "old_parent_id" FROM "moved_payroll" WHERE "old_parent_id" IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM "nut"."budget_nodes" c WHERE c."parent_id" = n."id" AND c."active")
  AND NOT EXISTS (SELECT 1 FROM "nut"."ledger_entries" e WHERE e."budget_node_id" = n."id")
  AND NOT EXISTS (SELECT 1 FROM "nut"."claims" c WHERE c."budget_node_id" = n."id");
