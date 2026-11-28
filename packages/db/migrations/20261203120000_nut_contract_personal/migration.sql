-- NUT 프로젝트 금액: 개인 계약(법인화 전) 표시. 기본값 false인 열을 더하므로 기존 행은 그대로 읽힌다.
-- 법인화(2026-10-11) 전 분기(26-3Q까지) 프로젝트에 이은 금액은 개인 계약으로 채운다(부가세·원천세 없음).
ALTER TABLE "nut"."project_contracts" ADD COLUMN "personal" BOOLEAN NOT NULL DEFAULT false;

UPDATE "nut"."project_contracts" AS c
SET "personal" = true
FROM "dh"."past_projects" AS p
WHERE c."past_project_id" = p."id"
  AND p."year" IS NOT NULL
  AND p."quarter" IS NOT NULL
  AND p."year" * 10 + p."quarter" <= 20263;
