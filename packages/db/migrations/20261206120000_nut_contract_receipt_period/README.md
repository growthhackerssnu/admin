# 20261206120000_nut_contract_receipt_period

프로젝트 금액(`nut.project_contracts`)에 **입금 반기**(`receipt_period_id`)와 **입금일**(`received_on`)을 더한다.
수입 계획의 프로젝트 줄은 이제 계약에서 계산한다(`src/nut/lib/contracts.ts` `contractBook` → `incomeGroups` → `mergeIncomeLines`).

- 입금 반기: 이은 입금 거래가 있으면 마지막 입금의 반기 → `receipt_period_id`(미리 입금됨) → 규칙(방학 같은 반기, 정규·사이드 다음 반기).
- 줄 이름: 2Q `26-1`, 3Q `26-S`, 4Q `26-2`, 1Q `26-W`(27-1Q) + 정규/방학/비정규 + ` 프로젝트`.
- 금액: 법인 계약은 공급가액 × 1.1(부가세 포함 입금액), 개인 계약(26-3Q까지)은 학회 몫((금액 − 3.3%) ÷ 2).
- 같은 반기에 같은 이름의 손으로 적은 줄이 있으면 그 줄의 계획 금액만 계약 합계로 바뀐다(행은 그대로, 거래 내역의 수입 이름 매칭도 그대로).
  없으면 `auto:<반기>:<이름>` 줄이 새로 붙는다. 잔금·벌금·이자·학회비·후원금 줄은 그대로 손으로 적는다.
- 예상 잔액은 들어올 돈을 수입 계획 줄로만 세고, 계약에서는 그 반기에 들어오는 계약의 부가세·용역비만 뺀다.
  (전에는 반기 계약 전부의 '남은 돈'을 수입 줄과 따로 더해서 같은 돈을 두 번 셌다.)

데이터: 19기 NNT·사운독·인포시즈·PWC(26-4Q)를 2026-2h 입금으로 정하고, 이미 들어온 NNT·사운독 입금 거래 3건을 계약에 잇는다.

## 적용 전 미리보기(읽기만 한다)

반기별 수입 계획 합계(지금 vs 바꾼 뒤)와 계약에서 계산한 프로젝트 줄. 적용 전에 돌려도 되게 이 마이그레이션의 '미리 입금됨'을 `early`에 적었다.
나눠 받은 계약은 없어서 계약 전체를 입금 반기 하나에 넣는다(앱은 받은 돈을 받은 반기에, 남은 돈을 입금 반기에 나눈다).

```sql
-- 반기별 수입 계획 합계: 지금(손으로 적은 줄) vs 계약에서 계산한 프로젝트 줄로 바꾼 뒤. 읽기만 한다.
-- 적용 전에 돌려도 되게, 이 마이그레이션이 정하는 '미리 입금됨'(19기 4Q NNT·사운독·인포시즈·PWC)은 아래 early에 적었다.
WITH early(past_project_id) AS (
  VALUES ('cmx0nvbz3000e11tuswbqxdqs'), ('cmx0nvb87000b11tukr3nek4h'), ('cmx0nv9hm000511tui6e5jxgb'), ('cmx0nv8so000211tuyibiomrf')
),
received AS (
  SELECT contract_id, max(period_id) AS period_id FROM nut.ledger_entries
  WHERE contract_id IS NOT NULL AND income > 0 GROUP BY contract_id
),
book AS (
  SELECT c.id, c.name,
    COALESCE(r.period_id, CASE WHEN e.past_project_id IS NOT NULL THEN c.period_id END,
      CASE WHEN c.type = 'vacation' THEN c.period_id
           WHEN right(c.period_id, 2) = '1h' THEN left(c.period_id, 4) || '-2h'
           ELSE (left(c.period_id, 4)::int + 1) || '-1h' END) AS receipt_period_id,
    COALESCE(p.year, left(c.period_id, 4)::int) AS year,
    COALESCE(p.quarter, CASE WHEN c.type = 'vacation' THEN CASE WHEN right(c.period_id, 2) = '1h' THEN 1 ELSE 3 END
                             ELSE CASE WHEN right(c.period_id, 2) = '1h' THEN 2 ELSE 4 END END) AS quarter,
    c.type,
    CASE WHEN c.personal THEN round(c.supply_amount * 96.7 / 100 / 2) ELSE c.supply_amount + round(c.supply_amount * 0.1) END AS amount
  FROM nut.project_contracts c
  LEFT JOIN received r ON r.contract_id = c.id
  LEFT JOIN early e ON e.past_project_id = c.past_project_id
  LEFT JOIN dh.past_projects p ON p.id = c.past_project_id
  WHERE c.status <> 'cancelled'
),
groups AS (
  SELECT receipt_period_id AS period_id,
    CASE WHEN quarter = 1 THEN lpad(((year - 1) % 100)::text, 2, '0') || '-W'
         ELSE lpad((year % 100)::text, 2, '0') || '-' || CASE quarter WHEN 2 THEN '1' WHEN 3 THEN 'S' ELSE '2' END END
    || ' ' || CASE type WHEN 'side' THEN '비정규' WHEN 'vacation' THEN '방학' ELSE '정규' END || ' 프로젝트' AS name,
    sum(amount) AS budget, string_agg(name, ', ' ORDER BY name) AS contracts
  FROM book GROUP BY 1, 2
),
periods AS (
  SELECT DISTINCT period_id FROM nut.income_lines UNION SELECT period_id FROM groups
)
SELECT p.period_id,
  (SELECT COALESCE(sum(budget), 0) FROM nut.income_lines l WHERE l.period_id = p.period_id) AS before_total,
  (SELECT COALESCE(sum(budget), 0) FROM nut.income_lines l WHERE l.period_id = p.period_id
     AND NOT EXISTS (SELECT 1 FROM groups g WHERE g.period_id = l.period_id AND g.name = l.name))
  + (SELECT COALESCE(sum(budget), 0) FROM groups g WHERE g.period_id = p.period_id) AS after_total,
  (SELECT string_agg(g.name || ' ' || g.budget || ' (' || g.contracts || ')' ||
     COALESCE(' ← 지금 ' || (SELECT l.budget FROM nut.income_lines l WHERE l.period_id = g.period_id AND l.name = g.name LIMIT 1), ' ← 새 줄'), E'\n')
   FROM groups g WHERE g.period_id = p.period_id) AS project_lines
FROM periods p
WHERE p.period_id IN (SELECT period_id FROM groups) OR p.period_id >= '2026-1h'
ORDER BY 1;
```

