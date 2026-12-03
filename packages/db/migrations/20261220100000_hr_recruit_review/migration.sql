-- 지원자 검토(/hr/recruit): 기수별 설정, 지원자, 지원 메일, 채점. 새 표만 더하므로 기존 데이터는 그대로다.
CREATE TABLE "hr"."recruit_settings" (
    "cohort" INTEGER NOT NULL,
    "document_weight" INTEGER NOT NULL DEFAULT 50,
    "interview_weight" INTEGER NOT NULL DEFAULT 50,
    "document_criteria" JSONB NOT NULL DEFAULT '[]',
    "interview_criteria" JSONB NOT NULL DEFAULT '[]',
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "recruit_settings_pkey" PRIMARY KEY ("cohort")
);

CREATE TABLE "hr"."recruit_applicants" (
    "id" TEXT NOT NULL,
    "cohort" INTEGER NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "recruit_applicants_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "recruit_applicants_cohort_email_key" ON "hr"."recruit_applicants"("cohort", "email");

CREATE TABLE "hr"."recruit_mails" (
    "message_id" TEXT NOT NULL,
    "applicant_id" TEXT NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "attachments" JSONB NOT NULL DEFAULT '[]',
    CONSTRAINT "recruit_mails_pkey" PRIMARY KEY ("message_id")
);
CREATE INDEX "recruit_mails_applicant_id_idx" ON "hr"."recruit_mails"("applicant_id");
ALTER TABLE "hr"."recruit_mails" ADD CONSTRAINT "recruit_mails_applicant_id_fkey" FOREIGN KEY ("applicant_id") REFERENCES "hr"."recruit_applicants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "hr"."recruit_scores" (
    "id" TEXT NOT NULL,
    "applicant_id" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "grader_id" TEXT NOT NULL,
    "scores" JSONB NOT NULL DEFAULT '{}',
    "comment" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "recruit_scores_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "recruit_scores_applicant_id_stage_grader_id_key" ON "hr"."recruit_scores"("applicant_id", "stage", "grader_id");
ALTER TABLE "hr"."recruit_scores" ADD CONSTRAINT "recruit_scores_applicant_id_fkey" FOREIGN KEY ("applicant_id") REFERENCES "hr"."recruit_applicants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."recruit_scores" ADD CONSTRAINT "recruit_scores_grader_id_fkey" FOREIGN KEY ("grader_id") REFERENCES "core"."members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 새 표는 만들 때 RLS를 켠다(docs/db/conventions.md §6.2). 정책은 없다 — 백엔드(postgres)만 접근한다.
ALTER TABLE "hr"."recruit_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "hr"."recruit_applicants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "hr"."recruit_mails" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "hr"."recruit_scores" ENABLE ROW LEVEL SECURITY;
