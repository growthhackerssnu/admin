-- 대외협력 수주 관리(오늘 할 일·시즌 파이프라인·컨택 상세). 컬럼·테이블은 추가만 하고 기존 행은 바꾸지 않는다.
--   engagements.researcher_id       노션 "사전조사 담당자"(미팅 준비에서 미배정을 표시)
--   engagements.lost_reason         무산 사유: 비용 · 데이터 미적재 · 사측 사정·일정 · 답 없음 · 기타
--   engagements.recontact_on        무산 뒤 재연락 시점
--   engagements.contract_signed_at  확정 뒤 모두싸인 계약·NDA 서명일
--   sales_settings                  대협 설정의 팔로업 간격·시즌 목표·시즌별 킥오프 날짜(한 행)

-- AlterTable
ALTER TABLE "dh"."engagements" ADD COLUMN     "contract_signed_at" DATE,
ADD COLUMN     "lost_reason" TEXT,
ADD COLUMN     "recontact_on" DATE,
ADD COLUMN     "researcher_id" TEXT;

-- CreateTable
CREATE TABLE "dh"."sales_settings" (
    "id" TEXT NOT NULL,
    "follow_up_days" INTEGER NOT NULL DEFAULT 4,
    "regular_target" INTEGER NOT NULL DEFAULT 5,
    "vacation_target" INTEGER NOT NULL DEFAULT 3,
    "kickoffs" JSONB NOT NULL DEFAULT '{}',
    "changed_by_id" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sales_settings_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "dh"."engagements" ADD CONSTRAINT "engagements_researcher_id_fkey" FOREIGN KEY ("researcher_id") REFERENCES "core"."members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dh"."sales_settings" ADD CONSTRAINT "sales_settings_changed_by_id_fkey" FOREIGN KEY ("changed_by_id") REFERENCES "core"."members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "dh"."engagements" ADD CONSTRAINT "engagements_lost_reason_check"
  CHECK ("lost_reason" IS NULL OR "lost_reason" IN ('cost', 'no_data', 'their_side', 'no_reply', 'other'));
ALTER TABLE "dh"."sales_settings" ADD CONSTRAINT "sales_settings_values_check"
  CHECK ("follow_up_days" BETWEEN 1 AND 30 AND "regular_target" BETWEEN 0 AND 50 AND "vacation_target" BETWEEN 0 AND 50);

-- RLS (conventions §6.2): 정책 없이 켜서 기본 거부. 백엔드(postgres 역할)만 읽고 쓴다.
ALTER TABLE "dh"."sales_settings" ENABLE ROW LEVEL SECURITY;
