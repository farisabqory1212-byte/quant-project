import { useCallback, useEffect, useRef, useState } from "react";
import { useTerminal } from "../store/terminal";
import * as api from "../api/client";
import { fanChart, histogram as histogramSvg } from "../lib/charts";
import { downloadCsv, exportPdf } from "../lib/export";
import { fmtNum, fmtPct } from "../lib/format";

interface SimResp {
  model: string;
  params: Record<string, number>;
  bands: Record<string, number[]>;
  steps: number[];
  terminal: { mean: number; median: number; std: number; p5: number; p95: number };
  histogram: { edges: number[]; counts: number[] };
  risk: { var_95_pct: number; cvar_95_pct: number; prob_profit_pct: number; expected_return_pct: number };
  sample_paths: number[][];
  n_paths: number;
  horizon_days: number;
  seed: number | null;
  antithetic: boolean;
}

const MODELS = [
  { id: "GBM", label: "GBM", desc: "Geometric Brownian Motion" },
  { id: "HESTON", label: "HESTON", desc: "Stochastic Volatility" },
  { id: "MERTON", label: "MERTON", desc: "Jump-Diffusion" },
  { id: "GARCH", label: "GARCH(1,1)", desc: "Volatility clustering (MLE)" },
  { id: "OU", label: "OU", desc: "Ornstein-Uhlenbeck mean reversion" },
] as const;

const HORIZONS = [30, 60, 90, 126, 252];

const PARAM_LABELS: Record<string, string> = {
  mu_annual: "μ (annual drift)",
  sigma_annual: "σ (annual vol)",
  sigma_daily: "σ daily",
  kappa_daily: "κ (mean reversion /d)",
  theta_variance: "θ (long-run var)",
  xi_vol_of_vol: "ξ (vol of vol)",
  rho: "ρ (corr)",
  v0_variance: "v₀ (spot var)",
  lambda_annual: "λ (jump intensity /yr)",
  jump_mean: "jump μ",
  jump_std: "jump σ",
  n_jumps_detected: "jumps detected",
  omega: "ω",
  alpha: "α",
  beta: "β",
  persistence: "α+β",
  loglik: "log-likelihood",
  longrun_variance: "long-run var",
  sigma_last: "σ last",
  mu_daily: "μ daily",
  theta_log_level: "θ (log level)",
  theta_price: "θ (price)",
  half_life_days: "half-life (d)",
  r_squared: "R²",
};

