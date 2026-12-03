-- 드라이브 연결(면접 대본 문서, 구글폼 응답 시트들).
ALTER TABLE hr.recruit_settings ADD COLUMN drive_links JSONB NOT NULL DEFAULT '{}';
