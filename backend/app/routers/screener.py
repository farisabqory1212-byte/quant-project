"""Screener over the built-in universe (US mega caps + IDX blue chips).

The snapshot (quote + key stats per symbol) is expensive to build, so it
lives in its own SWR entry with a long TTL and is rebuilt in the
background while the previous snapshot keeps serving reads.
"""
import asyncio
import time

from fastapi import APIRouter, Query

from ..cache import cache
from ..providers import universe as uni
from ..providers import yfinance_provider as yf
from ..utils import envelope

router = APIRouter(prefix="/api", tags=["screener"])

SNAPSHOT_TTL = 1800  # 30 min
_build_lock = asyncio.Lock()


async def _build_snapshot() -> list[dict]:
    quotes = await yf.quotes(list(uni.UNIVERSE))
    sem = asyncio.Semaphore(8)

    async def _stats(symbol: str) -> dict:
        try:
            async with sem:
                desc = await yf.description(symbol)
        except Exception:
            desc = {}
        q = quotes.get(symbol) or {}
        return {
            "symbol": symbol,
            "name": desc.get("longName") or desc.get("shortName") or uni.UNIVERSE.get(symbol, symbol),
            "sector": desc.get("sector", ""),
            "country": desc.get("country", ""),
            "currency": desc.get("currency", ""),
            "market_cap": desc.get("marketCap"),
            "pe": desc.get("trailingPE"),
            "pb": desc.get("priceToBook"),
            "div_yield": desc.get("dividendYield"),
            "roe": desc.get("returnOnEquity"),
            "price": q.get("price"),
            "change_pct": q.get("change_pct"),
        }

    rows = await asyncio.gather(*(_stats(s) for s in uni.UNIVERSE))
    return rows


async def _snapshot() -> tuple[list[dict], bool]:
    cached, state = cache.peek("screener:snapshot")
    if cached is not None and state == "fresh":
        return cached, False

    async with _build_lock:
        cached, state = cache.peek("screener:snapshot")
        if cached is not None and state == "fresh":
            return cached, False
        rows = await _build_snapshot()
        cache.put("screener:snapshot", rows, SNAPSHOT_TTL)
        return rows, True


@router.get("/screener")
async def screener(
    q: str = Query("", description="substring match on symbol/name"),
    sector: str = Query(""),
    country: str = Query(""),
    min_mcap: float = Query(0, description="USD"),
    max_pe: float = Query(0, description="0 = no cap"),
    min_yield: float = Query(0, description="percent"),
    limit: int = Query(100, le=200),
):
    rows, built_now = await _snapshot()
    ql = q.lower()
    out = []
    for r in rows:
        if ql and ql not in (r["symbol"].lower() + " " + str(r["name"]).lower()):
            continue
        if sector and sector.lower() != str(r["sector"]).lower():
            continue
        if country and country.lower() != str(r["country"]).lower():
            continue
        if min_mcap and (r["market_cap"] or 0) < min_mcap:
            continue
        if max_pe and (r["pe"] or 1e12) > max_pe:
            continue
        if min_yield and (r["div_yield"] or 0) < min_yield:
            continue
        out.append(r)
    out.sort(key=lambda r: r["market_cap"] or 0, reverse=True)
    return envelope(
        out[:limit], fresh=built_now, provider="yfinance",
        building=not built_now and bool(rows),
    )
