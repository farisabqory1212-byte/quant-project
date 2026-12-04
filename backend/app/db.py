"""Storage layer.

- SQLite (WAL): application state - watchlist, positions, settings - AND
  the OHLCV candle cache (table `ohlcv`). Previously OHLCV lived in DuckDB,
  but duckdb's wheel (~100 MB installed) pushed the Vercel Python function
  bundle past the 225 MB cap ([LAMBDA_SIZE_EXCEEDED], 268.10 MB > 225 MB),
  and on the ephemeral serverless filesystem the cache file never survived
  between invocations anyway. SQLite is stdlib, needs no extra dependency,
  and the read/write API below is unchanged.
Files live under DATA_DIR. Connections are thread-local because
yfinance calls are dispatched to worker threads via asyncio.to_thread.
"""
import os
import sqlite3
import threading
import time
from typing import Iterable, Sequence

import pandas as pd

from .config import settings

_write_lock = threading.Lock()
_local = threading.local()

SQLITE_SCHEMA = """
CREATE TABLE IF NOT EXISTS watchlist (
    symbol   TEXT PRIMARY KEY,
    sort     INTEGER DEFAULT 0,
    added_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS positions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol      TEXT NOT NULL,
    qty         REAL NOT NULL,
    entry_price REAL NOT NULL,
    added_at    TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT
);
CREATE TABLE IF NOT EXISTS ohlcv (
    symbol   TEXT    NOT NULL,
    interval TEXT    NOT NULL,
    ts       INTEGER NOT NULL,
    open     REAL,
    high     REAL,
    low      REAL,
    close    REAL,
    volume   REAL,
    PRIMARY KEY (symbol, interval, ts)
);
CREATE INDEX IF NOT EXISTS idx_positions_symbol ON positions(symbol);
"""


def sqlite() -> sqlite3.Connection:
    if getattr(_local, "sq", None) is None:
        conn = sqlite3.connect(
            os.path.join(settings.data_dir, "state.db"),
            check_same_thread=False,
        )
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        conn.execute("PRAGMA busy_timeout=5000;")
        conn.executescript(SQLITE_SCHEMA)
        _migrate(conn)
        conn.commit()
        _local.sq = conn
    return _local.sq


def _migrate(conn: sqlite3.Connection) -> None:
    """Additive migrations - safe to run on every cold start."""
    cols = {r[1] for r in conn.execute("PRAGMA table_info(watchlist)")}
    for col, ddl in (
        ("pinned", "INTEGER DEFAULT 0"),
        ("flagged", "INTEGER DEFAULT 0"),
        ("grp", "TEXT DEFAULT ''"),
        ("note", "TEXT DEFAULT ''"),
    ):
        if col not in cols:
            conn.execute(f"ALTER TABLE watchlist ADD COLUMN {col} {ddl}")


# ---------------------------------------------------------------- SQLite ---

def watchlist_symbols() -> list[str]:
    rows = sqlite().execute("SELECT symbol FROM watchlist ORDER BY sort, added_at").fetchall()
    return [r[0] for r in rows]


def watchlist_rows() -> list[dict]:
    """Full watchlist with meta (pin/flag/group), pinned & flagged first."""
    rows = sqlite().execute(
        "SELECT symbol, sort, pinned, flagged, grp, note, added_at FROM watchlist "
        "ORDER BY pinned DESC, flagged DESC, sort, added_at"
    ).fetchall()
    return [
        {
            "symbol": r[0],
            "sort": r[1],
            "pinned": bool(r[2]),
            "flagged": bool(r[3]),
            "grp": r[4] or "",
            "note": r[5] or "",
            "added_at": r[6],
        }
        for r in rows
    ]


def watchlist_add(symbol: str) -> None:
    with _write_lock:
        sqlite().execute("INSERT OR IGNORE INTO watchlist(symbol) VALUES (?)", (symbol.upper(),))
        sqlite().commit()


def watchlist_remove(symbol: str) -> None:
    with _write_lock:
        sqlite().execute("DELETE FROM watchlist WHERE symbol = ?", (symbol.upper(),))
        sqlite().commit()


def watchlist_update(symbol: str, fields: dict) -> bool:
    """Patch meta columns (pinned/flagged/grp/note/sort) for one symbol."""
    allowed = {"pinned", "flagged", "grp", "note", "sort"}
    sets = {k: v for k, v in fields.items() if k in allowed}
    if not sets:
        return False
    clause = ", ".join(f"{k} = ?" for k in sets)
    with _write_lock:
        cur = sqlite().execute(
            f"UPDATE watchlist SET {clause} WHERE symbol = ?",
            (*sets.values(), symbol.upper()),
        )
        sqlite().commit()
        return cur.rowcount > 0


