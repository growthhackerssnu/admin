-- NUT 프로젝트 계약(발생 기준). 공급가액·유형(정규/방학/사이드)·청구 일정으로 부가세·원천세·예상 잔액을 계산한다.
-- 새 표와 nullable 열만 더하므로 기존 행은 그대로다.
CREATE TABLE "nut"."project_contracts" (
  "id" TEXT NOT NULL,
  "period_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'planned',
  "supply_amount" BIGINT NOT NULL,
  "contract_date" DATE,
  "schedule" JSONB NOT NULL DEFAULT '[]',
  "payout_month" TEXT,
  "member_count" INTEGER,
  "income_line_id" TEXT,
  "note" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_contracts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "project_contracts_period_id_idx" ON "nut"."project_contracts"("period_id");
ALTER TABLE "nut"."project_contracts" ENABLE ROW LEVEL SECURITY;

-- 거래 내역 ↔ 계약: 선입금·잔금(수입), 용역비·원천세·부가세(지출).
ALTER TABLE "nut"."ledger_entries" ADD COLUMN "contract_id" TEXT;
CREATE INDEX "ledger_entries_contract_id_idx" ON "nut"."ledger_entries"("contract_id");
