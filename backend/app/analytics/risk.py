"""Vectorized portfolio risk analytics (numpy/pandas on SQLite frames)."""
import math

import numpy as np
import pandas as pd
from statistics import NormalDist

from ..config import settings

TRADING_DAYS = 252


def _num(x) -> float | None:
    try:
        if x is None or pd.isna(x) or not np.isfinite(x):
            return None
    except (TypeError, ValueError):
        return None
    return round(float(x), 6)


def daily_returns(close: pd.Series) -> pd.Series:
    return close.sort_index().pct_change().dropna()


def historical_var(rets: np.ndarray, alpha: float) -> float | None:
    if rets.size < 5:
        return None
    return _num(-np.quantile(rets, 1 - alpha))


def parametric_var(rets: np.ndarray, alpha: float) -> float | None:
    if rets.size < 5:
        return None
    z = NormalDist().inv_cdf(alpha)
    mu, sigma = rets.mean(), rets.std(ddof=1)
    return _num(z * sigma - mu)


def cvar(rets: np.ndarray, alpha: float) -> float | None:
    if rets.size < 5:
        return None
    cutoff = np.quantile(rets, 1 - alpha)
    tail = rets[rets <= cutoff]
    return _num(-tail.mean()) if tail.size else None


def sharpe(rets: np.ndarray, rf_annual: float | None = None) -> float | None:
    if rets.size < 20:
        return None
    rf = settings.rf_annual if rf_annual is None else rf_annual
    excess = rets.mean() * TRADING_DAYS - rf
    vol = rets.std(ddof=1) * np.sqrt(TRADING_DAYS)
    return _num(excess / vol) if vol else None


def sortino(rets: np.ndarray, rf_annual: float | None = None) -> float | None:
    if rets.size < 20:
        return None
    rf = settings.rf_annual if rf_annual is None else rf_annual
    downside = rets[rets < 0]
    dd = np.sqrt((downside ** 2).sum() / len(rets)) * np.sqrt(TRADING_DAYS)
    return _num((rets.mean() * TRADING_DAYS - rf) / dd) if dd else None


def max_drawdown(close: pd.Series) -> float | None:
    if len(close) < 2:
        return None
    wealth = close.sort_index() / close.sort_index().iloc[0]
    dd = wealth / wealth.cummax() - 1
    return _num(dd.min())


def beta(port_rets: pd.Series, bench_rets: pd.Series) -> float | None:
    joined = pd.concat([port_rets, bench_rets], axis=1, join="inner").dropna()
    if len(joined) < 30:
        return None
    cov = np.cov(joined.iloc[:, 0], joined.iloc[:, 1])
    var_b = cov[1, 1]
    return _num(cov[0, 1] / var_b) if var_b else None


def correlation_matrix(returns_df: pd.DataFrame) -> dict:
    if returns_df.shape[1] < 2 or len(returns_df) < 30:
        return {}
    corr = returns_df.corr()
    return {
        "symbols": list(corr.columns),
        "matrix": [[_num(v) for v in row] for row in corr.values],
    }


def summary(close: pd.Series, alpha: float | None = None) -> dict:
    """Full risk card for one return series."""
    alpha = alpha or settings.var_confidence
    rets = daily_returns(close).values
    ann_vol = _num(rets.std(ddof=1) * np.sqrt(TRADING_DAYS)) if rets.size > 1 else None
    ann_ret = _num(rets.mean() * TRADING_DAYS) if rets.size else None
    return {
        "n_obs": int(rets.size),
        "ann_return": ann_ret,
        "ann_volatility": ann_vol,
        "sharpe": sharpe(rets),
        "sortino": sortino(rets),
        "max_drawdown": max_drawdown(close),
        f"var_hist_{int(alpha*100)}": historical_var(rets, alpha),
        f"var_param_{int(alpha*100)}": parametric_var(rets, alpha),
        f"cvar_{int(alpha*100)}": cvar(rets, alpha),
    }


# ------------------------------------------------- extended stat pack ----

def skewness(rets: np.ndarray) -> float | None:
    if rets.size < 20:
        return None
    s = rets.std(ddof=1)
    return _num(((rets - rets.mean()) ** 3).mean() / s**3) if s else None


def kurtosis(rets: np.ndarray) -> float | None:
    """Excess kurtosis (0 = normal)."""
    if rets.size < 20:
        return None
    s = rets.std(ddof=1)
    return _num(((rets - rets.mean()) ** 4).mean() / s**4 - 3.0) if s else None


def cagr(close: pd.Series) -> float | None:
    close = close.sort_index()
    if len(close) < 20:
        return None
    years = max(len(close) / TRADING_DAYS, 1e-6)
    total = close.iloc[-1] / close.iloc[0]
    if total <= 0:
        return None
    return _num(total ** (1 / years) - 1)


def ewma_vol(rets: np.ndarray, lam: float = 0.94, annualize: bool = True) -> list[float]:
    """RiskMetrics EWMA volatility path (per observation)."""
    if rets.size < 5:
        return []
    var = rets.var(ddof=1)
    out = []
    for r in rets:
        var = lam * var + (1 - lam) * r * r
        out.append(math.sqrt(var) * (np.sqrt(TRADING_DAYS) if annualize else 1.0))
    return [_num(v) for v in out]


def rolling_vol(rets: pd.Series, window: int = 30, annualize: bool = True) -> pd.Series:
    if len(rets) < window:
        window = max(2, len(rets))
    rv = rets.rolling(window).std(ddof=1)
    if annualize:
        rv = rv * np.sqrt(TRADING_DAYS)
    return rv


def histogram(rets: np.ndarray, bins: int = 30) -> dict:
    """Return histogram of daily returns in percent."""
    if rets.size < 10:
        return {}
    pct = rets * 100
    lo, hi = np.quantile(pct, [0.005, 0.995])
    hist, edges = np.histogram(np.clip(pct, lo, hi), bins=bins)
    return {"edges": [_num(e) for e in edges], "counts": [int(c) for c in hist]}


def implied_return_capm(beta_vs_market: float | None, market_ann_return: float | None,
                        rf_annual: float | None = None) -> float | None:
    """CAPM implied (forward-looking) expected return: rf + beta*(mkt - rf)."""
    rf = settings.rf_annual if rf_annual is None else rf_annual
    if beta_vs_market is None or market_ann_return is None:
        return None
    return _num(rf + beta_vs_market * (market_ann_return - rf))


def series_to_points(idx: pd.Index, values: np.ndarray) -> list[dict]:
    """Downsample a (ts-indexed) series to <=160 points for charting."""
    n = len(values)
    if n == 0:
        return []
    stride = max(1, n // 160)
    sl = slice(None, None, stride)
    out = []
    for ts, v in zip(idx[sl], values[sl]):
        if v is None or (isinstance(v, float) and math.isnan(v)):
            continue
        out.append({"t": int(ts), "v": _num(v)})
    return out
