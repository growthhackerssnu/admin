-- 기업이 메일에 쓰는 다른 도메인(홈페이지 도메인과 다를 때). 수주 메일함이 받은·보낸 메일을 기업에 잇는 데 쓴다.
ALTER TABLE "dh"."companies" ADD COLUMN "email_domains" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
CREATE INDEX "companies_email_domains_idx" ON "dh"."companies" USING GIN ("email_domains");
