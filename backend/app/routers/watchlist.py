"""Watchlist CRUD + meta (pin/flag/group) + sparklines, backed by SQLite.

Cold-start resilience: on Vercel the /tmp SQLite file is ephemeral per
instance, so GET returns DEFAULT_WATCHLIST whenever the store is empty.
The frontend mirrors its list in localStorage and pushes it back through
POST /sync, which restores the user's actual list after any cold start.
"""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..cache import cache
from ..config import settings
from ..db import (
    watchlist_add,
    watchlist_remove,
    watchlist_replace,
    watchlist_rows,
    watchlist_symbols,
    watchlist_update,
)
from ..providers import yfinance_provider as yf
from ..utils import envelope

router = APIRouter(prefix="/api/watchlist", tags=["watchlist"])

DEFAULT_WATCHLIST = ["AAPL", "MSFT", "NVDA", "BBCA.JK", "BBRI.JK", "TLKM.JK", "ASII.JK"]

SPARK_POINTS = 30


def _ensure_default() -> None:
    if not watchlist_symbols():
        for s in DEFAULT_WATCHLIST:
            watchlist_add(s)


class SymbolIn(BaseModel):
    symbol: str


class MetaIn(BaseModel):
    pinned: bool | None = None
    flagged: bool | None = None
    grp: str | None = None
    note: str | None = None


class SyncIn(BaseModel):
    symbols: list[dict] = Field(..., description="[{symbol, pinned, flagged, grp, note}]")


async def _fetch_quotes(symbols: list[str]) -> dict:
    return await yf.quotes(symbols)


def _store_sparks() -> dict[str, list[float]]:
    """30 daily closes per symbol from the local OHLCV store (zero network)."""
    import sqlite3

    from ..db import sqlite

    out: dict[str, list[float]] = {}
    try:
        rows = sqlite().execute(
            "SELECT symbol, close FROM ohlcv "
            "WHERE interval = '1d' ORDER BY symbol, ts DESC"
        ).fetchall()
    except sqlite3.Error:
        return out
    current: list[float] = []
    last_sym = None
    for sym, close in rows:
        if sym != last_sym:
            if last_sym is not None and current:
                out[last_sym] = list(reversed(current[:SPARK_POINTS]))
            current = []
            last_sym = sym
        current.append(float(close))
    if last_sym is not None and current:
        out[last_sym] = list(reversed(current[:SPARK_POINTS]))
    return out


async def _fetch_missing_sparks(symbols: list[str]) -> dict[str, list[float]]:
    """One batched 1mo download for symbols the store has never seen."""
    if not symbols:
        return {}
    try:
        import asyncio as _asyncio

        import yfinance as yfmod

        df = await _asyncio.to_thread(
            yfmod.download, symbols, period="1mo", interval="1d",
            group_by="ticker", auto_adjust=False, progress=False, threads=True,
        )
    except Exception:
        return {}
    out: dict[str, list[float]] = {}
    for s in symbols:
        try:
            from ..providers.yfinance_provider import yahoo_symbol

            ys = yahoo_symbol(s)
            closes = df[ys]["Close"].dropna().tail(SPARK_POINTS)
            vals = [round(float(v), 6) for v in closes if v == v]
            if len(vals) >= 5:
                out[s] = vals
        except Exception:
            continue
    return out


@router.get("")
async def get_watchlist():
    _ensure_default()
    rows = watchlist_rows()
    symbols = [r["symbol"] for r in rows]

    quotes, sparks = {}, {}
    if symbols:
        key = "watchlist:quotes:" + ",".join(symbols)
        try:
            quotes, state = await cache.get_or_fetch(
                key, lambda: _fetch_quotes(symbols), settings.ttl_quote
            )
        except Exception:
            quotes, state = {}, "stale"

        spark_key = "watchlist:sparks:" + ",".join(symbols)
        cached_sparks = cache.peek(spark_key)
        if cached_sparks[0] is not None:
            sparks = cached_sparks[0]
        else:
            sparks = _store_sparks()
            missing = [s for s in symbols if s not in sparks]
            fetched = await _fetch_missing_sparks(missing[:24])
            sparks.update(fetched)
            cache.put(spark_key, sparks, 300)

    state = state if symbols else "fresh"
    return envelope(
        {
            "symbols": symbols,
            "items": rows,
            "quotes": quotes,
            "sparks": sparks,
        },
        fresh=(state == "fresh"),
    )


@router.post("")
async def add(payload: SymbolIn, force: bool = False):
    symbol = payload.symbol.strip().upper()
    if not symbol:
        raise HTTPException(400, "symbol required")

    if not force:
        # soft validation: reject symbols the quote provider cannot price
        try:
            data = await yf.quotes([symbol])
            if data.get(symbol) is None:
                raise HTTPException(400, f"unknown symbol {symbol!r} (provider has no quote; add ?force=1 to keep)")
        except HTTPException:
            raise
        except Exception:
            pass  # provider down - keep the add alive rather than block UX

    watchlist_add(symbol)
    cache._store.pop("watchlist:sparks:" + ",".join(watchlist_symbols()), None)
    return envelope({"ok": True, "symbol": symbol})


@router.post("/sync")
async def sync_list(payload: SyncIn):
    """Client pushes its persisted list (localStorage) after cold starts."""
    entries = []
    seen = set()
    for e in payload.symbols[:100]:
        sym = str(e.get("symbol", "")).strip().upper()
        if not sym or sym in seen:
            continue
        seen.add(sym)
        entries.append({
            "symbol": sym,
            "sort": e.get("sort", len(entries)),
            "pinned": bool(e.get("pinned")),
            "flagged": bool(e.get("flagged")),
            "grp": str(e.get("grp") or ""),
            "note": str(e.get("note") or ""),
        })
    if not entries:
        raise HTTPException(400, "empty symbol list")
    watchlist_replace(entries)
    for k in list(cache._store.keys()):
        if k.startswith("watchlist:"):
            cache._store.pop(k, None)
    return envelope({"ok": True, "count": len(entries), "symbols": [e["symbol"] for e in entries]})


@router.patch("/{symbol}")
async def patch_meta(symbol: str, payload: MetaIn):
    symbol = symbol.strip().upper()
    fields = {k: v for k, v in payload.model_dump().items() if v is not None}
    if not fields:
        raise HTTPException(400, "nothing to update")
    if not watchlist_update(symbol, fields):
        raise HTTPException(404, f"{symbol} not in watchlist")
    return envelope({"ok": True, "symbol": symbol, **fields})


@router.delete("/{symbol}")
async def remove(symbol: str):
    watchlist_remove(symbol)
    for k in list(cache._store.keys()):
        if k.startswith("watchlist:"):
            cache._store.pop(k, None)
    return envelope({"ok": True, "symbol": symbol.upper()})