2026-11-29 운영 데이터 결과:

| 반기 | 지금 | 바꾼 뒤 | 프로젝트 줄 |
| --- | ---: | ---: | --- |
| 2026-2h (19기) | 60,150,000 | 60,145,200 | 26-2 정규 10,780,000(NNT·사운독) · 26-2 비정규 17,050,000(인포시즈·PWC) · 26-S 방학 5,415,200(세타원·워프스페이스·트이다·그로스해커스, 지금 5,420,000 — 예산안 반올림) |
| 2027-1h (20기) | 54,490,000 | 54,490,000 | 26-2 정규 17,600,000(루나르트·모드하우스·볼라) |

`26-1 정규 프로젝트`(19,340,000)와 `26-W 방학 프로젝트`(19,800,000)는 이은 계약(26-2Q, 27-1Q)이 아직 없어 손으로 적은 금액 그대로다.
27-1Q 프로젝트에 금액을 적으면 `26-W 방학 프로젝트`도 계약 합계로 바뀐다.

예상 잔액(2026-2h)은 크게 바뀐다: 전에는 수입 줄과 별도로 반기 계약 11건의 남은 돈 50,845,200(법인 41,300,000 × 1.1 + 개인 학회 몫 5,415,200)을
더하고 부가세·용역비 15,755,000을 뺐다(+35,090,200 이중 계산). 이제는 이 반기에 들어오는 4건의 부가세 2,530,000과 사이드 용역비 11,625,000만 뺀다.

## 적용 후 확인

```sql
SELECT name, type, receipt_period_id, received_on FROM nut.project_contracts WHERE period_id = '2026-2h' ORDER BY name;
SELECT e.id, e.detail, e.income, c.name FROM nut.ledger_entries e JOIN nut.project_contracts c ON c.id = e.contract_id WHERE e.type = 'income';
```

## 볼라 팀 지원비가 프로젝트와 안 이어진 것(따로 돌린다 — 이 마이그레이션에 넣지 않았다)

원인: 볼라 팀 지원비는 예전에 이름만으로 만든 `볼라`(`accounting-49ebd02f…`, 예산 780,000 + 450,000, 거래 11건 381,181원)인데 프로젝트에 이어져 있지 않았다.
프로젝트 줄 편집기는 그 프로젝트에 이은 팀만 찾으므로 '팀 지원비 만들기' 폼을 보여줬고, 거기서 저장해 빈 팀 `볼라 · 볼라 (26.4Q)`(`accounting-495f2c3c…`, 예산 0, 거래 0)가
새로 만들어져 프로젝트에 이어졌다. 그래서 프로젝트 줄엔 0 / 0, 실제 예산·사용 내역은 '프로젝트 연결 필요' 칸에 따로 있다.
(앱도 고쳤다: 프로젝트에 이은 팀이 없고 안 이은 프로젝트 팀이 있으면 편집기가 새로 만들기 전에 '이미 있는 팀 지원비 잇기'를 먼저 보여준다.)

데이터 고치기(빈 팀을 지우고 예전 팀을 프로젝트에 잇는다. 조건이 안 맞으면 아무것도 안 바뀐다):

```sql
BEGIN;
DELETE FROM nut.accounting_summaries
WHERE id = 'accounting-495f2c3c-5a38-46ef-afd8-a536081f1f39'
  AND support_budget = 0 AND technical_budget = 0
  AND NOT EXISTS (SELECT 1 FROM nut.ledger_entries WHERE team_id = 'accounting-495f2c3c-5a38-46ef-afd8-a536081f1f39');
UPDATE nut.accounting_summaries
SET past_project_id = 'cmx0nva1r000711tu5dgjli27'
WHERE id = 'accounting-49ebd02f-76b2-4b00-967f-1890ba2191e9'
  AND past_project_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM nut.accounting_summaries WHERE past_project_id = 'cmx0nva1r000711tu5dgjli27');
COMMIT;
```

앱에서 해도 된다: 프로젝트 탭 → 볼라 → 팀 지원비 '팀 지우기'(빈 팀) → 아래 '팀 지원비 · 프로젝트 연결 필요'의 `볼라`에서 프로젝트 고르기.
