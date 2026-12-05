-- 앱 전체 설정(마스터가 켠 생일 테마 등).
CREATE TABLE "core"."app_settings" (
    "key" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);
