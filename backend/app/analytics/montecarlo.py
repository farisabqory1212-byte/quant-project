"""Monte Carlo simulation engine - 5 models, calibrated from history.

Models
------
- GBM        Geometric Brownian Motion            (mu, sigma from log returns)
- HESTON     Stochastic volatility                (kappa, theta, xi, rho from
             an AR(1) fit of the EWMA variance proxy; full-truncation Euler)
- MERTON     Jump-diffusion                       (jump intensity/size moments
             from the tail exceedances beyond 3 robust sigma)
- GARCH      GARCH(1,1) with normal innovations   (ML fit via a hand-rolled
             Nelder-Mead on (omega, alpha, beta) - scipy is deliberately not
             installed on Vercel: 225 MB function cap, see requirements.txt)
- OU         Ornstein-Uhlenbeck mean reversion    (exact AR(1) discrete fit)

All simulators share one contract:
    simulate(closes, model, n_paths, horizon_days, seed, antithetic) -> dict
with percentile bands (P5/P25/P50/P75/P95), a terminal-price histogram,
sample paths, VaR/CVaR on terminal returns and model calibration params.
"""
import math
from dataclasses import dataclass, field

import numpy as np

TRADING_DAYS = 252


def _clamp(v, lo, hi):
    return float(min(max(v, lo), hi))


def _log_returns(closes: np.ndarray) -> np.ndarray:
    px = np.asarray(closes, dtype=float)
    px = px[np.isfinite(px) & (px > 0)]
    if px.size < 10:
        raise ValueError("need >=10 closes to calibrate")
    lr = np.diff(np.log(px))
    lr = lr[np.isfinite(lr)]
    if lr.size < 8:
        raise ValueError("not enough finite log returns")
    return lr


# ---------------------------------------------------------------- GBM ----

def calibrate_gbm(lr: np.ndarray) -> dict:
    mu_d = float(lr.mean())
    sig_d = float(lr.std(ddof=1))
    return {
        "mu_annual": round(mu_d * TRADING_DAYS, 6),
        "sigma_annual": round(sig_d * math.sqrt(TRADING_DAYS), 6),
        "sigma_daily": round(sig_d, 6),
    }


def sim_gbm(s0: float, params: dict, horizon: int, rng: np.random.Generator,
            n_paths: int, antithetic: bool) -> np.ndarray:
    mu = params["mu_annual"] / TRADING_DAYS
    sig = params["sigma_annual"] / math.sqrt(TRADING_DAYS)
    n = n_paths // 2 if antithetic else n_paths
    z = rng.standard_normal((n, horizon))
    if antithetic:
        z = np.vstack([z, -z])[:n_paths]
    drift = mu - 0.5 * sig * sig
    log_paths = math.log(s0) + np.cumsum(drift + sig * z, axis=1)
    return np.hstack([np.full((n_paths, 1), s0), np.exp(log_paths)])


# ------------------------------------------------------------ MERTON ----

def calibrate_merton(lr: np.ndarray) -> dict:
    mu = float(lr.mean())
    # robust core sigma: MAD-based, so jumps do not inflate sigma
    med = float(np.median(lr))
    mad = float(np.median(np.abs(lr - med)))
    sig = _clamp(mad * 1.4826, 1e-5, 1.0)
    z = (lr - mu) / sig
    tail = lr[np.abs(z) > 3.0]
    lam_d = len(tail) / len(lr)
    if tail.size >= 2:
        j_mean = float(tail.mean())
        j_std = float(tail.std(ddof=1))
    else:
        j_mean, j_std = -0.02, 0.02
    return {
        "mu_annual": round(mu * TRADING_DAYS, 6),
        "sigma_annual": round(sig * math.sqrt(TRADING_DAYS), 6),
        "lambda_annual": round(_clamp(lam_d * TRADING_DAYS, 0.1, 250.0), 3),
        "jump_mean": round(_clamp(j_mean, -0.9, 0.9), 6),
        "jump_std": round(_clamp(j_std, 0.005, 0.5), 6),
        "n_jumps_detected": int(tail.size),
    }


