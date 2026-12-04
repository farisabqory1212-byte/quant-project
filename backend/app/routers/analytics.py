"""AN - quant analytics: stat pack, Monte Carlo, Markowitz, correlation.

All heavy math runs on numpy/pandas inside worker threads (asyncio.to_thread
via the sync route handlers), fed from the local SQLite candle store with
yfinance backfill when the store is cold.
"""
import asyncio

import pandas as pd
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from ..analytics import markowitz as mv
from ..analytics import montecarlo as mc
from ..analytics import risk
from ..cache import cache
from ..config import settings
from ..db import INTERVAL_FOR_RANGE, ohlcv_read, ohlcv_upsert
from ..providers import rates as rates_mod
from ..providers import universe as uni
from ..providers import yfinance_provider as yfp
from ..utils import envelope

router = APIRouter(prefix="/api/analytics", tags=["analytics"])

STATS_TTL = 600
SIM_TTL = 120


def align_closes(closes: dict[str, pd.Series]) -> pd.DataFrame:
    """Union-calendar alignment with last-price carry-forward.

    US and IDX daily bars carry different session-open timestamps, so a
    naive dropna() deletes every row for mixed portfolios. dropna(how=all)
    keeps days where anyone traded, ffill() carries the other leg's last
    close forward, and the final dropna() trims the cold-start head.
    """
    frame = pd.DataFrame(closes).sort_index()
    frame = frame.dropna(how="all")
    return frame.ffill().dropna()


async def _close_series(symbol: str, rng: str = "1Y") -> pd.Series:
    """Daily closes for `symbol` from the local store, backfilled via yfinance."""
    symbol = symbol.upper()
    interval = INTERVAL_FOR_RANGE.get(rng, "1d")
    rows = ohlcv_read(symbol, interval)
    if rows is None or len(rows) < 30:
        try:
            candles, interval = await yfp.history(symbol, rng)
            if candles:
                ohlcv_upsert(symbol, interval, candles)
                rows = candles
        except Exception as exc:
            raise HTTPException(502, f"history provider failure for {symbol}: {exc}") from exc
    if not rows or len(rows) < 30:
        raise HTTPException(404, f"need >=30 candles for {symbol} ({rng})")
    s = pd.Series({int(r["time"]): float(r["close"]) for r in rows}).sort_index()
    return s


async def _market_benchmark() -> pd.Series:
    try:
        return await _close_series(uni.BENCHMARK, "1Y")
    except Exception:
        return pd.Series(dtype=float)


# ---------------------------------------------------------------- stats ----

