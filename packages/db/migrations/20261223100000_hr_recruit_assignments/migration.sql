-- 서류 항목별 채점자 배정 { 항목 id: 회원 id[] }. 기존 설정은 빈 배정(누구나 채점).
ALTER TABLE hr.recruit_settings ADD COLUMN document_assignments JSONB NOT NULL DEFAULT '{}';
