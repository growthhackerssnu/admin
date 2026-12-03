-- 팀 홈 자료 링크(노션 Guides DB에서 옮겨 온 뒤 사이트에서 관리).
CREATE TABLE "core"."ops_links" (
    "id" TEXT NOT NULL,
    "notion_page_id" TEXT,
    "team" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "kind" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ops_links_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ops_links_notion_page_id_key" ON "core"."ops_links"("notion_page_id");
CREATE INDEX "ops_links_team_idx" ON "core"."ops_links"("team");