@router.get("/stats/{symbol}")
async def stats(symbol: str, rng: str = Query("1Y", alias="range")):
    symbol, rng = symbol.upper(), rng.upper()
    key = f"stats:{symbol}:{rng}"

    close = await _close_series(symbol, rng)
    bench = await _market_benchmark()

    def _compute() -> dict:
        rets = risk.daily_returns(close)
        r = rets.values
        out = {
            "symbol": symbol,
            "range": rng,
            "n_obs": int(r.size),
            "cagr": risk.cagr(close),
            "ann_return_arith": risk._num(r.mean() * risk.TRADING_DAYS) if r.size else None,
            "ann_volatility": risk._num(r.std(ddof=1) * risk.np.sqrt(risk.TRADING_DAYS)) if r.size > 1 else None,
            "sharpe": risk.sharpe(r),
            "sortino": risk.sortino(r),
            "max_drawdown": risk.max_drawdown(close),
            "skew": risk.skewness(r),
            "kurtosis": risk.kurtosis(r),
            "var_hist_95": risk.historical_var(r, 0.95),
            "var_param_95": risk.parametric_var(r, 0.95),
            "cvar_95": risk.cvar(r, 0.95),
            "best_day": risk._num(r.max() * 100) if r.size else None,
            "worst_day": risk._num(r.min() * 100) if r.size else None,
            "histogram": risk.histogram(r),
        }
        if bench.size:
            bench_rets = risk.daily_returns(bench)
            out["beta_vs_gspc"] = risk.beta(rets, bench_rets)
            mkt_ann = risk._num(bench_rets.mean() * risk.TRADING_DAYS)
            out["market_ann_return"] = mkt_ann
            out["implied_return_capm"] = risk.implied_return_capm(out["beta_vs_gspc"], mkt_ann)
        # volatility paths: rolling 30d + EWMA(0.94), downsampled for charting
        rv = risk.rolling_vol(rets, 30)
        out["rolling_vol"] = risk.series_to_points(rv.index, rv.values)
        if rets.size > 5:
            ev = risk.ewma_vol(r)
            idx = [int(t) for t in rets.index]
            stride = max(1, len(ev) // 160)
            out["ewma_vol_series"] = [{"t": idx[i], "v": ev[i]} for i in range(0, len(ev), stride)]
        else:
            out["ewma_vol_series"] = []
        return out

    data, state = await cache.get_or_fetch(key, lambda: asyncio.to_thread(_compute), STATS_TTL)
    return envelope(data, fresh=(state == "fresh"))


# ------------------------------------------------------------- simulate ----

class SimRequest(BaseModel):
    symbol: str
    range: str = "1Y"
    model: str = Field("GBM", description="GBM|HESTON|MERTON|GARCH|OU")
    n_paths: int = Field(5000, ge=200, le=50000)
    horizon_days: int = Field(60, ge=5, le=1260)
    seed: int | None = Field(42, description="0/None = random seed")
    antithetic: bool = True
    params: dict | None = None


@router.post("/simulate")
async def simulate(req: SimRequest):
    close = await _close_series(req.symbol, req.range.upper())
    key = (f"sim:{req.symbol}:{req.range}:{req.model}:{req.n_paths}:"
           f"{req.horizon_days}:{req.seed}:{req.antithetic}")

    def _run() -> dict:
        try:
            return mc.simulate(
                close.values,
                model=req.model,
                n_paths=req.n_paths,
                horizon_days=req.horizon_days,
                seed=req.seed,
                antithetic=req.antithetic,
                params_override=req.params,
            )
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
        except Exception as exc:
            raise HTTPException(502, f"simulation failure: {exc}") from exc

    data, state = await cache.get_or_fetch(key, lambda: asyncio.to_thread(_run), SIM_TTL)
    return envelope(data, fresh=(state == "fresh"))


# ------------------------------------------------------------- optimize ----

class OptimizeRequest(BaseModel):
    symbols: list[str] = Field(..., min_length=2, max_length=20)
    range: str = "1Y"
    rf: float | None = None  # decimal fraction; None -> live curve


async def _run_optimize(symbols: list[str], rng: str, rf: float | None) -> dict:
    symbols = [s.strip().upper() for s in symbols if s.strip()][:20]
    if len(symbols) < 2:
        raise HTTPException(400, "need >=2 symbols")
    rf = rf if rf is not None else (await rates_mod.rates())["mid"]

    closes = {}
    for s in symbols:
        try:
            closes[s] = await _close_series(s, rng.upper())
        except HTTPException:
            continue
    if len(closes) < 2:
        raise HTTPException(404, "insufficient history for optimization (need >=2 valid symbols)")
    frame = align_closes(closes)
    if len(frame) < 30:
        raise HTTPException(502, "not enough overlapping daily history")

    def _run() -> dict:
        rets = frame.pct_change().dropna()
        return mv.optimize(rets, rf=rf)

    key = f"opt-mv:{','.join(symbols)}:{rng}:{rf}"
    data, state = await cache.get_or_fetch(key, lambda: asyncio.to_thread(_run), 600)
    data["symbols_requested"] = symbols
    return envelope(data, fresh=(state == "fresh"))


@router.post("/optimize")
async def optimize(req: OptimizeRequest):
    return await _run_optimize(req.symbols, req.range, req.rf)


@router.get("/optimize")
async def optimize_get(
    symbols: str = Query(..., description="comma separated"),
    rng: str = Query("1Y", alias="range"),
    rf: float | None = None,
):
    return await _run_optimize(symbols.split(","), rng.upper(), rf)


# ----------------------------------------------------------- correlation ----

@router.get("/correlation")
async def correlation(symbols: str = Query(..., description="comma separated"), rng: str = Query("1Y", alias="range")):
    syms = [s.strip().upper() for s in symbols.split(",") if s.strip()][:20]
    if len(syms) < 2:
        raise HTTPException(400, "need >=2 symbols")

    closes = {}
    for s in syms:
        try:
            closes[s] = await _close_series(s, rng.upper())
        except HTTPException:
            continue
    frame = align_closes(closes)
    rets = frame.pct_change().dropna()
    if rets.shape[1] < 2 or len(rets) < 30:
        raise HTTPException(502, "not enough overlapping history for correlation")

    def _run() -> dict:
        out = risk.correlation_matrix(rets)
        out["vols"] = {s: risk._num(v * risk.np.sqrt(risk.TRADING_DAYS))
                       for s, v in rets.std(ddof=1).items()}
        return out

    key = f"corr:{','.join(syms)}:{rng}"
    data, state = await cache.get_or_fetch(key, lambda: asyncio.to_thread(_run), 600)
    return envelope(data, fresh=(state == "fresh"))
