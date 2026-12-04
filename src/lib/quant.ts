/** Client-side options math - mirrors backend/app/analytics/options.py.
 *  Used by the Greeks calculator for instant, offline evaluation. */

const SQRT_2PI = Math.sqrt(2 * Math.PI);

export const cdf = (x: number): number => 0.5 * (1 + erf(x / Math.SQRT2));

/** Abramowitz-Stegun erf approximation (|eps| < 1.5e-7). */
export function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-ax * ax);
  return sign * y;
}

const pdf = (x: number) => Math.exp(-0.5 * x * x) / SQRT_2PI;

export interface Greeks {
  price: number;
  delta: number;
  gamma: number;
  theta: number;   // per calendar day
  vega: number;    // per 1 vol point
  rho: number;     // per 1 rate point
}

export function bsm(
  S: number, K: number, T: number, r: number, sigma: number,
  kind: "call" | "put" = "call",
): Greeks {
  if (S <= 0 || K <= 0 || sigma <= 0 || T <= 0) {
    const intrinsic = kind === "call" ? Math.max(S - K, 0) : Math.max(K - S, 0);
    return { price: intrinsic, delta: 0, gamma: 0, theta: 0, vega: 0, rho: 0 };
  }
  const srt = sigma * Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r + 0.5 * sigma * sigma) * T) / srt;
  const d2 = d1 - srt;
  const disc = Math.exp(-r * T);
  let price: number, delta: number, theta: number, rho: number;
  if (kind === "call") {
    price = S * cdf(d1) - K * disc * cdf(d2);
    delta = cdf(d1);
    theta = (-S * pdf(d1) * sigma) / (2 * Math.sqrt(T)) - r * K * disc * cdf(d2);
    rho = K * T * disc * cdf(d2);
  } else {
    price = K * disc * cdf(-d2) - S * cdf(-d1);
    delta = cdf(d1) - 1;
    theta = (-S * pdf(d1) * sigma) / (2 * Math.sqrt(T)) + r * K * disc * cdf(-d2);
    rho = -K * T * disc * cdf(-d2);
  }
  const gamma = pdf(d1) / (S * srt);
  const vega = (S * pdf(d1) * Math.sqrt(T)) / 100;
  return {
    price,
    delta,
    gamma,
    theta: theta / 365,
    vega,
    rho: rho / 100,
  };
}

/** CRR binomial tree - American early exercise aware. */
export function binomial(
  S: number, K: number, T: number, r: number, sigma: number,
  kind: "call" | "put" = "call", american = true, steps = 200,
): number {
  if (S <= 0 || K <= 0 || sigma <= 0 || T <= 0) {
    return kind === "call" ? Math.max(S - K, 0) : Math.max(K - S, 0);
  }
  const dt = T / steps;
  const u = Math.exp(sigma * Math.sqrt(dt));
  const d = 1 / u;
  const p = Math.min(Math.max((Math.exp(r * dt) - d) / (u - d), 0), 1);
  const disc = Math.exp(-r * dt);
  const vals = new Float64Array(steps + 1);
  for (let j = 0; j <= steps; j++) {
    const st = S * Math.pow(u, steps - j) * Math.pow(d, j);
    vals[j] = kind === "call" ? Math.max(st - K, 0) : Math.max(K - st, 0);
  }
  for (let i = steps - 1; i >= 0; i--) {
    for (let j = 0; j <= i; j++) {
      let v = disc * (p * vals[j] + (1 - p) * vals[j + 1]);
      if (american) {
        const st = S * Math.pow(u, i - j) * Math.pow(d, j);
        const intrinsic = kind === "call" ? st - K : K - st;
        if (intrinsic > v) v = intrinsic;
      }
      vals[j] = v;
    }
  }
  return vals[0];
}

/** Bisection implied-vol solver (mirrors backend). */
export function impliedVol(
  price: number, S: number, K: number, T: number, r: number,
  kind: "call" | "put" = "call",
): number | null {
  let lo = 1e-4, hi = 5.0;
  const pLo = bsm(S, K, T, r, lo, kind).price;
  const pHi = bsm(S, K, T, r, hi, kind).price;
  if (price < pLo || price > pHi) return null;
  for (let i = 0; i < 60; i++) {
    const mid = 0.5 * (lo + hi);
    const pm = bsm(S, K, T, r, mid, kind).price;
    if (Math.abs(pm - price) < 1e-5) return mid;
    if (pm < price) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}
