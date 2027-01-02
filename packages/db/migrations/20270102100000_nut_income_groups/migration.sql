-- 수입 계획의 대분류. 전에는 줄 이름("잔금"·"벌금"·"이자")으로 화면에서만 나눴는데, 지출 예산처럼 직접 더하고·잠그고·순서를 바꾼다.
--   income_groups           반기별 대분류. kind: project(프로젝트 수입 — 계약에서 자동으로 생긴 줄이 들어간다), carry(잔금), 나머지는 NULL.
--   income_lines.group_id   그 줄의 대분류.
-- 새 표와 nullable 열만 더해서 옛 코드에 영향이 없다.
SET lock_timeout = '5s';
CREATE TABLE "nut"."income_groups" (
  "id" TEXT NOT NULL,
  "period_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "sort_order" INTEGER NOT NULL,
  "closed" BOOLEAN NOT NULL DEFAULT false,
  "kind" TEXT,
  CONSTRAINT "income_groups_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "income_groups_period_id_sort_order_idx" ON "nut"."income_groups" ("period_id", "sort_order");
ALTER TABLE "nut"."income_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "nut"."income_lines" ADD COLUMN "group_id" TEXT;

-- 지금 화면의 대분류 다섯 개를 반기마다 그대로 만든다.
INSERT INTO "nut"."income_groups" ("id", "period_id", "name", "sort_order", "kind")
SELECT 'income-group-' || p."id" || '-' || g.key, p."id", g.name, g.sort_order, g.kind
FROM "nut"."finance_periods" p
CROSS JOIN (VALUES
  ('carry', '잔금', 1, 'carry'),
  ('project', '프로젝트 수입', 2, 'project'),
  ('fine', '벌금', 3, NULL),
  ('interest', '이자', 4, NULL),
  ('other', '기타', 5, NULL)
) AS g(key, name, sort_order, kind);

-- 줄 나누기: 화면이 이름으로 나누던 규칙 그대로.
UPDATE "nut"."income_lines" l SET "group_id" = 'income-group-' || l."period_id" || '-' || CASE
  WHEN l."name" LIKE '%잔금%' THEN 'carry'
  WHEN l."name" ~ '프로젝트' OR l."name" LIKE '%인턴 학회비%' THEN 'project'
  WHEN l."name" LIKE '%벌금%' THEN 'fine'
  WHEN l."name" LIKE '%이자%' THEN 'interest'
  ELSE 'other' END;
RESET lock_timeout;
