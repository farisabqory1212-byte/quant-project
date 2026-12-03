"""One-shot DB initializer.

Creates SQLite (WAL) tables + DuckDB OHLCV table and seeds the default
watchlist. Safe to run repeatedly.

Run:  python scripts/init_db.py
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from app.db import duck, sqlite, watchlist_add, watchlist_symbols  # noqa: E402
from app.routers.watchlist import DEFAULT_WATCHLIST  # noqa: E402


def main() -> None:
    sq = sqlite()
    print("[ok] sqlite ready (WAL):", sq.execute("PRAGMA journal_mode").fetchone()[0])
    for table in ("watchlist", "positions", "settings"):
        n = sq.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
        print(f"[ok] table {table:<10} rows={n}")

    dk = duck()
    cols = dk.execute("SELECT count(*) FROM ohlcv").fetchone()[0]
    print("[ok] duckdb ready, ohlcv rows:", cols)

    for s in DEFAULT_WATCHLIST:
        watchlist_add(s)
    print("[ok] watchlist:", ", ".join(watchlist_symbols()))


if __name__ == "__main__":
    main()
