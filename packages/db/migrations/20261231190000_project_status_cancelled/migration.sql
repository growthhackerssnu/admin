-- 프로젝트 무산. 확정됐다가 진행하지 않게 된 프로젝트(예: PWC 26.4Q-S). 홈페이지 숫자·수주 목표에서 빠진다.
ALTER TYPE "dh"."ProjectStatus" ADD VALUE IF NOT EXISTS 'cancelled';
