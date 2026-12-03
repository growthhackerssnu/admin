-- 서류 AI 가채점(채점자가 승인해야 점수가 된다)과 가채점 모델 설정.
ALTER TABLE hr.recruit_applicants ADD COLUMN ai_draft JSONB;
ALTER TABLE hr.recruit_settings ADD COLUMN ai_model TEXT NOT NULL DEFAULT '';
