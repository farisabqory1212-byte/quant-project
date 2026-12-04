"""Quant Terminal API - FastAPI entrypoint.

Run:  uvicorn app.main:app --reload --port 8000

Production (single container): serves the built frontend from ../dist
when present, so one service exposes the UI and the API on the same origin.
"""
import asyncio
import logging
import os
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .cache import cache
from .config import settings
from .providers.binance_ws import hub
from .responses import FastJSONResponse
from .routers import (
    analytics,
    fundamentals,
    macro,
    market,
    options,
    portfolio,
    quote,
    rates,
    screener,
    search,
    stream,
    watchlist,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
log = logging.getLogger("quant")


@asynccontextmanager
async def lifespan(app: FastAPI):
    binance_task = asyncio.create_task(hub.run(), name="binance-hub")
    log.info("quant terminal api up - data dir: %s", settings.data_dir)
    yield
    binance_task.cancel()


app = FastAPI(
    title="Quant Terminal API",
    version="0.1.0",
    default_response_class=FastJSONResponse,
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # local tooling; tighten before exposing publicly
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def timing(request: Request, call_next):
    t0 = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Process-Time-Ms"] = f"{(time.perf_counter() - t0) * 1000:.1f}"
    return response


for router in (
    quote.router, market.router, search.router, options.router,
    analytics.router, rates.router,
    fundamentals.router, macro.router,
    screener.router, portfolio.router, watchlist.router, stream.router,
):
    app.include_router(router)


@app.get("/api/health")
async def health():
    return {
        "ok": True,
        "binance": hub.status,
        "binance_symbols": len(hub.latest),
        "cache": cache.snapshot(),
        "fred_configured": bool(settings.fred_api_key),
        "finnhub_configured": bool(settings.finnhub_api_key),
    }


# --------------------------------------------------- UI state persistence ---
# Best-effort cross-device persistence of the terminal selection. The
# frontend mirrors everything in localStorage first; this endpoint keeps
# the backend store in the loop when one is available.

from pydantic import BaseModel  # noqa: E402

from .db import settings_get, settings_set  # noqa: E402
from .utils import envelope  # noqa: E402


class SettingIn(BaseModel):
    value: str


@app.get("/api/settings/{key}")
async def get_setting(key: str):
    return envelope({"key": key, "value": settings_get(key)})


@app.put("/api/settings/{key}")
async def put_setting(key: str, payload: SettingIn):
    settings_set(key, payload.value[:20000])
    return envelope({"ok": True, "key": key})


# --------------------------------------------------------- static frontend ---
# When dist/ exists (built during the Docker image build), serve it so
# the whole app runs as ONE service/origin: UI at /, API at /api, WS at /ws.
# SPA fallback: unknown non-API paths return index.html.

DIST_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "..", "dist")
)

if os.path.isdir(DIST_DIR) and os.path.exists(os.path.join(DIST_DIR, "index.html")):
    from fastapi.responses import FileResponse

    app.mount("/assets", StaticFiles(directory=os.path.join(DIST_DIR, "assets")), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    async def spa(path: str):
        if path.startswith(("api/", "ws")):
            return FastJSONResponse({"detail": "Not Found"}, status_code=404)
        candidate = os.path.normpath(os.path.join(DIST_DIR, path))
        if candidate.startswith(DIST_DIR) and os.path.isfile(candidate):
            return FileResponse(candidate)
        return FileResponse(os.path.join(DIST_DIR, "index.html"))

    log.info("serving frontend from %s", DIST_DIR)
else:
    log.info("dist/ not found - API-only mode (dev: use vite proxy)")