def sim_merton(s0: float, params: dict, horizon: int, rng: np.random.Generator,
               n_paths: int, antithetic: bool) -> np.ndarray:
    mu = params["mu_annual"] / TRADING_DAYS
    sig = params["sigma_annual"] / math.sqrt(TRADING_DAYS)
    lam = params["lambda_annual"] / TRADING_DAYS
    m, s = params["jump_mean"], params["jump_std"]
    n = n_paths // 2 if antithetic else n_paths
    z = rng.standard_normal((n, horizon))
    if antithetic:
        z = np.vstack([z, -z])[:n_paths]
    jumps = (rng.random((n_paths, horizon)) < lam) * rng.normal(m, s, (n_paths, horizon))
    # compensate jump drift so jumps don't add free drift: -lam*(e^m-1) handled
    # via the standard martingale correction inside the drift term below.
    k = math.exp(m + 0.5 * s * s) - 1.0
    drift = mu - 0.5 * sig * sig - lam * k
    log_paths = math.log(s0) + np.cumsum(drift + sig * z + jumps, axis=1)
    return np.hstack([np.full((n_paths, 1), s0), np.exp(log_paths)])


# ------------------------------------------------------------ HESTON ----

def calibrate_heston(lr: np.ndarray) -> dict:
    """Method of moments on an EWMA variance proxy (alpha=0.94)."""
    alpha = 0.94
    var = np.zeros_like(lr)
    v0 = float(lr[: min(20, len(lr))].var(ddof=1))
    var[0] = max(v0, 1e-8)
    for t in range(1, len(lr)):
        var[t] = alpha * var[t - 1] + (1 - alpha) * lr[t] ** 2
    dv = np.diff(var)
    # AR(1): var_{t+1} = c + b * var_t  ->  kappa, theta
    x = var[:-1]
    y = var[1:]
    x_mean, y_mean = x.mean(), y.mean()
    denom = ((x - x_mean) ** 2).sum()
    b = float(((x - x_mean) * (y - y_mean)).sum() / denom) if denom > 0 else 0.97
    b = _clamp(b, 0.50, 0.998)
    c = y_mean - b * x_mean
    theta = max(c / (1 - b), 1e-8)
    kappa = -math.log(b)  # per day
    resid = y - (c + b * x)
    sig_eps = float(resid.std(ddof=1))
    # invert exact OU noise: sig_eps^2 = xi^2 (1 - e^{-2 kappa dt}) / (2 kappa)
    xi = sig_eps * math.sqrt(2 * kappa / (1 - b * b)) if kappa > 1e-9 else 1.0
    xi = _clamp(xi, 0.05, 5.0)
    # correlation of returns with variance innovations
    if len(lr) == len(var) and len(lr) > 30:
        rho = float(np.corrcoef(lr[1:], dv)[0, 1]) if dv.std() > 0 else -0.7
    else:
        rho = -0.7
    rho = _clamp(rho, -0.95, 0.0)
    return {
        "kappa_daily": round(kappa, 5),
        "theta_variance": round(theta, 8),
        "xi_vol_of_vol": round(xi, 4),
        "rho": round(rho, 3),
        "v0_variance": round(float(var[-1]), 8),
    }


def sim_heston(s0: float, params: dict, horizon: int, rng: np.random.Generator,
               n_paths: int, antithetic: bool) -> np.ndarray:
    """Full-truncation Euler (Lord et al.) on variance, exact log-Euler on price."""
    kappa = _clamp(params["kappa_daily"], 1e-4, 5.0)
    theta = max(params["theta_variance"], 1e-9)
    xi = max(params["xi_vol_of_vol"], 1e-4)
    rho = params["rho"]
    v = max(params.get("v0_variance") or theta, 1e-9)
    n = n_paths // 2 if antithetic else n_paths
    shape = (n, horizon)
    zv = rng.standard_normal(shape)
    if antithetic:
        zv = np.vstack([zv, -zv])[:n_paths]
    z1 = rng.standard_normal(shape)
    if antithetic:
        z1 = np.vstack([z1, -z1])[:n_paths]
    zs = rho * zv + math.sqrt(max(1 - rho * rho, 1e-6)) * z1

    log_paths = np.zeros((n_paths, horizon))
    vt = np.full(n_paths, v)
    for t in range(horizon):
        vp = np.maximum(vt, 0.0)
        log_paths[:, t] = -0.5 * vp + np.sqrt(vp) * zs[:, t]
        vt = np.maximum(
            vt + kappa * (theta - vp) + xi * np.sqrt(vp) * zv[:, t], 0.0
        )
    paths = s0 * np.exp(np.cumsum(log_paths, axis=1))
    return np.hstack([np.full((n_paths, 1), s0), paths])


