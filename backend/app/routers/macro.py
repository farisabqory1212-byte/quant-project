"""WEI - world economic indicators via FRED."""
from fastapi import APIRouter, HTTPException

from ..cache import cache
from ..config import settings
from ..providers import fred_provider as fred
from ..utils import envelope

router = APIRouter(prefix="/api", tags=["macro"])


@router.get("/macro")
async def macro():
    if not settings.fred_api_key:
        return envelope(
            [],
            fresh=False,
            mode="unconfigured",
            hint="Set FRED_API_KEY in backend/.env - free key: https://fredaccount.stlouisfed.org/apikeys",
        )
    key = "macro:snapshot"
    data, state = await cache.get_or_fetch(key, fred.snapshot, settings.ttl_macro)
    return envelope(data, fresh=(state == "fresh"), provider="fred")


@router.get("/macro/{series_id}")
async def macro_series(series_id: str):
    series_id = series_id.upper()
    if series_id not in fred.SERIES:
        raise HTTPException(404, f"unknown series; available: {sorted(fred.SERIES)}")
    key = f"macro:{series_id}"
    data, state = await cache.get_or_fetch(
        key, lambda: fred.observations(series_id), settings.ttl_macro
    )
    return envelope(data, fresh=(state == "fresh"), provider="fred")
