-- RLS가 빠진 테이블에 모두 켠다(정책 없음 = Data API로는 전부 거부).
-- 백엔드는 테이블 소유자로 붙어 RLS를 거치지 않으므로 동작은 그대로다(docs/db/conventions.md §6.2).
-- 목록을 적지 않고 빠진 것을 찾아 켜서, 다른 브랜치가 먼저 만든 표(geo 등)도 같이 덮는다.
DO $$
DECLARE t record;
BEGIN
  FOR t IN
    SELECT schemaname, tablename FROM pg_tables
    WHERE schemaname IN ('core', 'dh', 'hr', 'nut', 'pr', 'ghbot', 'geo') AND NOT rowsecurity
  LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', t.schemaname, t.tablename);
  END LOOP;
END $$;
