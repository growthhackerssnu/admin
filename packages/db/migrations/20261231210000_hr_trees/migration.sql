-- 19기 트리 꾸미기: 편지(편지봉투·선물상자)와 스티커(이모지·크리스마스 장식).
CREATE TABLE "hr"."tree_letters" (
    "id" TEXT NOT NULL,
    "owner_page_id" TEXT NOT NULL,
    "author_member_id" TEXT NOT NULL,
    "wrap" TEXT NOT NULL,
    "paper" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "pos_x" DOUBLE PRECISION NOT NULL,
    "pos_y" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    CONSTRAINT "tree_letters_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "tree_letters_owner_page_id_idx" ON "hr"."tree_letters"("owner_page_id");
ALTER TABLE "hr"."tree_letters" ADD CONSTRAINT "tree_letters_author_member_id_fkey" FOREIGN KEY ("author_member_id") REFERENCES "core"."members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr"."tree_letters" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "hr"."tree_decorations" (
    "id" TEXT NOT NULL,
    "owner_page_id" TEXT NOT NULL,
    "author_member_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "pos_x" DOUBLE PRECISION NOT NULL,
    "pos_y" DOUBLE PRECISION NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),
    CONSTRAINT "tree_decorations_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "tree_decorations_owner_page_id_idx" ON "hr"."tree_decorations"("owner_page_id");
ALTER TABLE "hr"."tree_decorations" ADD CONSTRAINT "tree_decorations_author_member_id_fkey" FOREIGN KEY ("author_member_id") REFERENCES "core"."members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr"."tree_decorations" ENABLE ROW LEVEL SECURITY;