# ------------------------------------------------------------ GARCH ----

def _nelder_mead(fn, x0, step, iters=300, tol=1e-7):
    """Minimal Nelder-Mead (no scipy). Works fine for 2-4 params."""
    x0 = np.asarray(x0, dtype=float)
    n = len(x0)
    simplex = np.vstack([x0] + [x0 + np.eye(n)[i] * step for i in range(n)])
    f = np.array([fn(p) for p in simplex])
    for _ in range(iters):
        order = np.argsort(f)
        simplex, f = simplex[order], f[order]
        if abs(f[-1] - f[0]) < tol:
            break
        centroid = simplex[:-1].mean(axis=0)
        xr = centroid + (centroid - simplex[-1])
        fr = fn(xr)
        if fr < f[0]:
            xe = centroid + 2 * (centroid - simplex[-1])
            fe = fn(xe)
            simplex[-1], f[-1] = (xe, fe) if fe < fr else (xr, fr)
        elif fr < f[-2]:
            simplex[-1], f[-1] = xr, fr
        else:
            xc = centroid + 0.5 * (simplex[-1] - centroid)
            fc = fn(xc)
            if fc < f[-1]:
                simplex[-1], f[-1] = xc, fc
            else:
                simplex[1:] = simplex[0] + 0.5 * (simplex[1:] - simplex[0])
                f[1:] = [fn(p) for p in simplex[1:]]
    order = np.argsort(f)
    return simplex[order[0]], f[order[0]]


def calibrate_garch(lr: np.ndarray) -> dict:
    """GARCH(1,1) MLE:  sigma2_t = w + a*e2_{t-1} + b*sigma2_{t-1}."""
    eps = lr - lr.mean()
    e2 = eps**2
    var0 = float(eps.var(ddof=1))
    n = len(eps)

    def filter(params):
        w, a, b = params
        if w <= 0 or a < 0 or b < 0 or a + b > 0.9995:
            return None, None
        sig2 = np.empty(n)
        sig2[0] = max(var0, 1e-10)
        for t in range(1, n):
            sig2[t] = w + a * e2[t - 1] + b * sig2[t - 1]
            if sig2[t] <= 0 or not math.isfinite(sig2[t]):
                return None, None
        ll = float(-0.5 * np.sum(np.log(2 * math.pi * sig2) + e2 / sig2))
        return ll, sig2

    def neg_ll(params):
        ll, _ = filter(params)
        return -ll if ll is not None else 1e12

    # grid seed: variance targeting reduces the search space
    lr_var = var0
    best_seed = None
    for a in (0.05, 0.10, 0.15):
        for b in (0.80, 0.85, 0.88):
            w = max(lr_var * (1 - a - b), 1e-10)
            s, f = _nelder_mead(neg_ll, np.array([w, a, b]), step=np.array([w * 0.5, 0.03, 0.03]), iters=180)
            if best_seed is None or f < best_seed[1]:
                best_seed = (s, f)
    (w, a, b), _ = best_seed
    w = max(w, 1e-12)
    a = _clamp(a, 0.0, 0.85)
    b = _clamp(b, 0.0, 0.999 - a)
    ll, sig2 = filter([w, a, b])
    persistence = a + b
    longrun = w / (1 - persistence) if persistence < 0.9995 else lr_var
    return {
        "omega": float(w),
        "alpha": round(a, 5),
        "beta": round(b, 5),
        "loglik": round(ll, 2),
        "persistence": round(persistence, 5),
        "longrun_variance": float(longrun),
        "sigma_last": round(math.sqrt(float(sig2[-1])), 6),
        "mu_daily": round(float(lr.mean()), 6),
    }


