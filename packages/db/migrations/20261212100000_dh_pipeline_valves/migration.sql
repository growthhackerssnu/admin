-- 대협봇 파이프라인 수도꼭지: 수집(paused, 기존) · 자동 제외 · 조사를 단계별로 진행/보류하고, 조사는 하루에 꺼낼 건수를 정한다.
--   exclusion_paused      true면 수집 뒤 도메인 자동 제외를 돌리지 않는다
--   research_paused       true면 매일 조사 큐에서 꺼내지 않는다(이미 진행 중인 조사는 끝까지 간다)
--   research_daily_limit  하루에 꺼내는 조사 건수. NULL이면 서버 기본값(HUMAN_REVIEW_RESEARCH_DAILY_LIMIT, 없으면 200)
ALTER TABLE "dh"."collection_intake_controls"
  ADD COLUMN "exclusion_paused" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "research_paused" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "research_daily_limit" INTEGER,
  ADD CONSTRAINT "collection_intake_controls_research_daily_limit_check"
    CHECK ("research_daily_limit" IS NULL OR "research_daily_limit" >= 0);
