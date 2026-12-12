-- geo: AI 검색(GEO) 노출 측정. 소유자 pr. 원본은 인포시즈 DB ghsnu 스키마 (scripts/geo/import_ghsnu.py).
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "geo";

-- CreateTable
CREATE TABLE "geo"."entities" (
    "id" BIGSERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "role" TEXT NOT NULL,
    "grp" TEXT,
    "domains" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT,

    CONSTRAINT "entities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "geo"."queries" (
    "id" BIGSERIAL NOT NULL,
    "query_text" TEXT NOT NULL,
    "language" TEXT NOT NULL DEFAULT 'ko',
    "origin" TEXT NOT NULL DEFAULT 'seed',
    "block" TEXT,
    "market" TEXT,
    "stage" TEXT,
    "anchor" TEXT,
    "focus" TEXT,
    "constraint_type" TEXT,
    "term" TEXT,
    "parent_query_id" BIGINT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "queries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "geo"."responses" (
    "id" BIGSERIAL NOT NULL,
    "query_id" BIGINT NOT NULL,
    "engine" TEXT NOT NULL,
    "model" TEXT,
    "batch" TEXT,
    "run_no" INTEGER NOT NULL DEFAULT 1,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "executed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "response_text" TEXT,
    "raw" JSONB,
    "gh_mentioned" BOOLEAN,
    "gh_rank" INTEGER,
    "framing" TEXT,
    "gh_label" JSONB,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "responses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "geo"."response_fanouts" (
    "response_id" BIGINT NOT NULL,
    "query_id" BIGINT NOT NULL,
    "position" INTEGER,

    CONSTRAINT "response_fanouts_pkey" PRIMARY KEY ("response_id","query_id")
);

-- CreateTable
CREATE TABLE "geo"."citations" (
    "id" BIGSERIAL NOT NULL,
    "response_id" BIGINT NOT NULL,
    "url" TEXT NOT NULL,
    "domain" TEXT,
    "is_self" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT,
    "position" INTEGER,
    "snippet" TEXT,
    "fanout_query_id" BIGINT,
    "entity_id" BIGINT,

    CONSTRAINT "citations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "geo"."response_mentions" (
    "response_id" BIGINT NOT NULL,
    "entity_id" BIGINT NOT NULL,
    "rank" INTEGER,
    "context" TEXT,

    CONSTRAINT "response_mentions_pkey" PRIMARY KEY ("response_id","entity_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "entities_name_key" ON "geo"."entities"("name");

-- CreateIndex
CREATE UNIQUE INDEX "queries_query_text_parent_query_id_key" ON "geo"."queries"("query_text", "parent_query_id");

-- CreateIndex
CREATE INDEX "responses_engine_batch_idx" ON "geo"."responses"("engine", "batch");

-- CreateIndex
CREATE UNIQUE INDEX "responses_batch_query_id_engine_model_run_no_key" ON "geo"."responses"("batch", "query_id", "engine", "model", "run_no");

-- CreateIndex
CREATE INDEX "citations_domain_idx" ON "geo"."citations"("domain");

-- CreateIndex
CREATE UNIQUE INDEX "citations_response_id_url_key" ON "geo"."citations"("response_id", "url");

-- AddForeignKey
ALTER TABLE "geo"."queries" ADD CONSTRAINT "queries_parent_query_id_fkey" FOREIGN KEY ("parent_query_id") REFERENCES "geo"."queries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "geo"."responses" ADD CONSTRAINT "responses_query_id_fkey" FOREIGN KEY ("query_id") REFERENCES "geo"."queries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "geo"."response_fanouts" ADD CONSTRAINT "response_fanouts_response_id_fkey" FOREIGN KEY ("response_id") REFERENCES "geo"."responses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "geo"."response_fanouts" ADD CONSTRAINT "response_fanouts_query_id_fkey" FOREIGN KEY ("query_id") REFERENCES "geo"."queries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "geo"."citations" ADD CONSTRAINT "citations_response_id_fkey" FOREIGN KEY ("response_id") REFERENCES "geo"."responses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "geo"."citations" ADD CONSTRAINT "citations_fanout_query_id_fkey" FOREIGN KEY ("fanout_query_id") REFERENCES "geo"."queries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "geo"."citations" ADD CONSTRAINT "citations_entity_id_fkey" FOREIGN KEY ("entity_id") REFERENCES "geo"."entities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "geo"."response_mentions" ADD CONSTRAINT "response_mentions_response_id_fkey" FOREIGN KEY ("response_id") REFERENCES "geo"."responses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "geo"."response_mentions" ADD CONSTRAINT "response_mentions_entity_id_fkey" FOREIGN KEY ("entity_id") REFERENCES "geo"."entities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- 백엔드·import 스크립트(postgres)만 접근. 정책 없음 = 그 밖은 전부 거부.
ALTER TABLE "geo"."entities" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "geo"."queries" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "geo"."responses" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "geo"."response_fanouts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "geo"."citations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "geo"."response_mentions" ENABLE ROW LEVEL SECURITY;
