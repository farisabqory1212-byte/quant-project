"""FA - fundamentals (annual statements + key ratios)."""
from fastapi import APIRouter

from ..cache import cache
from ..config import settings
from ..providers import yfinance_provider as yf
from ..utils import envelope

router = APIRouter(prefix="/api", tags=["fundamentals"])


@router.get("/fa/{symbol}")
async def fundamentals(symbol: str):
    symbol = symbol.upper()
    key = f"fa:{symbol}"
    data, state = await cache.get_or_fetch(
        key, lambda: yf.fundamentals(symbol), settings.ttl_fundamentals
    )
    return envelope(data, fresh=(state == "fresh"), provider="yfinance")
