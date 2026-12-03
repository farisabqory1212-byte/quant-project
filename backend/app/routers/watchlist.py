"""Watchlist CRUD backed by SQLite (WAL)."""
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from ..cache import cache
from ..config import settings
from ..db import watchlist_add, watchlist_remove, watchlist_symbols
from ..providers import yfinance_provider as yf
from ..utils import envelope

router = APIRouter(prefix="/api/watchlist", tags=["watchlist"])

DEFAULT_WATCHLIST = ["AAPL", "MSFT", "NVDA", "BBCA.JK", "BBRI.JK", "TLKM.JK", "ASII.JK"]


class SymbolIn(BaseModel):
    symbol: str


def _ensure_default() -> list[str]:
    syms = watchlist_symbols()
    if not syms:
        for s in DEFAULT_WATCHLIST:
            watchlist_add(s)
        syms = watchlist_symbols()
    return syms


async def _fetch_quotes(symbols: list[str]) -> dict:
    return await yf.quotes(symbols)


@router.get("")
async def get_watchlist():
    syms = _ensure_default()
    key = "watchlist:quotes:" + ",".join(syms)
    quotes, state = await cache.get_or_fetch(
        key, lambda: _fetch_quotes(syms), settings.ttl_quote
    )
    return envelope({"symbols": syms, "quotes": quotes}, fresh=(state == "fresh"))


@router.post("")
async def add(payload: SymbolIn):
    symbol = payload.symbol.strip().upper()
    if not symbol:
        raise HTTPException(400, "symbol required")
    watchlist_add(symbol)
    return envelope({"ok": True, "symbol": symbol})


@router.delete("/{symbol}")
async def remove(symbol: str):
    watchlist_remove(symbol)
    return envelope({"ok": True, "symbol": symbol.upper()})
