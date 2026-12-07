"""인포시즈 DB ghsnu 스키마(GH GEO 크롤링 결과)를 admin DB geo 스키마로 옮긴다. id를 그대로 쓰고 upsert라 다시 돌려도 된다.

    SRC_DATABASE_URL=<인포시즈 Supabase> DST_DATABASE_URL=<admin DIRECT_URL> python scripts/geo/import_ghsnu.py

필요: psycopg 3. 원본에서 지워진 행은 지우지 않는다.
"""
import os

import psycopg
from psycopg.types.json import Jsonb

# (테이블, 원본 select 열, 대상 열, 기본키)
TABLES = [
    ("entities", "id, name, aliases, role, grp, domains, notes", None, "id"),
    ("queries", "id, query_text, language, origin, block, market, stage, anchor, focus, constraint_type, term, "
                "parent_query_id, is_active, notes, created_at", None, "id"),
    ("responses", "id, query_id, engine, model, batch, run_no, settings, executed_at, response_text, raw, "
                  "infocz_mentioned, infocz_rank, framing, gh_label, notes, created_at",
     "id, query_id, engine, model, batch, run_no, settings, executed_at, response_text, raw, "
     "gh_mentioned, gh_rank, framing, gh_label, notes, created_at", "id"),
    ("response_fanouts", "response_id, query_id, position", None, "response_id, query_id"),
    ("citations", "id, response_id, url, domain, coalesce(is_self, false), title, position, snippet, fanout_query_id, entity_id",
     "id, response_id, url, domain, is_self, title, position, snippet, fanout_query_id, entity_id", "id"),
    ("response_mentions", "response_id, entity_id, rank, context", None, "response_id, entity_id"),
]


def wrap(v):
    return Jsonb(v) if isinstance(v, (dict, list)) and not (isinstance(v, list) and all(isinstance(x, str) for x in v)) else v


def main() -> None:
    with psycopg.connect(os.environ["SRC_DATABASE_URL"]) as src, psycopg.connect(os.environ["DST_DATABASE_URL"]) as dst:
        for table, src_cols, dst_cols, pk in TABLES:
            dst_cols = dst_cols or src_cols
            rows = src.execute(f"select {src_cols} from ghsnu.{table} order by {pk}").fetchall()
            cols = [c.strip() for c in dst_cols.split(",")]
            keys = [k.strip() for k in pk.split(",")]
            update = ", ".join(f"{c} = excluded.{c}" for c in cols if c not in keys) or None
            sql = (f"insert into geo.{table} ({dst_cols}) values ({', '.join(['%s'] * len(cols))}) "
                   f"on conflict ({pk}) do " + (f"update set {update}" if update else "nothing"))
            with dst.cursor() as cur:
                cur.executemany(sql, [[wrap(v) for v in r] for r in rows])
            if pk == "id":
                dst.execute(f"select setval(pg_get_serial_sequence('geo.{table}', 'id'), "
                            f"greatest((select max(id) from geo.{table}), 1))")
            n = dst.execute(f"select count(*) from geo.{table}").fetchone()[0]
            print(f"{table}: source {len(rows)}, geo {n}", flush=True)


if __name__ == "__main__":
    main()
