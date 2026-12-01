-- LLM(Gemini) 월 사용 한도(한 행). 관리자 [비용] 탭에서 정하고, 50%를 넘으면 총무·대외협력 팀장에게 Slack DM을 보낸다.
--   monthly_limit_usd  월 한도(USD). NULL이면 제한 없음
--   alerted_month      50% 알림을 보낸 달(UTC, "2026-12"). 한 달에 한 번만 보내려고 둔다

-- CreateTable
CREATE TABLE "dh"."ai_usage_settings" (
    "id" TEXT NOT NULL,
    "monthly_limit_usd" DOUBLE PRECISION,
    "alerted_month" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ai_usage_settings_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "dh"."ai_usage_settings" ADD CONSTRAINT "ai_usage_settings_limit_check"
  CHECK ("monthly_limit_usd" IS NULL OR "monthly_limit_usd" >= 0);

-- RLS (conventions §6.2): 정책 없이 켜서 기본 거부. 백엔드(postgres 역할)만 읽고 쓴다.
ALTER TABLE "dh"."ai_usage_settings" ENABLE ROW LEVEL SECURITY;
