-- 기업 영문명. 프로젝트를 만들 때 반드시 적고, Slack 프로젝트 그룹 이름(@infocz)과 공개 소개의 영문 기업명 기본값에 쓴다.
-- nullable 열만 더해서 기존 행과 옛 코드에 영향이 없다.
SET lock_timeout = '5s';
ALTER TABLE "dh"."companies" ADD COLUMN "name_en" TEXT;
RESET lock_timeout;
