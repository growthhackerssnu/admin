-- NUT 팀별 지원비(프로젝트 팀) ↔ DH 프로젝트(dh.past_projects). 프로젝트 하나에 팀 지원비 하나.
-- nullable 열과 unique 인덱스만 더하므로 기존 행은 그대로다(운영팀·아직 안 이은 프로젝트 팀은 NULL).
ALTER TABLE "nut"."accounting_summaries" ADD COLUMN "past_project_id" TEXT;
CREATE UNIQUE INDEX "accounting_summaries_past_project_id_key" ON "nut"."accounting_summaries"("past_project_id");
