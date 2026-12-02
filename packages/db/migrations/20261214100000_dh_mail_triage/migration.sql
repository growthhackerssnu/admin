-- admin@ghsnu.com 받은편지함에서 대외협력 수주 메일을 골라 슬랙에 올린 기록(src/dh/lib/mailTriage).
-- 한 메일을 한 번만 판단·전달하려고 Gmail 메시지 id로 남긴다.
CREATE TABLE "dh"."mail_triage" (
    "message_id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL,
    "sender" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "relevant" BOOLEAN NOT NULL,
    "reason" TEXT NOT NULL,
    "slack_ts" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mail_triage_pkey" PRIMARY KEY ("message_id")
);

CREATE INDEX "mail_triage_received_at_idx" ON "dh"."mail_triage"("received_at");
