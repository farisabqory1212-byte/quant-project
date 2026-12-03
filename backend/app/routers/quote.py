"""Quote + DES + NEWS endpoints."""
from fastapi import APIRouter, HTTPException, Query

from ..cache import cache
from ..config import settings
from ..providers import finnhub_provider as fh
from ..providers import yfinance_provider as yf
from ..utils import envelope

router = APIRouter(prefix="/api", tags=["quotes"])


async def _fetch_quotes(symbols: list[str]) -> dict:
    data = await yf.quotes(symbols)
    ok = {k: v for k, v in data.items() if v}
    if not ok:
        raise HTTPException(502, "quote provider returned no data (rate limit or bad symbols)")
    return ok


@router.get("/quote")
async def quote(symbols: str = Query(..., description="comma separated tickers")):
    syms = [s.strip().upper() for s in symbols.split(",") if s.strip()][:30]
    if not syms:
        raise HTTPException(400, "symbols required")
    key = "quotes:" + ",".join(sorted(set(syms)))
    data, state = await cache.get_or_fetch(key, lambda: _fetch_quotes(syms), settings.ttl_quote)
    return envelope(data, fresh=(state == "fresh"), provider="yfinance")


@router.get("/des/{symbol}")
async def description(symbol: str):
    symbol = symbol.upper()
    key = f"des:{symbol}"
    data, state = await cache.get_or_fetch(
        key, lambda: yf.description(symbol), settings.ttl_fundamentals
    )
    return envelope(data, fresh=(state == "fresh"), provider="yfinance")


async def _fetch_news(symbol: str | None, limit: int) -> dict:
    # Finnhub first (structured company news), yfinance fallback (keyless).
    if settings.finnhub_api_key:
        try:
            if symbol:
                items = await fh.company_news(symbol, limit=limit)
            else:
                items = await fh.market_news(limit=limit)
            return {"items": items}
        except Exception:
            pass
    if symbol:
        items = await yf.news(symbol, count=limit)
        return {"items": items}
    raise HTTPException(400, "market news needs FINNHUB_API_KEY, or pass ?symbol=")


@router.get("/news")
async def news(symbol: str | None = None, limit: int = Query(12, le=40)):
    symbol = symbol.upper() if symbol else None
    key = f"news:{symbol or 'MARKET'}:{limit}"
    data, state = await cache.get_or_fetch(
        key, lambda: _fetch_news(symbol, limit), settings.ttl_news
    )
    provider = "finnhub" if settings.finnhub_api_key else "yfinance"
    return envelope(data, fresh=(state == "fresh"), provider=provider)
