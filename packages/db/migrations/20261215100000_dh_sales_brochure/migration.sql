-- 제안 메일에 첨부하는 학회소개서(PDF) 한 개. 새로 올리면 이전 파일은 저장소에서 지운다.
ALTER TABLE "dh"."sales_settings" ADD COLUMN "brochure_url" TEXT;
ALTER TABLE "dh"."sales_settings" ADD COLUMN "brochure_name" TEXT;
