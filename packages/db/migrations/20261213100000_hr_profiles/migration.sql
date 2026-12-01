-- 그핵드인 프로필 원본 표. Notion People DB에서 옮겨 온다(scripts/hr/importProfiles.ts).
CREATE TABLE "hr"."profiles" (
    "notion_page_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "cohort" INTEGER NOT NULL,
    "department" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "student_id" INTEGER,
    "job_field" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "team" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "position" TEXT,
    "current_career" TEXT,
    "linkedin" TEXT,
    "profile_image_url" TEXT,
    "email" TEXT,
    "careers_text" TEXT NOT NULL DEFAULT '',
    "activities_text" TEXT NOT NULL DEFAULT '',
    "projects_text" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "profiles_pkey" PRIMARY KEY ("notion_page_id")
);

CREATE INDEX "profiles_cohort_idx" ON "hr"."profiles"("cohort");