def sim_garch(s0: float, params: dict, horizon: int, rng: np.random.Generator,
              n_paths: int, antithetic: bool) -> np.ndarray:
    w, a, b = params["omega"], params["alpha"], params["beta"]
    mu = params["mu_daily"]
    n = n_paths // 2 if antithetic else n_paths
    z = rng.standard_normal((n, horizon))
    if antithetic:
        z = np.vstack([z, -z])[:n_paths]
    log_paths = np.zeros((n_paths, horizon))
    s2 = np.full(n_paths, params["sigma_last"] ** 2)
    for t in range(horizon):
        e = np.sqrt(s2) * z[:, t]
        log_paths[:, t] = mu + e
        s2 = np.maximum(w + a * e**2 + b * s2, 1e-12)
    paths = s0 * np.exp(np.cumsum(log_paths, axis=1))
    return np.hstack([np.full((n_paths, 1), s0), paths])


# ---------------------------------------------------------------- OU ----

def calibrate_ou(closes: np.ndarray) -> dict:
    """Exact discrete AR(1) fit of the log price (mean-reverting level)."""
    px = np.asarray(closes, dtype=float)
    px = px[np.isfinite(px) & (px > 0)]
    x = np.log(px)
    if x.size < 15:
        raise ValueError("need >=15 closes for OU")
    xt, xt1 = x[:-1], x[1:]
    xm = xt.mean()
    denom = ((xt - xm) ** 2).sum()
    b = float(((xt - xm) * (xt1 - xt1.mean())).sum() / denom) if denom > 0 else 0.99
    b = _clamp(b, 0.50, 0.995)
    c = float(xt1.mean() - b * xm)
    resid = xt1 - (c + b * xt)
    sig_eps = float(resid.std(ddof=1))
    kappa = -math.log(b)          # per day
    theta = c / (1 - b)
    sigma = sig_eps * math.sqrt(2 * kappa / (1 - b * b)) if kappa > 1e-9 else sig_eps
    r2 = 1.0 - (resid.var(ddof=1) / (xt1.var(ddof=1) or 1e-12))
    return {
        "kappa_daily": round(kappa, 5),
        "theta_log_level": round(float(theta), 5),
        "sigma_daily": round(_clamp(sigma, 1e-5, 1.0), 6),
        "theta_price": round(float(math.exp(theta)), 4),
        "half_life_days": round(math.log(2) / max(kappa, 1e-9), 1),
        "r_squared": round(_clamp(r2, -1.0, 1.0), 4),
    }


def sim_ou(s0: float, params: dict, horizon: int, rng: np.random.Generator,
           n_paths: int, antithetic: bool) -> np.ndarray:
    """Exact AR(1) recursion on log price."""
    b = math.exp(-_clamp(params["kappa_daily"], 1e-5, 5.0))
    theta = params["theta_log_level"]
    sig = max(params["sigma_daily"], 1e-6)
    n = n_paths // 2 if antithetic else n_paths
    z = rng.standard_normal((n, horizon))
    if antithetic:
        z = np.vstack([z, -z])[:n_paths]
    x = np.full((n_paths, horizon + 1), math.log(s0))
    eps_scale = sig * math.sqrt((1 - b * b) / (2 * max(-math.log(b), 1e-9)))
    for t in range(horizon):
        x[:, t + 1] = theta * (1 - b) + b * x[:, t] + eps_scale * z[:, t]
    return np.exp(x)


# ------------------------------------------------------------ driver ----

MODELS = ("GBM", "HESTON", "MERTON", "GARCH", "OU")


@dataclass
class SimResult:
    model: str
    params: dict
    bands: dict = field(default_factory=dict)      # {pct: [values]} aligned with steps
    steps: list = field(default_factory=list)      # day offsets
    terminal: dict = field(default_factory=dict)
    histogram: dict = field(default_factory=dict)  # {edges, counts}
    risk: dict = field(default_factory=dict)
    sample_paths: list = field(default_factory=list)
    n_paths: int = 0
    horizon_days: int = 0