def watchlist_replace(entries: list[dict]) -> int:
    """Full replace - used by client-side persistence sync."""
    with _write_lock:
        conn = sqlite()
        conn.execute("DELETE FROM watchlist")
        for i, e in enumerate(entries):
            conn.execute(
                "INSERT OR IGNORE INTO watchlist(symbol, sort, pinned, flagged, grp, note) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (
                    str(e.get("symbol", "")).upper(),
                    e.get("sort", i),
                    1 if e.get("pinned") else 0,
                    1 if e.get("flagged") else 0,
                    str(e.get("grp") or ""),
                    str(e.get("note") or ""),
                ),
            )
        conn.commit()
    return len(entries)


# -------------------------------------------------------------- settings ---

def settings_get(key: str) -> str | None:
    row = sqlite().execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row[0] if row else None


def settings_set(key: str, value: str | None) -> None:
    with _write_lock:
        sqlite().execute(
            "INSERT INTO settings(key, value) VALUES (?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            (key, value),
        )
        sqlite().commit()


def positions() -> list[dict]:
    cur = sqlite().execute(
        "SELECT id, symbol, qty, entry_price, added_at FROM positions ORDER BY id"
    )
    return [
        {"id": r[0], "symbol": r[1], "qty": r[2], "entry_price": r[3], "added_at": r[4]}
        for r in cur.fetchall()
    ]


def position_add(symbol: str, qty: float, entry_price: float) -> None:
    with _write_lock:
        sqlite().execute(
            "INSERT INTO positions(symbol, qty, entry_price) VALUES (?, ?, ?)",
            (symbol.upper(), qty, entry_price),
        )
        sqlite().commit()


def position_remove(symbol: str) -> int:
    with _write_lock:
        cur = sqlite().execute("DELETE FROM positions WHERE symbol = ?", (symbol.upper(),))
        sqlite().commit()
        return cur.rowcount


def positions_clear() -> int:
    with _write_lock:
        cur = sqlite().execute("DELETE FROM positions")
        sqlite().commit()
        return cur.rowcount


# ----------------------------------------------------------------- OHLCV ---
# Candle cache lives in the same WAL-mode SQLite file as app state. The old
# DuckDB partition table is replaced by a plain table; the API is identical.

INTERVAL_FOR_RANGE = {
    "1D": "5m", "5D": "15m", "1M": "1h",
    "6M": "1d", "YTD": "1d", "1Y": "1d", "5Y": "1wk", "MAX": "1mo",
}


def ohlcv_upsert(symbol: str, interval: str, candles: Sequence[dict]) -> int:
    """Persist a candle frame; replaces the symbol+interval partition."""
    if not candles:
        return 0
    n = len(candles)
    rows = [
        (
            symbol,
            interval,
            int(c["time"]),
            float(c["open"]),
            float(c["high"]),
            float(c["low"]),
            float(c["close"]),
            float(c["volume"]),
        )
        for c in candles
    ]
    with _write_lock:
        conn = sqlite()
        conn.execute("DELETE FROM ohlcv WHERE symbol = ? AND interval = ?", (symbol, interval))
        conn.executemany(
            "INSERT INTO ohlcv (symbol, interval, ts, open, high, low, close, volume) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            rows,
        )
        conn.commit()
    return n


def ohlcv_read(symbol: str, interval: str, max_age_s: int | None = None) -> list[dict] | None:
    """Return candles from the local store, or None when missing/stale."""
    try:
        rows = sqlite().execute(
            "SELECT ts, open, high, low, close, volume FROM ohlcv "
            "WHERE symbol = ? AND interval = ? ORDER BY ts",
            (symbol, interval),
        ).fetchall()
    except Exception:
        return None
    if not rows:
        return None
    if max_age_s is not None:
        last_ts = int(rows[-1][0])
        if time.time() - last_ts > max_age_s:
            return None
    return [
        {
            "time": int(r[0]),
            "open": float(r[1]),
            "high": float(r[2]),
            "low": float(r[3]),
            "close": float(r[4]),
            "volume": float(r[5]),
        }
        for r in rows
    ]


def ohlcv_frame(symbols: Iterable[str], interval: str = "1d") -> pd.DataFrame:
    """Wide close-price frame used by portfolio analytics."""
    syms = list(symbols)
    if not syms:
        return pd.DataFrame()
    placeholders = ",".join(["?"] * len(syms))
    rows = sqlite().execute(
        f"SELECT ts, symbol, close FROM ohlcv WHERE interval = ? AND symbol IN ({placeholders}) ORDER BY ts",
        [interval, *syms],
    ).fetchall()
    if not rows:
        return pd.DataFrame()
    df = pd.DataFrame(rows, columns=["ts", "symbol", "close"])
    wide = df.pivot_table(index="ts", columns="symbol", values="close")
    return wide.sort_index()
