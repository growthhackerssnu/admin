-- NUT 프로젝트 금액(계약)에 '내부 프로젝트'(받는 돈 없음)를 더하고, 19기(2026-2h) 26-3Q 프로젝트 데이터를 고친다.
-- 내부 프로젝트는 수입·부가세·원천세 계산에서 빠진다(src/nut/lib/contracts.ts contractNumbers).
--
-- 운영 적용: 다시 돌려도 안전하다(IF NOT EXISTS, 조건이 맞는 행만 바뀜). 기본값이 있는 boolean 열 추가라 메타데이터만 바뀐다.
-- 데이터 고치기는 반기(2026-2h) + 이름 + DH 프로젝트 id가 모두 맞을 때만 바뀐다 — 다른 환경엔 이 행이 없어서 아무것도 안 바뀐다.
SET lock_timeout = '5s';

ALTER TABLE "nut"."project_contracts" ADD COLUMN IF NOT EXISTS "internal" BOOLEAN NOT NULL DEFAULT false;

-- 1) 그로스해커스 · 그로스해커스의 자료 정리 및 AX: 학회 내부 사이드 프로젝트라 받는 돈이 없었다.
--    내부 프로젝트로 표시하고 유형을 사이드로, 상태를 완료로 바꾼다. 받는 돈이 없으니 개인 계약도 아니다.
UPDATE "nut"."project_contracts"
SET "internal" = true, "type" = 'side', "status" = 'done', "personal" = false
WHERE "period_id" = '2026-2h'
  AND "past_project_id" = 'cmui80hv00056y8qvk921cvea'
  AND "name" LIKE '그로스해커스 ·%'
  AND "supply_amount" = 0
  AND NOT "internal";

-- 2) 26-3Q 방학 프로젝트(세타원·워프스페이스·트이다)는 끝났고 학회 몫도 받았다 → 완료.
UPDATE "nut"."project_contracts"
SET "status" = 'done'
WHERE "period_id" = '2026-2h'
  AND "type" = 'vacation'
  AND "status" <> 'done'
  AND (("past_project_id" = 'cmui80gd00047y8qvkz653e44' AND "name" LIKE '세타원 ·%')
    OR ("past_project_id" = 'cmui80g8g0044y8qv9hjvn2gd' AND "name" LIKE '워프스페이스 ·%')
    OR ("past_project_id" = 'cmui80g3z0041y8qv1n3nfi8o' AND "name" LIKE '트이다 ·%'));

-- 3) 받은 돈을 계약에 잇는다. '26-S 방학 프로젝트' 수입 14건(1인 386,800 = 800,000 × 96.7% ÷ 2)을
--    팀원 이름으로 나눴다(팀 지원비 청구자·인물 프로필의 프로젝트와 입금 묶음 날짜가 같다):
--    워프스페이스 4명 9/15 1,547,200 · 트이다 5명 9/23 1,934,000 · 세타원 5명 9/30 1,934,000.
UPDATE "nut"."ledger_entries" e
SET "contract_id" = c."id"
FROM "nut"."project_contracts" c
WHERE e."contract_id" IS NULL
  AND e."period_id" = '2026-2h'
  AND e."type" = 'income'
  AND e."bucket" = '26-S 방학 프로젝트'
  AND e."income" = 386800
  AND c."period_id" = '2026-2h'
  AND (
    (c."past_project_id" = 'cmui80g8g0044y8qv9hjvn2gd' AND e."id" IN (
      'ledger-excel-149', 'ledger-excel-150', 'ledger-excel-152', 'ledger-excel-153')) -- 워프스페이스: 최한결·김용걸·양기서·김민주
    OR (c."past_project_id" = 'cmui80g3z0041y8qv1n3nfi8o' AND e."id" IN (
      'ledger-excel-169', 'ledger-excel-170', 'ledger-excel-171', 'ledger-excel-172', 'ledger-excel-173')) -- 트이다: 김주형·이예성·조용은·최서현·한지원
    OR (c."past_project_id" = 'cmui80gd00047y8qvkz653e44' AND e."id" IN (
      'ledger-excel-180', 'ledger-excel-181', 'ledger-excel-182', 'ledger-excel-183', 'ledger-excel-184')) -- 세타원: 여재욱·조민성·성민준·송태수·박지윤
  );

-- 4) 이은 입금 거래가 없는 26-3Q 계약만 입금일을 9월 말로 적는다(앱이 '입금 완료 (기록 없음)'으로 보여준다).
--    운영 데이터는 위 3)에서 세 건 모두 거래가 이어져서 여기서 바뀌는 행이 없다.
UPDATE "nut"."project_contracts" c
SET "received_on" = DATE '2026-09-30'
WHERE c."period_id" = '2026-2h'
  AND c."type" = 'vacation'
  AND c."status" = 'done'
  AND c."received_on" IS NULL
  AND c."past_project_id" IN ('cmui80gd00047y8qvkz653e44', 'cmui80g8g0044y8qv9hjvn2gd', 'cmui80g3z0041y8qv1n3nfi8o')
  AND NOT EXISTS (
    SELECT 1 FROM "nut"."ledger_entries" e WHERE e."contract_id" = c."id" AND e."income" > 0
  );
