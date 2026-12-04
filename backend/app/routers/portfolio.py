"""PORT - positions CRUD + portfolio risk analytics.

Weights use current close x qty. Returns are aligned on the common
calendar of all stored daily closes; missing local history triggers a
yfinance backfill into the local SQLite store first.
"""
import asyncio

import numpy as np
import pandas as pd
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..analytics import risk
from ..cache import cache
from ..config import settings
from ..db import ohlcv_read, ohlcv_upsert, position_add, position_remove, positions, positions_clear
from ..providers import universe as uni
from ..providers import yfinance_provider as yf
from ..utils import envelope

router = APIRouter(prefix="/api/portfolio", tags=["portfolio"])


class PositionIn(BaseModel):
    symbol: str
    qty: float
    entry_price: float


async def _ensure_history(symbol: str) -> pd.Series:
    rows = ohlcv_read(symbol.upper(), "1d")
    if rows and len(rows) >= 30:
        return pd.Series({r["time"]: r["close"] for r in rows}).sort_index()
    candles, _ = await yf.history(symbol.upper(), "1Y")
    if len(candles) < 30:
        raise HTTPException(404, f"insufficient history for {symbol}")
    ohlcv_upsert(symbol.upper(), "1d", candles)
    return pd.Series({c["time"]: c["close"] for c in candles}).sort_index()


async def _compute_risk() -> dict:
    pos = positions()
    if not pos:
        return {"positions": [], "weights": {}, "metrics": {}, "correlation": {}, "note": "no positions"}

    symbols = sorted({p["symbol"] for p in pos})
    closes = {s: await _ensure_history(s) for s in symbols}

    # align on the union calendar with last-price carry-forward (US + IDX
    # daily bars have disjoint session timestamps - a plain dropna() would
    # delete every row for mixed portfolios)
    frame = pd.DataFrame(closes).sort_index().dropna(how="all").ffill().dropna()
    if len(frame) < 30:
        raise HTTPException(502, "not enough overlapping history for portfolio")

    latest = frame.iloc[-1]
    values = {}
    for p in pos:
        px = float(latest.get(p["symbol"], p["entry_price"]))
        values[p["symbol"]] = values.get(p["symbol"], 0.0) + p["qty"] * px
    total = sum(values.values()) or 1.0
    weights = {s: round(v / total, 4) for s, v in values.items()}

    rets = frame.pct_change().dropna()
    port_rets = pd.Series(
        np.sum(rets[weights.keys()].values * np.array([weights[s] for s in weights.keys()]), axis=1),
        index=rets.index,
    )

    w = np.array([weights[s] for s in frame.columns])
    port_close = frame.mul(w, axis=1).sum(axis=1)

    metrics = risk.summary(port_close)
    metrics["beta_vs_gspc"] = None
    try:
        bench = await _ensure_history(uni.BENCHMARK)
        bench_rets = risk.daily_returns(bench)
        metrics["beta_vs_gspc"] = risk.beta(port_rets, bench_rets)
    except Exception:
        pass

    # per-position pnl
    rows = []
    for p in pos:
        px = float(latest.get(p["symbol"], p["entry_price"]))
        rows.append({
            **p,
            "last": px,
            "value": round(p["qty"] * px, 2),
            "weight": weights.get(p["symbol"], 0.0),
            "pnl": round((px - p["entry_price"]) * p["qty"], 2),
            "pnl_pct": round((px / p["entry_price"] - 1) * 100, 2) if p["entry_price"] else None,
        })

    return {
        "positions": rows,
        "weights": weights,
        "metrics": metrics,
        "correlation": risk.correlation_matrix(rets),
        "confidence": settings.var_confidence,
    }


@router.get("/risk")
async def portfolio_risk():
    key = "portfolio:risk"
    data, state = await cache.get_or_fetch(key, _compute_risk, 60)
    return envelope(data, fresh=(state == "fresh"))


@router.get("/positions")
async def list_positions():
    pos = positions()
    if pos:
        try:
            syms = sorted({p["symbol"] for p in pos})
            quotes = await yf.quotes(syms)
        except Exception:
            quotes = {}
        for p in pos:
            q = quotes.get(p["symbol"]) or {}
            p["last"] = q.get("price")
    return envelope(pos)


@router.post("/positions")
async def add_position(payload: PositionIn):
    if payload.qty <= 0 or payload.entry_price <= 0:
        raise HTTPException(400, "qty and entry_price must be positive")
    position_add(payload.symbol, payload.qty, payload.entry_price)
    cache._store.pop("portfolio:risk", None)  # invalidate
    return envelope({"ok": True, "symbol": payload.symbol.upper()})


@router.delete("/positions/{symbol}")
async def remove_position(symbol: str):
    removed = position_remove(symbol)
    cache._store.pop("portfolio:risk", None)
    if not removed:
        raise HTTPException(404, f"no position for {symbol.upper()}")
    return envelope({"ok": True, "removed": removed})


@router.delete("/positions")
async def clear_positions():
    return envelope({"ok": True, "removed": positions_clear()})
