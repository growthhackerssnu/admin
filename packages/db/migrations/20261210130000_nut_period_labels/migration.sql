-- 과거 시트에서 가져온 반기 이름("2026 1H")을 새 반기와 같은 형식("2026-1 · 18기 운영팀 임기")으로 맞춘다.
-- 반기 선택 목록에서 형식이 섞여 보이던 문제. 이름만 바꾸고 id·기수·기간은 그대로다.
UPDATE "nut"."finance_periods"
SET "label" = substring("label" from '^(\d{4}) [12]H$') || '-' || substring("label" from '^\d{4} ([12])H$') || ' · ' || "operating_cohort" || '기 운영팀 임기'
WHERE "label" ~ '^\d{4} [12]H$';
