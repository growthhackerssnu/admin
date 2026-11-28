-- 앱에서 작성하는 새 기수 퀘스트(/hr/quests). 새 표 하나만 더하므로 기존 데이터는 그대로다.
CREATE TABLE "hr"."quest_drafts" (
    "id" TEXT NOT NULL,
    "cohort" INTEGER NOT NULL,
    "stage" TEXT NOT NULL,
    "track" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "based_on_file_id" TEXT,
    "drive_file_id" TEXT,
    "created_by_id" TEXT NOT NULL,
    "updated_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quest_drafts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "quest_drafts_cohort_idx" ON "hr"."quest_drafts"("cohort");

ALTER TABLE "hr"."quest_drafts" ADD CONSTRAINT "quest_drafts_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "core"."members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr"."quest_drafts" ADD CONSTRAINT "quest_drafts_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "core"."members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 새 표는 만들 때 RLS를 켠다(docs/db/conventions.md §6.2). 정책은 없다 — 백엔드(postgres)만 접근한다.
ALTER TABLE "hr"."quest_drafts" ENABLE ROW LEVEL SECURITY;
