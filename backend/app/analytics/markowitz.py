"""Markowitz portfolio optimization - efficient frontier, tangency & min-vol.

Projected-gradient on the probability simplex (exact Duchi projection):
scipy is not available on the Vercel function bundle (225 MB cap), and a
projected gradient with a Lipschitz step size converges well for the
long-only, fully-invested case used here.

Inputs are annualized moments: mu (vector) and covariance (matrix).
"""
import math

import numpy as np

TRADING_DAYS = 252


def _simplex_project(v: np.ndarray) -> np.ndarray:
    """Exact projection of v onto {w >= 0, sum(w) = 1} (Duchi et al. 2008)."""
    u = np.sort(v)[::-1]
    css = np.cumsum(u)
    j = np.arange(1, len(u) + 1)
    cond = u - (css - 1.0) / j > 0
    rho = j[cond][-1]
    theta = (css[rho - 1] - 1.0) / rho
    return np.maximum(v - theta, 0.0)


def _pgd_max(mu: np.ndarray, cov: np.ndarray, lam: float, iters: int = 350) -> np.ndarray:
    """max mu'w - lam * w'cov w  over the simplex (risk-aversion sweep).

    Sweeping lam traces the efficient frontier from the max-return corner
    (lam -> 0) to the min-vol corner (lam -> inf) without the convergence
    trouble of hard return-target penalties.
    """
    n = len(mu)
    lipschitz = max(2.0 * lam * float(np.linalg.eigvalsh(cov)[-1]), 1e-12)
    step = 1.0 / lipschitz
    w = np.full(n, 1.0 / n)
    for _ in range(iters):
        g = mu - 2.0 * lam * (cov @ w)
        w = _simplex_project(w + step * g)
    return w


def _pgd_min(cov: np.ndarray, linear: np.ndarray | None, quad_penalty: float,
             target_return: float = 0.0, iters: int = 400) -> np.ndarray:
    """min w' cov w + quad_penalty*(linear'w - target_return)^2 over the simplex."""
    n = len(cov)
    lipschitz = 2.0 * float(np.linalg.eigvalsh(cov)[-1])
    if linear is not None and quad_penalty:
        lipschitz += 2.0 * quad_penalty * float((linear**2).max() or 1.0)
    step = 1.0 / max(lipschitz, 1e-12)
    w = np.full(n, 1.0 / n)
    for _ in range(iters):
        g = 2.0 * cov @ w
        if linear is not None:
            g = g + 2.0 * quad_penalty * (float(linear @ w) - target_return) * linear
        w = _simplex_project(w - step * g)
    return w


def portfolio_stats(w: np.ndarray, mu: np.ndarray, cov: np.ndarray, rf: float) -> dict:
    ret = float(w @ mu)
    risk = float(math.sqrt(max(w @ cov @ w, 0.0)))
    sharpe = (ret - rf) / risk if risk > 1e-9 else None
    return {
        "return_pct": round(ret * 100, 3),
        "risk_pct": round(risk * 100, 3),
        "sharpe": round(sharpe, 4) if sharpe is not None else None,
    }


def optimize(returns_df, rf: float = 0.04, n_points: int = 24,
             weights_order: list[str] | None = None) -> dict:
    """returns_df: pandas DataFrame of daily returns (columns = symbols)."""
    import pandas as pd  # local import keeps module import light

    if not isinstance(returns_df, pd.DataFrame) or returns_df.shape[1] < 2 or len(returns_df) < 30:
        raise ValueError("need >=2 symbols and >=30 aligned return rows")

    symbols = weights_order or list(returns_df.columns)
    rets = returns_df[symbols].dropna()
    if len(rets) < 30:
        raise ValueError("not enough overlapping history")

    mu = rets.mean().values * TRADING_DAYS
    cov = rets.cov().values * TRADING_DAYS
    cov = (cov + cov.T) / 2.0
    n = len(symbols)
    rf = float(rf)

    # --- min-vol portfolio
    w_minvol = _pgd_min(cov, None, 0.0)

    # --- efficient frontier: risk-aversion sweep (robust, monotone hull)
    frontier: list[dict] = []
    best_sharpe = (-1e9, None)
    seen = set()
    for lam in np.logspace(-3, 5, n_points * 2):
        w = _pgd_max(mu, cov, float(lam))
        st = portfolio_stats(w, mu, cov, rf)
        key = tuple(np.round(w, 3))
        if key in seen:
            continue
        seen.add(key)
        frontier.append({"weights": [round(float(x), 4) for x in w], **st})
        if st["sharpe"] is not None and st["sharpe"] > best_sharpe[0]:
            best_sharpe = (st["sharpe"], w)
    frontier.sort(key=lambda p: p["risk_pct"])

    w_tan = best_sharpe[1] if best_sharpe[1] is not None else w_minvol
    st_tan = portfolio_stats(w_tan, mu, cov, rf)
    st_minvol = portfolio_stats(w_minvol, mu, cov, rf)

    w_eq = np.full(n, 1.0 / n)
    st_eq = portfolio_stats(w_eq, mu, cov, rf)

    def pack(w: np.ndarray) -> dict:
        return {s: round(float(x), 4) for s, x in zip(symbols, w) if x > 1e-4}

    return {
        "symbols": symbols,
        "rf": rf,
        "expected_returns": {s: round(float(m) * 100, 3) for s, m in zip(symbols, mu)},
        "vols": {s: round(float(math.sqrt(cov[i, i])) * 100, 3) for i, s in enumerate(symbols)},
        "max_sharpe": {"weights": pack(w_tan), **st_tan},
        "min_vol": {"weights": pack(w_minvol), **st_minvol},
        "equal_weight": {"weights": {s: round(1.0 / n, 4) for s in symbols}, **st_eq},
        "frontier": frontier[-60:],
        "n_obs": int(len(rets)),
    }
