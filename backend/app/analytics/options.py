"""Options analytics - Black-Scholes-Merton, CRR binomial, implied vol.

Pure numpy/math implementations on purpose: scipy would push the Vercel
Python function bundle past the 225 MB cap (same reason duckdb was
dropped - see requirements.txt). The math is closed-form or vectorized,
so nothing is lost by skipping scipy here.

All returns are JSON-safe floats (None instead of NaN).
"""
import math
from typing import Literal

import numpy as np

SQRT_2PI = math.sqrt(2.0 * math.pi)


def _cdf(x: float) -> float:
    """Standard normal CDF via erf (stdlib, no scipy)."""
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def _pdf(x: float) -> float:
    return math.exp(-0.5 * x * x) / SQRT_2PI


def _safe(v) -> float | None:
    try:
        v = float(v)
        return v if math.isfinite(v) else None
    except (TypeError, ValueError):
        return None


# ----------------------------------------------------------------- BSM ----

def bsm_price_greeks(
    spot: float,
    strike: float,
    t_years: float,
    rate: float,
    vol: float,
    kind: Literal["call", "put"] = "call",
    dividend: float = 0.0,
) -> dict:
    """BSM price + first-order Greeks. Returns {} on invalid input."""
    out: dict = {}
    if spot <= 0 or strike <= 0 or vol <= 0:
        return out
    if t_years <= 0:
        # expired / expiry today: intrinsic value
        if kind == "call":
            px = max(spot - strike, 0.0)
            out.update(price=px, delta=1.0 if px > 0 else 0.0, gamma=None, theta=None, vega=None, rho=None)
        else:
            px = max(strike - spot, 0.0)
            out.update(price=px, delta=-1.0 if px > 0 else 0.0, gamma=None, theta=None, vega=None, rho=None)
        return out

    srt = vol * math.sqrt(t_years)
    d1 = (math.log(spot / strike) + (rate - dividend + 0.5 * vol * vol) * t_years) / srt
    d2 = d1 - srt
    disc = math.exp(-rate * t_years)
    qdisc = math.exp(-dividend * t_years)

    if kind == "call":
        price = spot * qdisc * _cdf(d1) - strike * disc * _cdf(d2)
        delta = qdisc * _cdf(d1)
        theta = (
            -spot * qdisc * _pdf(d1) * vol / (2.0 * math.sqrt(t_years))
            - rate * strike * disc * _cdf(d2)
            + dividend * spot * qdisc * _cdf(d1)
        )
        rho = strike * t_years * disc * _cdf(d2)
    else:
        price = strike * disc * _cdf(-d2) - spot * qdisc * _cdf(-d1)
        delta = qdisc * (_cdf(d1) - 1.0)
        theta = (
            -spot * qdisc * _pdf(d1) * vol / (2.0 * math.sqrt(t_years))
            + rate * strike * disc * _cdf(-d2)
            - dividend * spot * qdisc * _cdf(-d1)
        )
        rho = -strike * t_years * disc * _cdf(-d2)

    gamma = qdisc * _pdf(d1) / (spot * srt)
    vega = spot * qdisc * _pdf(d1) * math.sqrt(t_years)

    out.update(
        price=round(price, 6),
        delta=round(delta, 6),
        gamma=_safe(gamma),
        theta=round(theta / 365.0, 6),  # per calendar day, terminal convention
        vega=round(vega / 100.0, 6),    # per 1 vol point (1%)
        rho=round(rho / 100.0, 6),
    )
    return out


def bsm_price(spot, strike, t_years, rate, vol, kind="call", dividend=0.0) -> float | None:
    r = bsm_price_greeks(spot, strike, t_years, rate, vol, kind, dividend)
    return r.get("price")


# ------------------------------------------------------------- binomial ----

def binomial_price_greeks(
    spot: float,
    strike: float,
    t_years: float,
    rate: float,
    vol: float,
    kind: Literal["call", "put"] = "call",
    american: bool = True,
    steps: int = 220,
) -> dict:
    """CRR binomial tree (American early exercise supported).

    Greeks by central differences on the tree - a few hundred nodes per
    re-price, still sub-millisecond at 220 steps.
    """
    out: dict = {}
    if spot <= 0 or strike <= 0 or vol <= 0 or t_years <= 0 or steps < 10:
        return out

    def _tree(s: float, v: float, r: float, k: float, t: float) -> float:
        dt = t / steps
        u = math.exp(v * math.sqrt(dt))
        d = 1.0 / u
        a = math.exp(r * dt)
        p = min(max((a - d) / (u - d), 0.0), 1.0)
        disc = math.exp(-r * dt)
        # terminal payoffs
        j = np.arange(steps + 1)
        st = s * (u ** (steps - j)) * (d ** j)
        if kind == "call":
            vals = np.maximum(st - k, 0.0)
        else:
            vals = np.maximum(k - st, 0.0)
        # backward induction
        for i in range(steps - 1, -1, -1):
            vals = disc * (p * vals[: i + 1] + (1.0 - p) * vals[1 : i + 2])
            if american:
                st_i = s * (u ** (i - np.arange(i + 1))) * (d ** np.arange(i + 1))
                if kind == "call":
                    vals = np.maximum(vals, st_i - k)
                else:
                    vals = np.maximum(vals, k - st_i)
        return float(vals[0])

    h = max(spot * 0.01, 0.01)
    v_h = max(vol * 1.10, vol + 0.01)
    price = _tree(spot, vol, rate, strike, t_years)
    p_up = _tree(spot + h, vol, rate, strike, t_years)
    p_dn = _tree(spot - h, vol, rate, strike, t_years)
    p_vu = _tree(spot, v_h, rate, strike, t_years)
    p_vd = _tree(spot, max(vol * 0.90, 0.005), rate, strike, t_years)
    p_r = _tree(spot, vol, rate + 0.01, strike, t_years)
    p_t = _tree(spot, vol, rate, strike, max(t_years - 1.0 / 365.0, t_years * 0.5))

    out.update(
        price=round(price, 6),
        delta=_safe((p_up - p_dn) / (2 * h)),
        gamma=_safe((p_up - 2 * price + p_dn) / (h * h)),
        vega=_safe((p_vu - p_vd) / 2.0 / 100.0),
        rho=_safe((p_r - price) / 1.0 / 100.0),
        theta=_safe((p_t - price)),  # value lost by moving 1 day closer to expiry
    )
    return out


# ------------------------------------------------------------ implied vol ----

def implied_vol(
    price: float,
    spot: float,
    strike: float,
    t_years: float,
    rate: float,
    kind: Literal["call", "put"] = "call",
) -> float | None:
    """Bisection IV solver on BSM (robust, bracket [1e-4, 5.0])."""
    if spot <= 0 or strike <= 0 or t_years <= 0:
        return None
    lo, hi = 1e-4, 5.0
    try:
        p_lo = bsm_price(spot, strike, t_years, rate, lo, kind) or 0.0
        p_hi = bsm_price(spot, strike, t_years, rate, hi, kind) or 0.0
    except Exception:
        return None
    if price < p_lo or price > p_hi:
        # outside BSM bracket (deep ITM mispricing) - fall back to last known
        return None
    for _ in range(60):
        mid = 0.5 * (lo + hi)
        pm = bsm_price(spot, strike, t_years, rate, mid, kind) or 0.0
        if abs(pm - price) < 1e-5:
            return round(mid, 5)
        if pm < price:
            lo = mid
        else:
            hi = mid
    return round(0.5 * (lo + hi), 5)
