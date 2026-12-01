-- 대외협력 컨택(engagement)을 노션 "프로젝트 수주 현황" DB와 양방향으로 맞춘다. 컬럼만 추가하고 기존 행은 바꾸지 않는다.
--   notion_page_id        연결된 노션 행 id(한 행에 컨택 하나)
--   priority              노션 우선순위의 앞 글자: '1' 이변 없으면 진행 · '2' 긍정-보류 · '3' 중립-보류 · '-' 회신 없음 · '4' 부정-보류 · '5' 사실상 거절
--   project_kinds         노션 프로젝트 종류(통계/DA/DS/LLM)
--   notes                 노션 주제 및 특이사항
--   latest_status         노션 최근 상태. 앱에서 메모를 남기면 그 메모로 바뀐다
--   notion_synced_values  마지막으로 양쪽을 맞춘 값. 필드별로 어느 쪽이 바뀌었는지 가르는 기준
--   notion_synced_at      마지막 동기화 시각
--   notion_sync_error     마지막 노션 쓰기 실패 사유(성공하면 비운다). 화면의 "노션 동기화 실패" 표시

-- AlterTable
ALTER TABLE "dh"."engagements" ADD COLUMN     "latest_status" TEXT,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "notion_page_id" TEXT,
ADD COLUMN     "notion_sync_error" TEXT,
ADD COLUMN     "notion_synced_at" TIMESTAMP(3),
ADD COLUMN     "notion_synced_values" JSONB,
ADD COLUMN     "priority" TEXT,
ADD COLUMN     "project_kinds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateIndex
CREATE UNIQUE INDEX "engagements_notion_page_id_key" ON "dh"."engagements"("notion_page_id");

ALTER TABLE "dh"."engagements" ADD CONSTRAINT "engagements_priority_check"
  CHECK ("priority" IS NULL OR "priority" IN ('1', '2', '3', '-', '4', '5'));
