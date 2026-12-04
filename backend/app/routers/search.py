"""Instant symbol search (TradingView-style) - GET /api/search."""
from fastapi import APIRouter, Query

from ..cache import cache
from ..providers import search as search_provider
from ..providers.universe import ASSET_CLASSES
from ..utils import envelope

router = APIRouter(prefix="/api", tags=["search"])

SEARCH_TTL = 300  # 5 min per query+class


@router.get("/search")
async def search(
    q: str = Query("", max_length=48),
    asset_class: str = Query("all"),
    limit: int = Query(12, le=24),
):
    q = q.strip()
    if not q:
        return envelope({"results": [], "source": "empty", "query": q, "asset_class": asset_class})
    ac = asset_class.lower()
    if ac != "all" and ac not in ASSET_CLASSES:
        ac = "all"
    key = f"search:{q.lower()}:{ac}:{limit}"
    data, state = await cache.get_or_fetch(
        key,
        lambda: search_provider.search(q, ac, limit),
        SEARCH_TTL,
    )
    return envelope(data, fresh=(state == "fresh"), provider=data.get("source", "yahoo"))
