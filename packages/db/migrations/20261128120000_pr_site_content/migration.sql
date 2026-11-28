-- PR팀 홈페이지(ghsnu.com 복제본) 내용을 담는 pr 스키마와 테이블. 기존 데이터는 바꾸지 않는다.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "pr";

-- CreateTable
CREATE TABLE "pr"."site_content" (
    "key" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_content_pkey" PRIMARY KEY ("key")
);
