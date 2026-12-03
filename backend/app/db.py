"""Storage layer.

- SQLite (WAL): application state - watchlist, positions, settings.
- DuckDB: columnar OHLCV history for vectorized quant computations.
Both files live under DATA_DIR. Connections are thread-local because
yfinance calls are dispatched to worker threads via asyncio.to_thread.
"""
import os
import sqlite3
import threading
import time
from typing import Iterable, Sequence

import duckdb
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
CREATE INDEX IF NOT EXISTS idx_positions_symbol ON positions(symbol);
"""

DUCKDB_SCHEMA = """
CREATE TABLE IF NOT EXISTS ohlcv (
    symbol   VARCHAR NOT NULL,
    interval VARCHAR NOT NULL,
    ts       BIGINT  NOT NULL,
    open     DOUBLE,
    high     DOUBLE,
    low      DOUBLE,
    close    DOUBLE,
    volume   DOUBLE,
    PRIMARY KEY (symbol, interval, ts)
);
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
        conn.commit()
        _local.sq = conn
    return _local.sq


def duck() -> duckdb.DuckDBPyConnection:
    if getattr(_local, "dk", None) is None:
        conn = duckdb.connect(os.path.join(settings.data_dir, "market.duckdb"))
        conn.execute(DUCKDB_SCHEMA)
        _local.dk = conn
    return _local.dk


# ---------------------------------------------------------------- SQLite ---

def watchlist_symbols() -> list[str]:
    rows = sqlite().execute("SELECT symbol FROM watchlist ORDER BY sort, added_at").fetchall()
    return [r[0] for r in rows]


def watchlist_add(symbol: str) -> None:
    with _write_lock:
        sqlite().execute("INSERT OR IGNORE INTO watchlist(symbol) VALUES (?)", (symbol.upper(),))
        sqlite().commit()


def watchlist_remove(symbol: str) -> None:
    with _write_lock:
        sqlite().execute("DELETE FROM watchlist WHERE symbol = ?", (symbol.upper(),))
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


# ----------------------------------------------------------------- DuckDB ---

INTERVAL_FOR_RANGE = {
    "1D": "5m", "5D": "15m", "1M": "1h",
    "6M": "1d", "YTD": "1d", "1Y": "1d", "5Y": "1wk", "MAX": "1mo",
}


def ohlcv_upsert(symbol: str, interval: str, candles: Sequence[dict]) -> int:
    """Persist a candle frame; replaces the symbol+interval partition."""
    if not candles:
        return 0
    n = len(candles)
    df = pd.DataFrame(
        {
            "symbol": [symbol] * n,
            "interval": [interval] * n,
            "ts": [int(c["time"]) for c in candles],
            "open": [float(c["open"]) for c in candles],
            "high": [float(c["high"]) for c in candles],
            "low": [float(c["low"]) for c in candles],
            "close": [float(c["close"]) for c in candles],
            "volume": [float(c["volume"]) for c in candles],
        }
    )
    with _write_lock:
        conn = duck()
        conn.execute("DELETE FROM ohlcv WHERE symbol = ? AND interval = ?", [symbol, interval])
        conn.execute("INSERT INTO ohlcv SELECT * FROM df")
    return n


def ohlcv_read(symbol: str, interval: str, max_age_s: int | None = None) -> list[dict] | None:
    """Return candles from DuckDB, or None when the partition is missing/stale."""
    try:
        df = duck().execute(
            "SELECT ts, open, high, low, close, volume FROM ohlcv "
            "WHERE symbol = ? AND interval = ? ORDER BY ts",
            [symbol, interval],
        ).fetch_df()
    except Exception:
        return None
    if df.empty:
        return None
    if max_age_s is not None:
        last_ts = int(df["ts"].iloc[-1])
        if time.time() - last_ts > max_age_s:
            return None
    return [
        {
            "time": int(r.ts),
            "open": float(r.open),
            "high": float(r.high),
            "low": float(r.low),
            "close": float(r.close),
            "volume": float(r.volume),
        }
        for r in df.itertuples()
    ]


def ohlcv_frame(symbols: Iterable[str], interval: str = "1d") -> pd.DataFrame:
    """Wide close-price frame used by portfolio analytics."""
    syms = list(symbols)
    if not syms:
        return pd.DataFrame()
    placeholders = ",".join(["?"] * len(syms))
    df = duck().execute(
        f"SELECT ts, symbol, close FROM ohlcv WHERE interval = ? AND symbol IN ({placeholders}) ORDER BY ts",
        [interval, *syms],
    ).fetch_df()
    if df.empty:
        return pd.DataFrame()
    wide = df.pivot_table(index="ts", columns="symbol", values="close")
    return wide.sort_index()
