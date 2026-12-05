-- 마스터 계정 표시(회원 목록에서 숨김, 관리자 계정 위의 권한).
ALTER TABLE "core"."members" ADD COLUMN "is_master" BOOLEAN NOT NULL DEFAULT false;
