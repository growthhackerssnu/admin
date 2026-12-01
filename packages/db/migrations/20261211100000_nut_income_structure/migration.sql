-- 수입 계획을 잔금 → 프로젝트 수입(중분류: 지난 학기 정규·비정규, 방학 정규·비정규, 인턴 학회비, 이번 학기 정규·비정규) → 벌금 → 이자로 본다.
--   income_lines.carry_auto   잔금 줄의 계획 금액을 지난 반기 '지금 기준 예상 잔액'에서 자동으로 가져온다. 금액을 손으로 고치면 false
--   income_placeholders       아직 이을 프로젝트(계약)가 없을 때 숫자만 채우는 더미 프로젝트. group_name = 수입 줄 이름('26-W 방학 프로젝트')
--                             amount는 수입 줄과 같은 단위(부가세 포함 입금액). 그룹의 계획 금액 = 계약 합계 + 더미 합계

ALTER TABLE "nut"."income_lines" ADD COLUMN "carry_auto" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "nut"."income_placeholders" (
    "id" TEXT NOT NULL,
    "period_id" TEXT NOT NULL,
    "group_name" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amount" BIGINT NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "income_placeholders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "income_placeholders_amount_check" CHECK ("amount" >= 0)
);
CREATE INDEX "income_placeholders_period_id_group_name_idx" ON "nut"."income_placeholders"("period_id", "group_name");
ALTER TABLE "nut"."income_placeholders" ADD CONSTRAINT "income_placeholders_period_id_fkey"
  FOREIGN KEY ("period_id") REFERENCES "nut"."finance_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS (conventions §6.2): 정책 없이 켜서 기본 거부. 백엔드(postgres 역할)만 읽고 쓴다.
ALTER TABLE "nut"."income_placeholders" ENABLE ROW LEVEL SECURITY;

-- 아직 시작하지 않은 2027-1h의 잔금 줄은 지난 반기(2026-2h) 예상 잔액과 잇는다.
UPDATE "nut"."income_lines" SET "carry_auto" = true, "note" = NULL
WHERE "period_id" = '2027-1h' AND "name" LIKE '%잔금%';

-- 2027-1h '26-W 방학 프로젝트'의 손으로 적은 금액(600만 원 × 1.1 × 3개)을 더미 프로젝트 3개로 옮긴다.
INSERT INTO "nut"."income_placeholders" ("id", "period_id", "group_name", "name", "amount", "sort_order")
SELECT 'placeholder-2027-1h-vacation-' || n, '2027-1h', '26-W 방학 프로젝트', '방학 프로젝트 ' || n || ' (미정)', 6600000, n
FROM generate_series(1, 3) AS n
WHERE EXISTS (
  SELECT 1 FROM "nut"."income_lines"
  WHERE "period_id" = '2027-1h' AND "name" = '26-W 방학 프로젝트' AND "budget" = 19800000
);
UPDATE "nut"."income_lines" SET "budget" = 0, "note" = NULL
WHERE "period_id" = '2027-1h' AND "name" = '26-W 방학 프로젝트' AND "budget" = 19800000;

-- 프로젝트 팀 지원비·기술 지원비 예산을 예산안 설정(1인당 팀지원비 × 인원, 팀당 한 달 기술지원비 × 개월 수)으로 자동 계산한다.
--   accounting_summaries.budget_auto  true면 저장된 금액 대신 계산값을 쓴다. 금액을 손으로 고치면 false. 사이드 프로젝트는 0원
--   손으로 따로 적은 사이드 프로젝트 예산(0이 아닌 것)은 그대로 둔다.
ALTER TABLE "nut"."accounting_summaries" ADD COLUMN "budget_auto" BOOLEAN NOT NULL DEFAULT true;
UPDATE "nut"."accounting_summaries" SET "budget_auto" = false WHERE "scope" = 'team';
UPDATE "nut"."accounting_summaries" a SET "budget_auto" = false
FROM "nut"."project_contracts" c
WHERE c."past_project_id" = a."past_project_id" AND c."type" = 'side'
  AND (a."support_budget" > 0 OR a."technical_budget" > 0);

-- 설정 설명 정리: Slack 할인(19기 첫 3개월)은 그때만의 일이라 문구를 지운다(값은 2027-1h부터 이미 정가 6개월).
-- 방학 인턴 인원의 '참여 인원에서 빠진다'도 지운다.
UPDATE "nut"."budget_parameters" SET "description" = ''
WHERE "description" IN ('할인 기간 반영', '참여 인원에서 빠진다');