def _bands(paths: np.ndarray, horizon: int, max_points: int = 90) -> tuple[dict, list]:
    stride = max(1, horizon // max_points)
    idx = list(range(0, horizon + 1, stride))
    if idx[-1] != horizon:
        idx.append(horizon)
    sub = paths[:, idx]
    pct = [5, 25, 50, 75, 95]
    bands = {str(p): [round(float(v), 4) for v in np.percentile(sub, p, axis=0)] for p in pct}
    return bands, idx


def simulate(closes, model: str, n_paths: int = 5000, horizon_days: int = 60,
             seed: int | None = 42, antithetic: bool = True,
             params_override: dict | None = None) -> dict:
    px = np.asarray(closes, dtype=float)
    px = px[np.isfinite(px) & (px > 0)]
    if px.size < 10:
        raise ValueError("need >=10 closes")
    s0 = float(px[-1])
    model = model.upper()
    if model not in MODELS:
        raise ValueError(f"model must be one of {MODELS}")
    n_paths = int(_clamp(n_paths, 200, 50000))
    horizon = int(_clamp(horizon_days, 5, 1260))
    seed = None if seed in (None, 0) else int(seed)
    rng = np.random.default_rng(seed)

    lr = _log_returns(px)
    if model == "GBM":
        params = calibrate_gbm(lr)
        paths = sim_gbm(s0, params, horizon, rng, n_paths, antithetic)
    elif model == "HESTON":
        params = calibrate_heston(lr)
        paths = sim_heston(s0, params, horizon, rng, n_paths, antithetic)
    elif model == "MERTON":
        params = calibrate_merton(lr)
        paths = sim_merton(s0, params, horizon, rng, n_paths, antithetic)
    elif model == "GARCH":
        params = calibrate_garch(lr)
        paths = sim_garch(s0, params, horizon, rng, n_paths, antithetic)
    else:
        params = calibrate_ou(px)
        paths = sim_ou(s0, params, horizon, rng, n_paths, antithetic)

    if params_override:
        params = {**params, **params_override}

    terminal = paths[:, -1]
    term_ret = terminal / s0 - 1.0

    bands, steps = _bands(paths, horizon)

    # terminal distribution histogram (30 bins, trimmed at P1/P99)
    lo, hi = np.percentile(terminal, [1, 99])
    hist, edges = np.histogram(np.clip(terminal, lo, hi), bins=30)
    histogram = {
        "edges": [round(float(e), 4) for e in edges],
        "counts": [int(c) for c in hist],
    }

    var95 = float(-np.quantile(term_ret, 0.05))
    cvar95 = float(-term_ret[term_ret <= np.quantile(term_ret, 0.05)].mean())

    # ~24 sample paths, downsampled to the band grid
    k = min(24, n_paths)
    sample = paths[rng.choice(n_paths, k, replace=False)][:, steps]

    result = SimResult(
        model=model,
        params=params,
        bands=bands,
        steps=steps,
        terminal={
            "mean": round(float(terminal.mean()), 4),
            "median": round(float(np.median(terminal)), 4),
            "std": round(float(terminal.std(ddof=1)), 4),
            "p5": round(float(np.percentile(terminal, 5)), 4),
            "p95": round(float(np.percentile(terminal, 95)), 4),
        },
        histogram=histogram,
        risk={
            "var_95_pct": round(var95 * 100, 3),
            "cvar_95_pct": round(cvar95 * 100, 3),
            "prob_profit_pct": round(float((term_ret > 0).mean() * 100), 2),
            "expected_return_pct": round(float(term_ret.mean() * 100), 3),
        },
        sample_paths=[[round(float(v), 4) for v in row] for row in sample],
        n_paths=n_paths,
        horizon_days=horizon,
    )
    d = result.__dict__.copy()
    d["seed"] = seed
    d["antithetic"] = bool(antithetic)
    return d
