-- 회원별 화면 설정(라이트·다크, 장식 테마). 어느 기기에서 열어도 같게 계정에 둔다.
CREATE TABLE "core"."member_preferences" (
    "member_id" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "member_preferences_pkey" PRIMARY KEY ("member_id")
);
ALTER TABLE "core"."member_preferences" ADD CONSTRAINT "member_preferences_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "core"."members"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "core"."member_preferences" ENABLE ROW LEVEL SECURITY;