/** SIM — multi-model Monte Carlo with calibration from historical data. */
export default function SimPanel() {
  const symbol = useTerminal((s) => s.symbol);
  const [model, setModel] = useState<(typeof MODELS)[number]["id"]>("GBM");
  const [nPaths, setNPaths] = useState(5000);
  const [horizon, setHorizon] = useState(60);
  const [seed, setSeed] = useState(42);
  const [antithetic, setAntithetic] = useState(true);
  const [data, setData] = useState<SimResp | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fanRef = useRef<SVGSVGElement>(null);
  const histRef = useRef<SVGSVGElement>(null);

  const run = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<SimResp>("/analytics/simulate", {
        symbol,
        range: "1Y",
        model,
        n_paths: nPaths,
        horizon_days: horizon,
        seed,
        antithetic,
      });
      setData(r.data);
    } catch (e) {
      setError((e as Error).message);
      setData(null);
    } finally {
      setBusy(false);
    }
  }, [symbol, model, nPaths, horizon, seed, antithetic]);

  // auto-run on model/symbol change
  useEffect(() => {
    run();
  }, [run]);

  // charts
  useEffect(() => {
    if (!data || !fanRef.current) return;
    fanChart(
      fanRef.current,
      data.steps,
      {
        p5: data.bands["5"] ?? [],
        p25: data.bands["25"] ?? [],
        p50: data.bands["50"] ?? [],
        p75: data.bands["75"] ?? [],
        p95: data.bands["95"] ?? [],
      },
      {},
    );
  }, [data]);

  useEffect(() => {
    if (!data || !histRef.current) return;
    histogramSvg(histRef.current, data.histogram.edges, data.histogram.counts, {
      marker: data.terminal.p5, // P5 of terminal = the 95% VaR quantile
      xlabel: "terminal price distribution",
    });
  }, [data]);

  const exportSimCsv = () => {
    if (!data) return;
    downloadCsv(
      `sim-${symbol}-${data.model}-${data.horizon_days}d.csv`,
      ["step", "P5", "P25", "P50", "P75", "P95"],
      data.steps.map((s, i) => [
        s,
        data.bands["5"]?.[i] ?? null,
        data.bands["25"]?.[i] ?? null,
        data.bands["50"]?.[i] ?? null,
        data.bands["75"]?.[i] ?? null,
        data.bands["95"]?.[i] ?? null,
      ]),
    );
  };

  const exportSimPdf = async () => {
    if (!data) return;
    await exportPdf(
      `sim-${symbol}-${data.model}.pdf`,
      {
        title: `Monte Carlo — ${symbol} · ${data.model}`,
        subtitle: `${data.n_paths} paths · ${data.horizon_days}d horizon · seed ${data.seed ?? "random"} · antithetic ${data.antithetic ? "ON" : "OFF"}`,
      },
      [
        {
          title: "Calibrated parameters",
          header: ["param", "value"],
          rows: Object.entries(data.params).map(([k, v]) => [k, typeof v === "number" ? v.toFixed(6) : v]),
        },
        {
          title: "Horizon risk",
          header: ["metric", "value"],
          rows: [
            ["VaR 95% (horizon)", `${data.risk.var_95_pct}%`],
            ["CVaR 95% (horizon)", `${data.risk.cvar_95_pct}%`],
            ["P(profit)", `${data.risk.prob_profit_pct}%`],
            ["E[return]", `${data.risk.expected_return_pct}%`],
            ["Terminal median", String(data.terminal.median)],
            ["Terminal P5-P95", `${data.terminal.p5} - ${data.terminal.p95}`],
          ],
        },
      ],
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="flex items-baseline gap-3 border-b border-obsidian-line px-2 py-1.5">
        <span className="text-sm font-semibold text-amber">SIM</span>
        <span className="text-2xs uppercase text-ink-low">
          Monte Carlo · {symbol} · calibrated on 1Y daily closes · NumPy engine
        </span>
        <div className="ml-auto flex gap-1">
          <button onClick={exportSimCsv} disabled={!data} className="border border-obsidian-line px-1.5 py-0.5 text-2xs text-ink-low hover:text-term disabled:opacity-40">CSV</button>
          <button onClick={exportSimPdf} disabled={!data} className="border border-obsidian-line px-1.5 py-0.5 text-2xs text-ink-low hover:text-term disabled:opacity-40">PDF</button>
        </div>
      </div>

      {/* controls */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-obsidian-line bg-obsidian-elev/40 px-2 py-1.5">
        <div className="flex items-center gap-1">
          {MODELS.map((m) => (
            <button
              key={m.id}
              onClick={() => setModel(m.id)}
              title={m.desc}
              className={`border px-1.5 py-0.5 text-2xs ${
                model === m.id
                  ? "border-amber-dim bg-amber-dim/10 text-amber"
                  : "border-obsidian-line text-ink-low hover:text-ink-mid"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1 text-2xs text-ink-low">
          PATHS
          <select value={nPaths} onChange={(e) => setNPaths(+e.target.value)}
            className="border border-obsidian-line bg-obsidian px-1 py-0.5 text-2xs text-ink-hi outline-none">
            {[1000, 5000, 10000, 20000, 50000].map((v) => <option key={v} value={v}>{v.toLocaleString()}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1 text-2xs text-ink-low">
          HORIZON
          <select value={horizon} onChange={(e) => setHorizon(+e.target.value)}
            className="border border-obsidian-line bg-obsidian px-1 py-0.5 text-2xs text-ink-hi outline-none">
            {HORIZONS.map((v) => <option key={v} value={v}>{v}d</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1 text-2xs text-ink-low">
          SEED
          <input value={seed} onChange={(e) => setSeed(+e.target.value || 0)}
            className="num w-12 border border-obsidian-line bg-obsidian px-1 py-0.5 text-2xs text-ink-hi outline-none" />
        </label>
        <button
          onClick={() => setAntithetic((v) => !v)}
          className={`border px-1.5 py-0.5 text-2xs ${
            antithetic ? "border-up/50 bg-up/10 text-up" : "border-obsidian-line text-ink-low"
          }`}
          title="Antithetic variates: variance reduction by mirroring normals"
        >
          ANTITHETIC {antithetic ? "ON" : "OFF"}
        </button>
        <button onClick={run} disabled={busy}
          className="border border-amber-dim bg-amber-dim/10 px-2 py-0.5 text-2xs uppercase text-amber hover:bg-amber-dim/20 disabled:opacity-40">
          {busy ? "CALIBRATING…" : "RUN"}
        </button>
        {data && !busy && (
          <span className="text-2xs text-ink-low">
            {data.n_paths.toLocaleString()} paths · seed {data.seed ?? "random"}
          </span>
        )}
      </div>

      {error && <div className="border-b border-down/30 bg-down/10 px-2 py-1 text-xs text-down">SIM ERROR: {error}</div>}
      {busy && !data && <div className="px-2 py-2 text-xs text-amber">CALIBRATING {model} ON {symbol}…</div>}

      {data && (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-0 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          {/* left: fan chart + histogram */}
          <div className="flex min-h-0 flex-col border-r border-obsidian-line">
            <div className="px-2 pt-1 text-2xs uppercase tracking-widest text-ink-low">
              Fan chart — P5-P95 shaded · P25-P75 darker · median (amber)
            </div>
            <svg ref={fanRef} className="min-h-[220px] flex-[3]" />
            <div className="px-2 pt-1 text-2xs uppercase tracking-widest text-ink-low">
              Terminal distribution · {data.horizon_days}d
            </div>
            <svg ref={histRef} className="min-h-[150px] flex-[2]" />
          </div>

          {/* right: params + risk */}
          <div className="flex min-h-0 flex-col overflow-auto">
            <div className="grid grid-cols-2 border-b border-l border-obsidian-soft">
              <Metric label="VaR 95% (horizon)" value={fmtPct(-data.risk.var_95_pct)} cls="text-down" />
              <Metric label="CVaR 95%" value={fmtPct(-data.risk.cvar_95_pct)} cls="text-down" />
              <Metric label="P(profit)" value={fmtPct(data.risk.prob_profit_pct)} cls="text-up" />
              <Metric label="E[return]" value={fmtPct(data.risk.expected_return_pct)} />
              <Metric label="Terminal P5" value={fmtNum(data.terminal.p5)} />
              <Metric label="Terminal P95" value={fmtNum(data.terminal.p95)} />
              <Metric label="Median" value={fmtNum(data.terminal.median)} />
              <Metric label="Std" value={fmtNum(data.terminal.std)} />
            </div>
            <div className="border-b border-obsidian-line px-2 py-1 text-2xs uppercase tracking-widest text-ink-low">
              Calibrated parameters — {data.model}
            </div>
            <table className="w-full">
              <tbody>
                {Object.entries(data.params).map(([k, v]) => (
                  <tr key={k} className="border-t border-obsidian-soft">
                    <td className="px-2 py-0.5 text-2xs text-ink-low">{PARAM_LABELS[k] ?? k}</td>
                    <td className="num px-2 py-0.5 text-right text-xs text-ink-hi">
                      {typeof v === "number" ? v.toPrecision(6).replace(/\.?0+$/, "") : String(v)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-2 py-1 text-2xs text-ink-low">
              Params are estimated from {symbol} daily log returns ({model === "GARCH" ? "MLE, Nelder-Mead" : model === "OU" ? "exact AR(1) fit" : "method of moments"}); simulations use NumPy generators, antithetic variates halve the effective path cost.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, cls = "text-ink-hi" }: { label: string; value: string; cls?: string }) {
  return (
    <div className="border-b border-r border-obsidian-soft px-2 py-1.5">
      <div className="text-2xs uppercase tracking-wider text-ink-low">{label}</div>
      <div className={`num text-sm ${cls}`}>{value}</div>
    </div>
  );
}
