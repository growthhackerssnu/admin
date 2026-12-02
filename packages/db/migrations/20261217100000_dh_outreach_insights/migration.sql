-- 분기 회고: 답장이 온 메시지의 특징과 배정 가중치.
CREATE TABLE "dh"."outreach_insights" (
    "id" TEXT NOT NULL,
    "season" TEXT NOT NULL,
    "sent" INTEGER NOT NULL,
    "replied" INTEGER NOT NULL,
    "features" JSONB NOT NULL,
    "weights" JSONB NOT NULL DEFAULT '{}',
    "example_outreach_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "outreach_insights_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "outreach_insights_created_at_idx" ON "dh"."outreach_insights"("created_at");
