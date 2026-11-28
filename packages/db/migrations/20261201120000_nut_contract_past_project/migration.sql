-- NUT 프로젝트 계약 ↔ DH 프로젝트(dh.past_projects). 이름을 바꿔도 연결이 남게 id로 잇는다.
-- nullable 열과 unique 인덱스만 더하므로 기존 행은 그대로다(NULL은 여러 개여도 unique에 걸리지 않는다).
ALTER TABLE "nut"."project_contracts" ADD COLUMN "past_project_id" TEXT;
CREATE UNIQUE INDEX "project_contracts_past_project_id_key" ON "nut"."project_contracts"("past_project_id");
