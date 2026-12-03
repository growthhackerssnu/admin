-- 면접관 최종 의견(찬성·보류·반대)과 지원자 최종 결정(서류 불합격·면접 불합격·최종 합격).
ALTER TABLE hr.recruit_scores ADD COLUMN verdict TEXT;
ALTER TABLE hr.recruit_scores ADD CONSTRAINT recruit_scores_verdict_check CHECK (verdict IN ('찬성', '보류', '반대'));
ALTER TABLE hr.recruit_applicants ADD COLUMN decision TEXT;
ALTER TABLE hr.recruit_applicants ADD CONSTRAINT recruit_applicants_decision_check CHECK (decision IN ('서류 불합격', '면접 불합격', '최종 합격'));

-- 기록 전체 삭제 시각: 이보다 먼저 받은 메일은 다시 가져오지 않는다.
ALTER TABLE hr.recruit_settings ADD COLUMN purged_at TIMESTAMP(3);
