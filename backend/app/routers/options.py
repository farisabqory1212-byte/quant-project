"""OPT - options chain, IV smile, volatility surface."""
from fastapi import APIRouter, HTTPException, Query

from ..cache import cache
from ..providers import options_provider as opt
from ..utils import envelope

router = APIRouter(prefix="/api/options", tags=["options"])

CHAIN_TTL = 900
SURFACE_TTL = 3600


def _err(exc: Exception) -> HTTPException:
    msg = str(exc)
    if "no listed options" in msg or "no spot" in msg:
        return HTTPException(404, msg)
    if "unknown expiry" in msg:
        return HTTPException(400, msg)
    return HTTPException(502, f"options provider failure: {msg}")


@router.get("/{symbol}")
async def option_chain(symbol: str, exp: str | None = None):
    symbol = symbol.upper()
    key = f"opt:chain:{symbol}:{exp or ''}"
    try:
        data, state = await cache.get_or_fetch(
            key, lambda: opt.chain(symbol, exp), CHAIN_TTL
        )
    except ValueError as exc:
        raise _err(exc)
    except Exception as exc:
        raise _err(exc)
    return envelope(data, fresh=(state == "fresh"), provider="yfinance+bsm")


@router.get("/{symbol}/smile")
async def iv_smile(symbol: str, exp: str | None = None):
    symbol = symbol.upper()
    key = f"opt:smile:{symbol}:{exp or ''}"
    try:
        data, state = await cache.get_or_fetch(
            key, lambda: opt.smile(symbol, exp), CHAIN_TTL
        )
    except ValueError as exc:
        raise _err(exc)
    except Exception as exc:
        raise _err(exc)
    return envelope(data, fresh=(state == "fresh"), provider="yfinance")


@router.get("/{symbol}/surface")
async def iv_surface(
    symbol: str,
    max_expiries: int = Query(8, le=12),
):
    symbol = symbol.upper()
    key = f"opt:surface:{symbol}:{max_expiries}"
    try:
        data, state = await cache.get_or_fetch(
            key, lambda: opt.surface(symbol, max_expiries), SURFACE_TTL
        )
    except ValueError as exc:
        raise _err(exc)
    return envelope(data, fresh=(state == "fresh"), provider="yfinance")
