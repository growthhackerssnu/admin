# 20261207120000_nut_contract_internal

프로젝트 금액(`nut.project_contracts`)에 **내부 프로젝트**(`internal`, 받는 돈 없음)를 더하고 19기(2026-2h) 26-3Q 데이터를 고친다.

- 내부 프로젝트는 금액을 모두 0으로 보고 수입 계획·부가세·원천세·예상 잔액에서 뺀다. 프로젝트 탭은 '내부 프로젝트 · 받는 돈 없음'으로 조용히 보여주고 '인원 입력' 같은 남은 일을 묻지 않는다.
- 완료(`done`) + 입금일(`received_on`)만 있고 이은 입금 거래가 없으면 '입금 완료 (기록 없음)'으로 보고 더 받을 돈을 0으로 둔다. 수입 계획의 실제 수입은 지금처럼 회계 내역에서만 센다.

데이터(조건: 반기 2026-2h + 이름 + DH 프로젝트 id가 모두 맞을 때만):

| 계약 | 바뀌는 것 |
| --- | --- |
| 그로스해커스 · 그로스해커스의 자료 정리 및 AX | `internal = true`, `type = side`, `status = done`, `personal = false` |
| 세타원 · 쇼츠 추천시스템? | `status = done`, 입금 5건 연결(9/30 여재욱·조민성·성민준·송태수·박지윤, 1,934,000) |
| 워프스페이스 · AI 캐릭터챗의 개인화 추천시스템 설계 | (이미 done) 입금 4건 연결(9/15 최한결·김용걸·양기서·김민주, 1,547,200) |
| 트이다 · KPI 향상을 위한 DA 분석과 DA 분석 자동화 리포트 제공 | `status = done`, 입금 5건 연결(9/23 김주형·이예성·조용은·최서현·한지원, 1,934,000) |

입금 거래 나누기 근거: '26-S 방학 프로젝트' 수입은 14건 × 386,800(= 800,000 × 96.7% ÷ 2) = 5,415,200이고 날짜별로 4·5·5건이다.
팀원 이름을 팀 지원비 청구자(`ledger_entries.claimant` + 팀)와 인물 프로필(`hr.people_cache` 프로젝트 이력)로 맞추면 묶음이 정확히 갈린다.
세 계약 모두 거래가 있어서 마지막 단계(거래 없는 계약에 `received_on = 2026-09-30`)는 운영에서 아무 행도 안 바꾼다.

## 적용 전 미리보기(읽기만 한다)

```sql
SELECT id, name, type, status, personal, supply_amount, received_on
FROM nut.project_contracts
WHERE period_id = '2026-2h'
  AND past_project_id IN ('cmui80hv00056y8qvk921cvea', 'cmui80gd00047y8qvkz653e44', 'cmui80g8g0044y8qv9hjvn2gd', 'cmui80g3z0041y8qv1n3nfi8o')
ORDER BY name;

-- 이을 입금 거래 14건(모두 contract_id가 비어 있어야 한다)
SELECT id, transaction_date, detail, income, contract_id
FROM nut.ledger_entries
WHERE period_id = '2026-2h' AND bucket = '26-S 방학 프로젝트' AND type = 'income'
ORDER BY transaction_date, id;
```

## 적용 후 확인

```sql
SELECT c.name, c.type, c.status, c.internal, c.personal, c.received_on,
       count(e.id) AS receipts, COALESCE(sum(e.income), 0) AS received
FROM nut.project_contracts c
LEFT JOIN nut.ledger_entries e ON e.contract_id = c.id AND e.income > 0
WHERE c.period_id = '2026-2h'
GROUP BY c.id ORDER BY c.name;
-- 기대: 그로스해커스 side/done/internal, 세타원 5건 1,934,000 · 워프스페이스 4건 1,547,200 · 트이다 5건 1,934,000, 모두 done
```
