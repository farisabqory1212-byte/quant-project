"""Binance public WebSocket hub - realtime crypto (+ EUR proxy) ticks.

Connects to the combined stream endpoint with a fixed set of
@miniTicker streams (24h rolling stats, pushed on every trade).
Maintains `latest` snapshot and fans out to all connected frontend
sockets. Reconnects with capped exponential backoff.
"""
import asyncio
import contextlib
import json
import logging

from websockets.exceptions import ConnectionClosed
from websockets.client import connect

log = logging.getLogger("quant.binance")

STREAMS = [
    "btcusdt@miniTicker", "ethusdt@miniTicker", "solusdt@miniTicker",
    "bnbusdt@miniTicker", "xrpusdt@miniTicker", "dogeusdt@miniTicker",
    "eurusdt@miniTicker",
]
WS_URL = "wss://stream.binance.com:9443/stream?streams=" + "/".join(STREAMS)


class BinanceHub:
    def __init__(self) -> None:
        self.latest: dict[str, dict] = {}
        self.clients: set = set()
        self.status = "connecting"

    # ---------------------------------------------------------- upstream ---

    async def run(self) -> None:
        backoff = 1.0
        while True:
            try:
                async with connect(WS_URL, ping_interval=20, ping_timeout=10) as ws:
                    log.info("binance stream connected")
                    self.status = "live"
                    backoff = 1.0
                    async for raw in ws:
                        self._on_message(json.loads(raw))
                        await self._fanout()
            except Exception as exc:
                self.status = "reconnecting"
                log.warning("binance stream dropped (%s); retry in %.0fs", exc, backoff)
                await asyncio.sleep(backoff)
                backoff = min(backoff * 2, 30)

    def _on_message(self, msg: dict) -> None:
        data = msg.get("data") or {}
        if data.get("e") != "24hrMiniTicker":
            return
        sym = data["s"]
        o = float(data["o"])
        c = float(data["c"])
        self.latest[sym] = {
            "price": c,
            "open": o,
            "change_pct": round((c / o - 1) * 100, 3) if o else 0.0,
            "high": float(data["h"]),
            "low": float(data["l"]),
            "vol": float(data["v"]),
            "ts": int(data["E"]),
            "source": "crypto",
        }

    # --------------------------------------------------------- downstream ---

    async def _fanout(self) -> None:
        if not self.clients or not self.latest:
            return
        payload = json.dumps({"type": "tick", "data": self.latest})
        dead = []
        for ws in self.clients:
            try:
                await ws.send_text(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    def snapshot_message(self) -> str:
        return json.dumps({"type": "snapshot", "data": self.latest, "status": self.status})


hub = BinanceHub()


async def ws_endpoint(ws) -> None:  # pragma: no cover - thin IO glue
    """FastAPI websocket handler: snapshot then live ticks."""
    await ws.accept()
    await ws.send_text(hub.snapshot_message())
    hub.clients.add(ws)
    try:
        while True:
            # client keepalives / pings; anything received is ignored
            await ws.receive_text()
    except Exception:
        pass
    finally:
        hub.clients.discard(ws)
