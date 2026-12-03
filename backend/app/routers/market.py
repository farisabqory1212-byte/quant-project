"""GP - candles with DuckDB persistence.

Serving order per (symbol, range):
1. SWR memory cache (fresh)          -> instant
2. DuckDB partition (not stale)      -> instant, zero provider calls
3. yfinance fetch                    -> persisted to DuckDB, cached
"""
import asyncio

from fastapi import APIRouter, HTTPException, Query

from ..analytics.risk import summary as risk_summary
from ..cache import cache
from ..config import settings
from ..db import INTERVAL_FOR_RANGE, ohlcv_read, ohlcv_upsert
from ..providers import yfinance_provider as yf
from ..utils import envelope

router = APIRouter(prefix="/api", tags=["market"])

INTRADAY_RANGES = {"1D", "5D", "1M"}


def _ttl_for_range(rng: str) -> int:
    return settings.ttl_quote * 4 if rng.upper() in INTRADAY_RANGES else settings.ttl_candles


async def _fetch_candles(symbol: str, rng: str) -> dict:
    candles, interval = await yf.history(symbol, rng)
    if not candles:
        raise HTTPException(404, f"no candle data for {symbol}")
    ohlcv_upsert(symbol, interval, candles)
    return {"symbol": symbol, "range": rng, "interval": interval, "candles": candles}


@router.get("/candles")
async def candles(
    symbol: str = Query(..., min_length=1, max_length=16),
    rng: str = Query("6M", alias="range"),
):
    symbol, rng = symbol.upper(), rng.upper()
    if rng not in INTERVAL_FOR_RANGE:
        raise HTTPException(400, f"range must be one of {sorted(INTERVAL_FOR_RANGE)}")

    key = f"candles:{symbol}:{rng}"
    data, state = await cache.get_or_fetch(
        key, lambda: _fetch_candles(symbol, rng), _ttl_for_range(rng)
    )
    return envelope(data, fresh=(state == "fresh"), provider="yfinance+duckdb")


@router.get("/candles/from-store")
async def candles_from_store(symbol: str, rng: str = "6M"):
    """DuckDB-only read: what the terminal can show with zero network."""
    symbol, rng = symbol.upper(), rng.upper()
    interval = INTERVAL_FOR_RANGE.get(rng, "1d")
    rows = ohlcv_read(symbol, interval)
    if rows is None:
        raise HTTPException(404, f"nothing stored locally for {symbol} {rng}")
    return envelope({"symbol": symbol, "range": rng, "interval": interval, "candles": rows},
                    fresh=False, provider="duckdb")


@router.get("/risk/summary")
async def risk_summary_ep(symbol: str, rng: str = "1Y"):
    """Single-asset risk card computed from stored closes (fetches if needed)."""
    symbol, rng = symbol.upper(), rng.upper()
    key = f"risk:{symbol}:{rng}"
    interval = INTERVAL_FOR_RANGE.get(rng, "1d")

    import pandas as pd

    def _compute() -> dict:
        rows = ohlcv_read(symbol, interval) or []
        if len(rows) < 30:
            raise HTTPException(404, f"need >=30 stored candles for {symbol}; load GP {rng} first")
        close = pd.Series({r["time"]: r["close"] for r in rows})
        return {"symbol": symbol, **risk_summary(close)}

    data, state = await cache.get_or_fetch(key, _compute, settings.ttl_candles)
    return envelope(data, fresh=(state == "fresh"))
