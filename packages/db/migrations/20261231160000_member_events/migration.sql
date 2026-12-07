-- 회원 활동 기록(페이지 조회·저장 요청). 마스터만 회원 관리에서 본다. 180일 지난 행은 매일 지운다.
CREATE TABLE "core"."member_events" (
    "id" TEXT NOT NULL,
    "member_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "label" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "member_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "member_events_member_id_at_idx" ON "core"."member_events"("member_id", "at" DESC);
CREATE INDEX "member_events_at_idx" ON "core"."member_events"("at");
ALTER TABLE "core"."member_events" ADD CONSTRAINT "member_events_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "core"."members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "core"."member_events" ENABLE ROW LEVEL SECURITY;
