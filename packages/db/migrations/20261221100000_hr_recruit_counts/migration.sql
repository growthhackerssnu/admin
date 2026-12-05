-- 지원자 검토 설정에 인원(면접 인원·점수 합격 인원·총 선발 인원)을 더한다. 비어 있는 열만 더하므로 기존 데이터는 그대로다.
ALTER TABLE "hr"."recruit_settings" ADD COLUMN "interview_count" INTEGER;
ALTER TABLE "hr"."recruit_settings" ADD COLUMN "score_pass_count" INTEGER;
ALTER TABLE "hr"."recruit_settings" ADD COLUMN "total_select" INTEGER;
