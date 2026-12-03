-- 면접 배정: 면접 날짜·시간대, 면접관 역할·불가 시간, 지원자 가능 시간·아는 면접관.
ALTER TABLE hr.recruit_settings ADD COLUMN interview_plan JSONB NOT NULL DEFAULT '{}';
ALTER TABLE hr.recruit_settings ADD COLUMN interviewer_pool JSONB NOT NULL DEFAULT '{}';
ALTER TABLE hr.recruit_applicants ADD COLUMN availability JSONB;
ALTER TABLE hr.recruit_applicants ADD COLUMN excluded_interviewers JSONB NOT NULL DEFAULT '[]';
