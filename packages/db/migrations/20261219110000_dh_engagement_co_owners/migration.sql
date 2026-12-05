-- 컨택 담당자를 여러 명 둔다(노션 참석자). owner_id는 대표 담당자.
ALTER TABLE "dh"."engagements" ADD COLUMN "co_owner_ids" TEXT[] DEFAULT ARRAY[]::TEXT[];
