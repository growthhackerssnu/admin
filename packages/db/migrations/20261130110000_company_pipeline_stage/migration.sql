-- 기업 관리 보드에서 사람이 옮긴 퍼널 단계를 기업에 저장한다. 추가만 하며 기존 데이터는 바꾸지 않는다.
-- 비어 있으면(기본) 화면이 연락·프로젝트 기록으로 단계를 계산한다.

-- CreateEnum
CREATE TYPE "dh"."PipelineStage" AS ENUM ('candidate', 'contacted', 'discussing', 'won', 'completed', 'closed');

-- AlterTable
ALTER TABLE "dh"."companies" ADD COLUMN     "pipeline_stage" "dh"."PipelineStage",
ADD COLUMN     "pipeline_stage_set_at" TIMESTAMP(3),
ADD COLUMN     "pipeline_stage_set_by_id" TEXT;

-- AddForeignKey
ALTER TABLE "dh"."companies" ADD CONSTRAINT "companies_pipeline_stage_set_by_id_fkey" FOREIGN KEY ("pipeline_stage_set_by_id") REFERENCES "core"."members"("id") ON DELETE SET NULL ON UPDATE CASCADE;
