"""FRED provider - macro observations for the WEI panel (key-optional)."""
import httpx

from ..config import settings

BASE = "https://api.stlouisfed.org/fred/series/observations"

SERIES: dict[str, dict] = {
    "CPIAUCSL": {"label": "CPI - All Urban Consumers", "freq": "M", "yoy_lag": 12, "unit": "idx"},
    "FEDFUNDS": {"label": "Fed Funds Effective Rate", "freq": "M", "unit": "%"},
    "UNRATE": {"label": "Unemployment Rate", "freq": "M", "unit": "%"},
    "DGS10": {"label": "10Y Treasury Yield", "freq": "D", "unit": "%"},
    "GDPC1": {"label": "Real GDP (SAAR)", "freq": "Q", "yoy_lag": 4, "unit": "bn"},
    "DTWEXBGS": {"label": "Broad USD Index", "freq": "D", "unit": "idx"},
    "DEXUSEU": {"label": "USD / EUR", "freq": "D", "unit": "rate"},
    "BAMLH0A0HYM2": {"label": "HY Credit Spread (OAS)", "freq": "D", "unit": "%"},
}


class ProviderError(RuntimeError):
    pass


async def observations(series_id: str, limit: int = 260) -> dict:
    if series_id not in SERIES:
        raise ProviderError(f"unknown series {series_id!r}")
    if not settings.fred_api_key:
        raise ProviderError("FRED_API_KEY not configured")
    params = {
        "series_id": series_id,
        "api_key": settings.fred_api_key,
        "file_type": "json",
        "sort_order": "desc",
        "limit": limit,
    }
    async with httpx.AsyncClient(timeout=10) as client:
        r = await client.get(BASE, params=params)
        r.raise_for_status()
        payload = r.json()

    obs = [
        {"date": p["date"], "value": float(p["value"])}
        for p in payload.get("observations", [])
        if p.get("value") not in (".", None, "")
    ]
    obs.reverse()  # ascending by date
    if not obs:
        raise ProviderError(f"no observations for {series_id}")

    spec = SERIES[series_id]
    yoy = None
    lag = spec.get("yoy_lag")
    if lag and len(obs) > lag:
        base = obs[-1 - lag]["value"]
        if base:
            yoy = round((obs[-1]["value"] / base - 1) * 100, 2)

    return {
        "series_id": series_id,
        "label": spec["label"],
        "unit": spec["unit"],
        "freq": spec["freq"],
        "observations": obs,
        "last": obs[-1]["value"],
        "prev": obs[-2]["value"] if len(obs) > 1 else None,
        "yoy": yoy,
    }


async def snapshot() -> list[dict]:
    """Light summary of every series for the WEI grid (single cache entry)."""
    out = []
    for sid in SERIES:
        data = await observations(sid, limit=80)
        out.append({
            "series_id": sid,
            "label": data["label"],
            "unit": data["unit"],
            "last": data["last"],
            "prev": data["prev"],
            "yoy": data["yoy"],
            "spark": [o["value"] for o in data["observations"][-48:]],
            "updated": data["observations"][-1]["date"],
        })
    return out
