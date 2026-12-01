-- NUT 프로젝트 금액(계약)의 입금 반기. 수입 계획의 프로젝트 줄('26-2 정규 프로젝트' 등)을 손으로 적지 않고
-- 그 반기에 들어올 계약 합계로 계산한다(src/nut/lib/contracts.ts contractBook). 규칙: 방학은 같은 반기,
-- 정규·사이드는 다음 반기. 아래 열은 규칙과 다를 때만 적는다('이번 반기에 미리 입금됨').
--
-- 운영 적용: 다시 돌려도 안전하다(IF NOT EXISTS, 빈 칸만 채움). nullable 열 추가라 메타데이터만 바뀐다.
-- 수입 계획 줄(income_lines)은 고치지 않는다 — 같은 반기에 같은 이름의 줄이 있으면 앱이 그 줄의 계획 금액을
-- 계약 합계로 바꿔 보여준다(손으로 적은 금액은 그대로 남아 되돌릴 수 있다). 반기별 전후 합계는 README의 미리보기 쿼리.
SET lock_timeout = '5s';

ALTER TABLE "nut"."project_contracts" ADD COLUMN IF NOT EXISTS "receipt_period_id" TEXT;
ALTER TABLE "nut"."project_contracts" ADD COLUMN IF NOT EXISTS "received_on" DATE;

-- 19기(2026-2h)에 미리 들어온(들어올) 26-4Q 프로젝트: NNT·사운독(정규), 인포시즈·PWC(사이드).
-- 예산안의 '26-2 정규 프로젝트'(NNT 480×1.1 + 사운독 500×1.1)·'26-2 비정규 프로젝트'(인포시즈 650×1.1 + PWC 900×1.1)와 같다.
-- 다른 환경엔 이 프로젝트가 없어서 아무 행도 안 바뀐다.
UPDATE "nut"."project_contracts"
SET "receipt_period_id" = '2026-2h'
WHERE "receipt_period_id" IS NULL
  AND "period_id" = '2026-2h'
  AND "past_project_id" IN (
    'cmx0nvbz3000e11tuswbqxdqs', -- NNT (26.4Q)
    'cmx0nvb87000b11tukr3nek4h', -- 사운독 (26.4Q)
    'cmx0nv9hm000511tui6e5jxgb', -- 인포시즈 (26.4Q-S)
    'cmx0nv8so000211tuyibiomrf'  -- PWC (26.4Q-S)
  );

-- 이미 들어온 입금 거래를 계약에 잇는다(받은 돈·입금일·부가세 공급시기가 여기서 나온다).
UPDATE "nut"."ledger_entries" e
SET "contract_id" = c."id"
FROM "nut"."project_contracts" c
WHERE e."contract_id" IS NULL
  AND e."period_id" = '2026-2h'
  AND e."type" = 'income'
  AND (
    (e."id" = 'ledger-7c35dcf7-ea4d-4cc0-ad03-997945189519' AND c."past_project_id" = 'cmx0nvbz3000e11tuswbqxdqs') -- NNT 5,280,000
    OR (e."id" IN ('ledger-bcf1616f-70bb-4852-a80f-1253174593dc', 'ledger-a9ef1d58-dad8-418c-bcd3-67750bd7f9a0')
        AND c."past_project_id" = 'cmx0nvb87000b11tukr3nek4h') -- 사운독 500,000 + 5,000,000
  );

RESET lock_timeout;
