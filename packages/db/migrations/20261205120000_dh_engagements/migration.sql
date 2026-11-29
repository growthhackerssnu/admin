-- 대외협력 컨택(engagement)·활동 기록을 추가한다. 테이블·enum·컬럼은 추가만 하고 기존 행은 바꾸지 않는다.
--   engagements            기업과의 한 건의 논의. 출처(대협봇·인바운드·소개·재수주·기타), 담당자, 상대 담당자, 단계, 다음 할 일
--   engagement_activities  컨택의 메모·미팅·통화·메일·단계 변경 기록
--   contacts.phone         상대 담당자를 직접 등록할 때 받는 전화번호
-- 마지막에 이미 발송한 대협봇 outreach마다 컨택 한 건을 만든다(backfill). stage는 NULL로 두어
-- outreach의 수주 결과로 단계를 계산하게 한다.

-- CreateEnum
CREATE TYPE "dh"."EngagementSource" AS ENUM ('outbound_bot', 'inbound', 'referral', 'repeat', 'other');

-- CreateEnum
CREATE TYPE "dh"."EngagementActivityType" AS ENUM ('note', 'meeting', 'call', 'email', 'stage_change');

-- AlterTable
ALTER TABLE "dh"."contacts" ADD COLUMN     "phone" TEXT;

-- CreateTable
CREATE TABLE "dh"."engagements" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "source" "dh"."EngagementSource" NOT NULL,
    "outreach_id" TEXT,
    "owner_id" TEXT NOT NULL,
    "counterpart_contact_id" TEXT,
    "stage" "dh"."PipelineStage",
    "stage_set_at" TIMESTAMP(3),
    "stage_set_by_id" TEXT,
    "target_quarter_id" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL,
    "next_action" TEXT,
    "next_action_due_date" DATE,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "engagements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dh"."engagement_activities" (
    "id" TEXT NOT NULL,
    "engagement_id" TEXT NOT NULL,
    "type" "dh"."EngagementActivityType" NOT NULL,
    "body" TEXT,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "location" TEXT,
    "our_attendee_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "their_attendee_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "from_stage" "dh"."PipelineStage",
    "to_stage" "dh"."PipelineStage",
    "author_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "engagement_activities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "engagements_outreach_id_key" ON "dh"."engagements"("outreach_id");

-- CreateIndex
CREATE INDEX "engagements_company_id_idx" ON "dh"."engagements"("company_id");

-- CreateIndex
CREATE INDEX "engagements_next_action_due_date_idx" ON "dh"."engagements"("next_action_due_date");

-- CreateIndex
CREATE INDEX "engagement_activities_engagement_id_occurred_at_idx" ON "dh"."engagement_activities"("engagement_id", "occurred_at");

-- CreateIndex
CREATE INDEX "engagement_activities_type_occurred_at_idx" ON "dh"."engagement_activities"("type", "occurred_at");

-- AddForeignKey
ALTER TABLE "dh"."engagements" ADD CONSTRAINT "engagements_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "dh"."companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dh"."engagements" ADD CONSTRAINT "engagements_outreach_id_fkey" FOREIGN KEY ("outreach_id") REFERENCES "dh"."outreaches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dh"."engagements" ADD CONSTRAINT "engagements_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "core"."members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dh"."engagements" ADD CONSTRAINT "engagements_counterpart_contact_id_fkey" FOREIGN KEY ("counterpart_contact_id") REFERENCES "dh"."contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dh"."engagements" ADD CONSTRAINT "engagements_stage_set_by_id_fkey" FOREIGN KEY ("stage_set_by_id") REFERENCES "core"."members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dh"."engagements" ADD CONSTRAINT "engagements_target_quarter_id_fkey" FOREIGN KEY ("target_quarter_id") REFERENCES "dh"."target_quarters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dh"."engagements" ADD CONSTRAINT "engagements_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "core"."members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dh"."engagement_activities" ADD CONSTRAINT "engagement_activities_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "dh"."engagements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dh"."engagement_activities" ADD CONSTRAINT "engagement_activities_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "core"."members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- RLS (conventions §6.2): 정책 없이 켜서 기본 거부. 백엔드(postgres 역할)만 읽고 쓴다.
ALTER TABLE "dh"."engagements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "dh"."engagement_activities" ENABLE ROW LEVEL SECURITY;

-- Backfill: 발송 기록이 있는 outreach마다 대협봇 컨택 한 건. 기업·수주 회차당 outreach가 한 건이라
-- 사실상 기업·분기당 한 건이다. id는 outreach id에서 만들어 다시 실행해도 같은 값이 나오고,
-- outreach_id unique라 이미 있으면 건너뛴다.
INSERT INTO "dh"."engagements" (
  "id", "company_id", "source", "outreach_id", "owner_id", "counterpart_contact_id", "stage",
  "target_quarter_id", "started_at", "created_by_id", "created_at", "updated_at"
)
SELECT 'ceng' || substr(md5(o."id"), 1, 21), o."company_id", 'outbound_bot', o."id", o."owner_id", o."recipient_contact_id", NULL,
       o."current_target_quarter_id", s."first_sent_at", o."owner_id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "dh"."outreaches" o
JOIN (
  SELECT "outreach_id", MIN("sent_at") AS "first_sent_at" FROM "dh"."sent_messages" GROUP BY "outreach_id"
) s ON s."outreach_id" = o."id"
ON CONFLICT ("outreach_id") DO NOTHING;
