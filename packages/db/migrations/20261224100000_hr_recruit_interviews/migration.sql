-- 면접 일정과 면접관(Lead·DA·DS·Staff). 지원자마다 한 줄.
CREATE TABLE "hr"."recruit_interviews" (
  "applicant_id" TEXT NOT NULL,
  "starts_at" TIMESTAMP(3),
  "lead_id" TEXT,
  "da_id" TEXT,
  "ds_id" TEXT,
  "staff_id" TEXT,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "recruit_interviews_pkey" PRIMARY KEY ("applicant_id")
);
CREATE INDEX "recruit_interviews_starts_at_idx" ON "hr"."recruit_interviews"("starts_at");
ALTER TABLE "hr"."recruit_interviews" ADD CONSTRAINT "recruit_interviews_applicant_id_fkey"
  FOREIGN KEY ("applicant_id") REFERENCES "hr"."recruit_applicants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
