"""Risk-free rate provider - cascading fallbacks, always returns something.

1. FRED (DGS3MO / DGS10 / DGS30) - when FRED_API_KEY is configured
2. Yahoo Finance Treasury proxies (^IRX 13w, ^TNX 10y, ^TYX 30y) - keyless
3. Static fallback constants - keeps the options/analytics engines alive
   even when every upstream is unreachable (serverless network hiccups)

Values are returned as decimal fractions (0.042 = 4.2%).
"""
import asyncio
import logging

import httpx

from ..cache import cache
from ..config import settings

log = logging.getLogger("quant.rates")

FALLBACK = {
    "short": 0.0425,   # 3m T-bill
    "mid": 0.0440,     # 10y Treasury
    "long": 0.0460,    # 30y Treasury
}

YF_PROXIES = {"short": "^IRX", "mid": "^TNX", "long": "^TYX"}

FRED_SERIES = {"short": "DGS3MO", "mid": "DGS10", "long": "DGS30"}


async def _fred_rates() -> dict | None:
    if not settings.fred_api_key:
        return None
    base = "https://api.stlouisfed.org/fred/series/observations"
    out = {}
    async with httpx.AsyncClient(timeout=8) as client:
        for label, sid in FRED_SERIES.items():
            try:
                r = await client.get(
                    base,
                    params={"series_id": sid, "api_key": settings.fred_api_key,
                            "file_type": "json", "sort_order": "desc", "limit": 5},
                )
                r.raise_for_status()
                obs = [o for o in r.json().get("observations", []) if o.get("value") not in (".", None, "")]
                if obs:
                    out[label] = float(obs[0]["value"]) / 100.0
            except Exception:
                continue
    return out if len(out) >= 2 else None


async def _yahoo_rates() -> dict | None:
    try:
        import yfinance as yf
        syms = list(YF_PROXIES.values())
        df = await asyncio.to_thread(
            yf.download, syms, period="5d", interval="1d",
            progress=False, auto_adjust=False, threads=True,
        )
        close = df["Close"]
        last = close.iloc[-1]
        out = {}
        for label, sym in YF_PROXIES.items():
            v = last.get(sym)
            if v is None:
                continue
            v = float(v)
            # ^IRX/^TNX/^TYX are quoted in percentage points (4.21 = 4.21%)
            if 0.01 < v < 20.0:
                out[label] = v / 100.0
        return out if len(out) >= 2 else None
    except Exception as exc:
        log.warning("yahoo rate proxies failed: %s", exc)
        return None


async def rates() -> dict:
    """Cached risk-free curve with source attribution."""
    cached = cache.peek("rates:curve")
    if cached[0] is not None:
        return cached[0]

    result = None
    try:
        result = await _fred_rates()
    except Exception:
        result = None
    source = "fred"

    if not result:
        source = "yahoo"
        try:
            result = await _yahoo_rates()
        except Exception:
            result = None

    if not result:
        source = "fallback"
        result = dict(FALLBACK)

    curve = {
        "short": round(result.get("short") or FALLBACK["short"], 5),
        "mid": round(result.get("mid") or result.get("short") or FALLBACK["mid"], 5),
        "long": round(result.get("long") or result.get("mid") or FALLBACK["long"], 5),
        "source": source,
    }
    cache.put("rates:curve", curve, 3600)
    return curve


async def rate_mid() -> float:
    """Convenience: the 10y point used by the options engine."""
    curve = await rates()
    return curve["mid"]
