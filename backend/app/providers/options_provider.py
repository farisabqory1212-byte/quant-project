"""Options chain provider - Yahoo Finance via yfinance (keyless).

Returns a normalized chain: per contract strike/expiry/type with market
fields (bid/ask/last/volume/OI/market IV) plus engine-computed BSM
price + Greeks using the live risk-free curve. Sanity filtering keeps
deep ITM garbage IVs (Yahoo regularly prints 1000%+) out of the
smile/surface builders.
"""
import asyncio
import datetime as dt
import math

import pandas as pd

from . import rates as rates_mod
from ..analytics import options as opt_math

IV_MIN, IV_MAX = 0.001, 3.0

# fields kept per contract, renamed for the terminal UI
_CHAIN_FIELDS = ["strike", "bid", "ask", "lastPrice", "volume", "openInterest", "impliedVolatility"]


def _default_expiry(expirations: list[str]) -> str:
    """First expiry >= 7 days out (same-day chains make deltas 0/1)."""
    cutoff = dt.date.today() + dt.timedelta(days=7)
    for e in expirations:
        if dt.date.fromisoformat(e) >= cutoff:
            return e
    return expirations[0]


def _json(v) -> float | None:
    try:
        if v is None or pd.isna(v):
            return None
        v = float(v)
        return v if math.isfinite(v) else None
    except (TypeError, ValueError):
        return None


def _years_to_expiry(expiry: str) -> float:
    d = dt.date.fromisoformat(expiry)
    days = (d - dt.date.today()).days
    return max(days, 0.5) / 365.0


def _clean_row(df: pd.DataFrame, kind: str) -> list[dict]:
    rows = []
    for _, r in df.iterrows():
        row = {
            "type": kind,
            "strike": _json(r.get("strike")),
            "bid": _json(r.get("bid")),
            "ask": _json(r.get("ask")),
            "last": _json(r.get("lastPrice")),
            "volume": _json(r.get("volume")),
            "oi": _json(r.get("openInterest")),
            "iv": _json(r.get("impliedVolatility")),
        }
        if row["strike"] is None:
            continue
        rows.append(row)
    return rows


def _sync_chain(symbol: str, expiry: str | None, rf: float) -> dict:
    import yfinance as yf

    t = yf.Ticker(symbol)
    expirations = list(t.options or [])
    if not expirations:
        raise ValueError(f"no listed options for {symbol!r}")
    expiry = expiry or _default_expiry(expirations)
    if expiry not in expirations:
        raise ValueError(f"unknown expiry {expiry!r}; nearest: {expirations[0]}")

    chain = t.option_chain(expiry)
    calls = _clean_row(chain.calls, "call")
    puts = _clean_row(chain.puts, "put")

    # spot: fast_info is cheap and fresh
    try:
        spot = float(t.fast_info["last_price"]) or None
    except Exception:
        spot = None
    if not spot:
        try:
            hist = t.history(period="2d", interval="1d", auto_adjust=False)
            spot = float(hist["Close"].dropna().iloc[-1])
        except Exception:
            spot = None
    if not spot:
        raise ValueError(f"no spot price for {symbol!r}")

    t_years = _years_to_expiry(expiry)

    # engine-computed price + greeks per contract (market iv preferred)
    for row in calls + puts:
        iv = row.get("iv")
        if iv is None or not (IV_MIN < iv < IV_MAX):
            iv = None
        g = opt_math.bsm_price_greeks(spot, row["strike"], t_years, rf, iv or 0.3,
                                      row["type"]) if iv else {}
        row["bsm_price"] = g.get("price")
        row["delta"] = g.get("delta")
        row["gamma"] = g.get("gamma")
        row["theta"] = g.get("theta")
        row["vega"] = g.get("vega")
        row["rho"] = g.get("rho")
        row["iv_engine"] = iv

    return {
        "symbol": symbol.upper(),
        "spot": round(spot, 4),
        "expiry": expiry,
        "expirations": expirations,
        "t_years": round(t_years, 5),
        "rf": rf,
        "calls": sorted(calls, key=lambda r: r["strike"]),
        "puts": sorted(puts, key=lambda r: r["strike"]),
    }


