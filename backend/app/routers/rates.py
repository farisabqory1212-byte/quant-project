"""RATES - live risk-free curve with cascading fallbacks."""
from fastapi import APIRouter

from ..providers import rates as rates_mod
from ..utils import envelope

router = APIRouter(prefix="/api", tags=["rates"])


@router.get("/rates")
async def rates():
    curve = await rates_mod.rates()
    return envelope(curve, fresh=(curve.get("source") == "fred"), provider=curve.get("source"))
