-- 온라인 지원서(ghsnu.com/site/APPLY): 지원서, 붙인 파일, 이메일 인증 코드, 로그인 세션. 새 표만 더하므로 기존 데이터는 그대로다.
CREATE TABLE "hr"."recruit_forms" (
  "id" TEXT NOT NULL,
  "cohort" INTEGER NOT NULL,
  "email" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 0,
  "draft" JSONB NOT NULL DEFAULT '{}',
  "submitted" JSONB,
  "submitted_version" INTEGER,
  "submitted_at" TIMESTAMP(3),
  "receipt_no" TEXT,
  "receipt_mail_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "recruit_forms_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "recruit_forms_cohort_email_key" ON "hr"."recruit_forms"("cohort", "email");
CREATE UNIQUE INDEX "recruit_forms_receipt_no_key" ON "hr"."recruit_forms"("receipt_no");

CREATE TABLE "hr"."recruit_form_files" (
  "id" TEXT NOT NULL,
  "form_id" TEXT NOT NULL,
  "slot" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "path" TEXT NOT NULL,
  "content_type" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "recruit_form_files_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "recruit_form_files_form_id_slot_key" ON "hr"."recruit_form_files"("form_id", "slot");
ALTER TABLE "hr"."recruit_form_files" ADD CONSTRAINT "recruit_form_files_form_id_fkey"
  FOREIGN KEY ("form_id") REFERENCES "hr"."recruit_forms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "hr"."recruit_form_codes" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "code_hash" TEXT NOT NULL,
  "ip_hash" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "used_at" TIMESTAMP(3),
  "expires_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "recruit_form_codes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "recruit_form_codes_email_created_at_idx" ON "hr"."recruit_form_codes"("email", "created_at");
CREATE INDEX "recruit_form_codes_ip_hash_created_at_idx" ON "hr"."recruit_form_codes"("ip_hash", "created_at");

CREATE TABLE "hr"."recruit_form_sessions" (
  "token_hash" TEXT NOT NULL,
  "form_id" TEXT NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "recruit_form_sessions_pkey" PRIMARY KEY ("token_hash")
);
CREATE INDEX "recruit_form_sessions_form_id_idx" ON "hr"."recruit_form_sessions"("form_id");
ALTER TABLE "hr"."recruit_form_sessions" ADD CONSTRAINT "recruit_form_sessions_form_id_fkey"
  FOREIGN KEY ("form_id") REFERENCES "hr"."recruit_forms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 새 표는 만들 때 RLS를 켠다(docs/db/conventions.md §6.2). 정책은 없다 — 백엔드(postgres)만 접근한다.
ALTER TABLE "hr"."recruit_forms" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "hr"."recruit_form_files" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "hr"."recruit_form_codes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "hr"."recruit_form_sessions" ENABLE ROW LEVEL SECURITY;
