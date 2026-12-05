-- 퀘스트 데이터(지원자 노트북을 화면에서 돌려 볼 때 쓰는 파일 목록).
ALTER TABLE hr.recruit_settings ADD COLUMN quest_data JSONB NOT NULL DEFAULT '[]';
