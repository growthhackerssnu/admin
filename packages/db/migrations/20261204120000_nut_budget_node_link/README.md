# 20261204120000_nut_budget_node_link

거래 내역(`nut.ledger_entries`, 지출 행만)·청구서(`nut.claims`)에 `budget_node_id`를 더하고, 기존 행을 같은 반기의 예산 항목 이름으로 이어 채운다.
채우기 규칙은 `migration.sql` 주석에 있다(정확히 같은 이름 → 공백·대소문자·NFC 무시, 둘 다 그 반기에 하나뿐일 때만).

## 적용 후 확인(읽기만 한다)

못 이은 행 수. `미분류`·수입 계획 이름(수입 행)·지난 반기 가져오기 행은 원래 이을 항목이 없어 여기 남는 게 정상이다.
남은 행은 예전처럼 이름으로 집계된다.

```sql
SELECT 'ledger' AS "table", e."period_id", e."type"::text AS "kind", e."bucket",
       count(*) AS "rows",
       (SELECT count(*) FROM "nut"."budget_nodes" n
         WHERE n."active" AND n."period_id" = e."period_id" AND n."name" = e."bucket") AS "same_name_nodes"
FROM "nut"."ledger_entries" e
WHERE e."budget_node_id" IS NULL
GROUP BY e."period_id", e."type", e."bucket"
UNION ALL
SELECT 'claims', c."period_id", c."status"::text, c."bucket", count(*),
       (SELECT count(*) FROM "nut"."budget_nodes" n
         WHERE n."active" AND n."period_id" = c."period_id" AND n."name" = c."bucket")
FROM "nut"."claims" c
WHERE c."budget_node_id" IS NULL
GROUP BY c."period_id", c."status", c."bucket"
ORDER BY 1, 2, 5 DESC;
```

`same_name_nodes`가 2 이상이면 같은 이름 항목이 여러 개라 잇지 않은 것이다. 거래 내역 화면에서 항목을 다시 고르면 id로 이어진다.

반기를 건너 이어진 행이 없는지(0이어야 한다):

```sql
SELECT count(*) FROM "nut"."ledger_entries" e JOIN "nut"."budget_nodes" n ON n."id" = e."budget_node_id" WHERE n."period_id" <> e."period_id";
SELECT count(*) FROM "nut"."claims" c JOIN "nut"."budget_nodes" n ON n."id" = c."budget_node_id" WHERE n."period_id" <> c."period_id";
```
