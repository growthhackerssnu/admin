-- 대협 '메일 보내기' 예약(업무 하나에 하나, 보내면 지운다).
CREATE TABLE "dh"."scheduled_sends" (
    "outreach_id" TEXT NOT NULL,
    "draft_revision" INTEGER NOT NULL,
    "expected_version" INTEGER NOT NULL,
    "scheduled_at" TIMESTAMP(3) NOT NULL,
    "member_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "scheduled_sends_pkey" PRIMARY KEY ("outreach_id")
);

CREATE INDEX "scheduled_sends_status_scheduled_at_idx" ON "dh"."scheduled_sends"("status", "scheduled_at");
