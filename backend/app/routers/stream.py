"""Realtime tick distribution: WebSocket fanout + REST fallback.

Vercel serves this app as serverless functions: WebSocket upgrades are
supported, but long-lived sockets get recycled and some client networks
block them entirely. The frontend therefore keeps its /ws/stream
connection as the realtime path and polls GET /api/ticks as a fallback
whenever the socket is not delivering.
"""
from fastapi import APIRouter, WebSocket

from ..providers.binance_ws import hub, ws_endpoint
from ..utils import envelope

router = APIRouter(tags=["stream"])


@router.websocket("/ws/stream")
async def stream(ws: WebSocket):
    await ws_endpoint(ws)


@router.get("/api/ticks")
async def ticks_rest():
    """Snapshot of the live crypto hub as a plain REST response.

    No provider calls - it just mirrors `hub.latest`, which every warm
    instance maintains independently via its own upstream connection.
    """
    if not hub.latest and hub.status != "live":
        # Cold start: give the upstream connection one beat to land so
        # the first paint of the tape gets data instead of an empty map.
        import asyncio

        await asyncio.sleep(1.5)
    return envelope({"ticks": hub.latest, "status": hub.status})
