"""Finnhub provider (news, key-optional) - free tier: 60 calls/min."""
import datetime as dt

import httpx

from ..config import settings

BASE = "https://finnhub.io/api/v1"


class ProviderError(RuntimeError):
    pass


async def _get(path: str, params: dict) -> dict:
    if not settings.finnhub_api_key:
        raise ProviderError("FINNHUB_API_KEY not configured")
    params = {**params, "token": settings.finnhub_api_key}
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.get(f"{BASE}/{path}", params=params)
        r.raise_for_status()
        return r.json()


async def company_news(symbol: str, days: int = 7, limit: int = 20) -> list[dict]:
    to = dt.date.today()
    frm = to - dt.timedelta(days=days)
    raw = await _get("company-news", {"symbol": symbol.upper(), "from": frm.isoformat(), "to": to.isoformat()})
    out = []
    for it in raw[:limit]:
        out.append({
            "title": it.get("headline", ""),
            "source": it.get("source", "finnhub"),
            "url": it.get("url", ""),
            "ts": it.get("datetime"),
            "symbol": symbol.upper(),
            "summary": it.get("summary") or "",
        })
    return out


async def market_news(category: str = "general", limit: int = 20) -> list[dict]:
    raw = await _get("news", {"category": category})
    out = []
    for it in raw[:limit]:
        out.append({
            "title": it.get("headline", ""),
            "source": it.get("source", "finnhub"),
            "url": it.get("url", ""),
            "ts": it.get("datetime"),
            "symbol": "",
            "summary": it.get("summary") or "",
        })
    return out
