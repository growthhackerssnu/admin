-- 면접 대본(마크다운)과 면접 자료(버킷 파일 목록).
ALTER TABLE hr.recruit_settings ADD COLUMN interview_script TEXT NOT NULL DEFAULT '';
ALTER TABLE hr.recruit_settings ADD COLUMN interview_materials JSONB NOT NULL DEFAULT '[]';
