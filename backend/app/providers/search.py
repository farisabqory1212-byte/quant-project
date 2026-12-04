"""Symbol search provider - Yahoo Finance search + offline catalog fallback.

Yahoo's /v1/finance/search endpoint is rate-limited for raw HTTP clients
(plain httpx gets 429), but yfinance ships the cookie/crumb plumbing that
makes it work - so search goes through yf.Search inside a worker thread.

Every result carries: ticker, name, exchange, asset class, quote type
and (top hits only, to keep latency low) a live price preview.
"""
import asyncio
import logging

from . import universe as uni
from .yfinance_provider import quotes as provider_quotes

log = logging.getLogger("quant.search")

PREVIEW_LIMIT = 8


def _classify(quote_type: str | None, symbol: str) -> str:
    qt = (quote_type or "").upper()
    if qt in uni.QUOTE_TYPE_CLASS:
        return uni.QUOTE_TYPE_CLASS[qt]
    if symbol in uni.CATALOG_BY_SYMBOL:
        return uni.CATALOG_BY_SYMBOL[symbol]["asset_class"]
    if symbol.endswith("=X"):
        return "forex"
    if symbol.startswith("^"):
        return "indices"
    if symbol.endswith("=F"):
        return "commodities"
    return "stocks"


def _from_yahoo(q: str, max_results: int) -> list[dict]:
    import yfinance as yf

    res = yf.Search(q, max_results=max_results)
    out = []
    for hit in res.quotes or []:
        symbol = str(hit.get("symbol") or "").strip()
        if not symbol:
            continue
        out.append({
            "symbol": symbol,
            "name": hit.get("longname") or hit.get("shortname") or symbol,
            "exchange": hit.get("exchDisp") or hit.get("exchange") or "",
            "asset_class": _classify(hit.get("quoteType"), symbol),
            "quote_type": (hit.get("quoteType") or "").lower(),
            "score": 3 if hit.get("symbol", "").upper().startswith(q.upper()) else 2,
        })
    return out


def _from_catalog(q: str, max_results: int) -> list[dict]:
    ql = q.lower()
    scored = []
    for c in uni.CATALOG:
        sym, name = c["symbol"].lower(), c["name"].lower()
        if sym == ql:
            score = 4
        elif sym.startswith(ql):
            score = 3
        elif ql in sym or ql in name:
            score = 2
        else:
            continue
        scored.append({**c, "quote_type": c["asset_class"], "score": score})
    scored.sort(key=lambda r: -r["score"])
    return scored[:max_results]


def _sync(q: str, asset_class: str, limit: int) -> dict:
    results: list[dict] = []
    source = "yahoo"
    try:
        results = _from_yahoo(q, 30)
    except Exception as exc:
        log.warning("yahoo search failed for %r: %s", q, exc)

    if not results:
        source = "catalog"
        results = _from_catalog(q, 30)

    if asset_class != "all":
        results = [r for r in results if r["asset_class"] == asset_class]

    # stable ranking: exact/prefix matches first, then by original order
    results.sort(key=lambda r: -r.get("score", 0))
    results = results[:limit]

    # price preview only for the top slice (one batched download call)
    preview_syms = [r["symbol"] for r in results[:PREVIEW_LIMIT]]
    if preview_syms:
        try:
            prices = asyncio.run(provider_quotes(preview_syms))
        except Exception:
            prices = {}
        for r in results:
            p = prices.get(r["symbol"])
            r["price"] = p.get("price") if p else None
            r["change_pct"] = p.get("change_pct") if p else None
    else:
        for r in results:
            r["price"] = None
            r["change_pct"] = None

    for r in results:
        r.pop("score", None)
    return {"results": results, "source": source, "query": q, "asset_class": asset_class}


async def search(q: str, asset_class: str = "all", limit: int = 12) -> dict:
    limit = max(1, min(int(limit), 24))
    return await asyncio.to_thread(_sync, q, asset_class, limit)
