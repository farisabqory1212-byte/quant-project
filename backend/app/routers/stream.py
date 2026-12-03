"""WebSocket fanout for Binance realtime ticks."""
from fastapi import APIRouter, WebSocket

from ..providers.binance_ws import hub, ws_endpoint

router = APIRouter(tags=["stream"])


@router.websocket("/ws/stream")
async def stream(ws: WebSocket):
    await ws_endpoint(ws)