async def chain(symbol: str, expiry: str | None = None, rf: float | None = None) -> dict:
    if rf is None:
        rf = (await rates_mod.rates())["mid"]
    return await asyncio.to_thread(_sync_chain, symbol.upper(), expiry, float(rf))


def _iv_sane(v) -> bool:
    return v is not None and IV_MIN < v < IV_MAX


def _sync_smile(symbol: str, expiry: str, rf: float) -> dict:
    """IV smile per expiry: strike -> call IV / put IV."""
    import yfinance as yf

    t = yf.Ticker(symbol)
    expirations = list(t.options or [])
    if not expirations:
        raise ValueError(f"no listed options for {symbol!r}")
    expiry = expiry or _default_expiry(expirations)
    chain = t.option_chain(expiry)

    spot = float(t.fast_info["last_price"]) if t.fast_info else None

    def series(df: pd.DataFrame) -> dict:
        d = df.dropna(subset=["strike", "impliedVolatility"])
        d = d[(d["impliedVolatility"] > IV_MIN) & (d["impliedVolatility"] < IV_MAX)]
        d = d[d["strike"] > 0]
        return {round(float(r["strike"]), 4): round(float(r["impliedVolatility"]), 5)
                for _, r in d.iterrows()}

    call_iv = series(chain.calls)
    put_iv = series(chain.puts)
    strikes = sorted(set(call_iv) | set(put_iv))
    atm_strike = min(strikes, key=lambda k: abs(k - spot)) if (strikes and spot) else None
    return {
        "symbol": symbol.upper(),
        "expiry": expiry,
        "expirations": expirations,
        "spot": round(spot, 4) if spot else None,
        "rf": rf,
        "strikes": strikes,
        "call_iv": [call_iv.get(k) for k in strikes],
        "put_iv": [put_iv.get(k) for k in strikes],
        "atm_strike": atm_strike,
        "atm_iv": call_iv.get(atm_strike) or put_iv.get(atm_strike) if atm_strike else None,
    }


async def smile(symbol: str, expiry: str | None = None, rf: float | None = None) -> dict:
    if rf is None:
        rf = (await rates_mod.rates())["mid"]
    return await asyncio.to_thread(_sync_smile, symbol.upper(), expiry, float(rf))


def _sync_surface(symbol: str, max_expiries: int, rf: float) -> dict:
    """IV surface: moneyness grid x expiry list, nearest-strike interpolation."""
    import yfinance as yf

    t = yf.Ticker(symbol)
    expirations = list(t.options or [])[:max_expiries]
    if not expirations:
        raise ValueError(f"no listed options for {symbol!r}")

    spot = float(t.fast_info["last_price"]) if t.fast_info else None
    if not spot:
        hist = t.history(period="2d", interval="1d", auto_adjust=False)
        spot = float(hist["Close"].dropna().iloc[-1])

    moneyness = [0.80, 0.85, 0.90, 0.95, 1.00, 1.05, 1.10, 1.15, 1.20]
    surface: list[dict] = []
    for exp in expirations:
        try:
            chain = t.option_chain(exp)
        except Exception:
            surface.append({"expiry": exp, "t_years": round(_years_to_expiry(exp), 4), "iv": [None] * len(moneyness)})
            continue
        df = pd.concat([chain.calls, chain.puts]).dropna(subset=["strike", "impliedVolatility"])
        df = df[(df["impliedVolatility"] > IV_MIN) & (df["impliedVolatility"] < IV_MAX)]
        row_iv = []
        for m in moneyness:
            target = spot * m
            sub = df.iloc[(df["strike"] - target).abs().argsort()[:4]]
            row_iv.append(round(float(sub["impliedVolatility"].mean()), 5) if len(sub) else None)
        surface.append({
            "expiry": exp,
            "t_years": round(_years_to_expiry(exp), 4),
            "iv": row_iv,
        })

    return {
        "symbol": symbol.upper(),
        "spot": round(spot, 4),
        "rf": rf,
        "moneyness": moneyness,
        "surface": surface,
    }


async def surface(symbol: str, max_expiries: int = 8, rf: float | None = None) -> dict:
    if rf is None:
        rf = (await rates_mod.rates())["mid"]
    return await asyncio.to_thread(_sync_surface, symbol.upper(), max_expiries, float(rf))
