-- 청구서가 해외 서비스(국외 사업자) 결제인지. null이면 내용으로 추정한다.
ALTER TABLE "nut"."claims" ADD COLUMN "overseas" BOOLEAN;
