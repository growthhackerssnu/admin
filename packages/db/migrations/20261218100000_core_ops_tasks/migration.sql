-- 팀 홈: 운영팀 할 일·일정·회의(노션 Tasks DB에서 옮겨 온 뒤 사이트가 원본).
CREATE TYPE "core"."OpsTaskKind" AS ENUM ('schedule', 'work', 'meeting');
CREATE TYPE "core"."OpsTaskStatus" AS ENUM ('todo', 'doing', 'done');

CREATE TABLE "core"."ops_tasks" (
    "id" TEXT NOT NULL,
    "notion_page_id" TEXT,
    "title" TEXT NOT NULL,
    "kind" "core"."OpsTaskKind" NOT NULL,
    "status" "core"."OpsTaskStatus" NOT NULL DEFAULT 'todo',
    "teams" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "cohort" INTEGER,
    "starts_at" TIMESTAMP(3),
    "ends_at" TIMESTAMP(3),
    "all_day" BOOLEAN NOT NULL DEFAULT true,
    "category" TEXT,
    "assignee_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "other_assignees" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ops_tasks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ops_tasks_notion_page_id_key" ON "core"."ops_tasks"("notion_page_id");
CREATE INDEX "ops_tasks_starts_at_idx" ON "core"."ops_tasks"("starts_at");
