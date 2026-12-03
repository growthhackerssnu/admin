-- 지원자 전형(DA | DS). 모르면 NULL.
ALTER TABLE hr.recruit_applicants ADD COLUMN track TEXT;
ALTER TABLE hr.recruit_applicants ADD CONSTRAINT recruit_applicants_track_check CHECK (track IN ('DA', 'DS'));

-- 이미 받은 지원자: 메일 제목·첨부 이름에서 전형을 채운다(가장 최근 메일 우선).
UPDATE hr.recruit_applicants a
SET track = t.track
FROM (
  SELECT DISTINCT ON (applicant_id) applicant_id,
         substring(subject || ' ' || attachments::text FROM '(?:^|[^A-Za-z])(DA|DS)(?:[^A-Za-z]|$)') AS track
  FROM hr.recruit_mails
  WHERE subject || ' ' || attachments::text ~ '(?:^|[^A-Za-z])(DA|DS)(?:[^A-Za-z]|$)'
  ORDER BY applicant_id, received_at DESC
) t
WHERE a.id = t.applicant_id;

-- 서울대 메일 표시 이름 "­홍길동 / 학생 / 학과" → "홍길동"
UPDATE hr.recruit_applicants
SET name = btrim(split_part(replace(name, U&'\00AD', ''), ' / ', 1))
WHERE name LIKE '% / %' OR name LIKE U&'%\00AD%';
