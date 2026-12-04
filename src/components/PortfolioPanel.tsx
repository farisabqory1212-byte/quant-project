import { useEffect, useRef, useState } from "react";
import { useApi } from "../hooks/useApi";
import { useTerminal } from "../store/terminal";
import * as api from "../api/client";
import { corrColor } from "../lib/charts";
import { downloadCsv, exportPdf } from "../lib/export";
import { chgClass, fmtNum, fmtPct } from "../lib/format";

interface Position {
  id: number;
  symbol: string;
  qty: number;
  entry_price: number;
  last: number | null;
  value: number;
  weight: number;
  pnl: number;
  pnl_pct: number | null;
}

interface RiskResp {
  positions: Position[];
  weights: Record<string, number>;
  metrics: Record<string, number | null>;
  correlation: { symbols: string[]; matrix: (number | null)[][] };
  confidence?: number;
  note?: string;
}

interface OptResp {
  symbols: string[];
  rf: number;
  expected_returns: Record<string, number>;
  vols: Record<string, number>;
  max_sharpe: { weights: Record<string, number>; return_pct: number; risk_pct: number; sharpe: number | null };
  min_vol: { weights: Record<string, number>; return_pct: number; risk_pct: number; sharpe: number | null };
  equal_weight: { weights: Record<string, number>; return_pct: number; risk_pct: number; sharpe: number | null };
  frontier: { weights: number[]; return_pct: number; risk_pct: number; sharpe: number | null }[];
  n_obs: number;
}

function MetricCard({ label, value, cls = "text-ink-hi" }: { label: string; value: string; cls?: string }) {
  return (
    <div className="border-b border-r border-obsidian-soft px-2 py-1.5">
      <div className="text-2xs uppercase tracking-wider text-ink-low">{label}</div>
      <div className={`num text-sm ${cls}`}>{value}</div>
    </div>
  );
}

/** PORT — positions, P&L, VaR/Sharpe/drawdown, correlation, Markowitz frontier. */
export default function PortfolioPanel() {
  const { data, error, loading, refresh } = useApi<RiskResp>("/portfolio/risk", 30000);
  const [sym, setSym] = useState("");
  const [qty, setQty] = useState("");
  const [px, setPx] = useState("");
  const loadWatchlist = useTerminal((s) => s.loadWatchlist);
  const watchlist = useTerminal((s) => s.watchlist);

  const baseSymbols = data?.positions.length
    ? [...new Set(data.positions.map((p) => p.symbol))].slice(0, 10)
    : watchlist.slice(0, 8);
  const optEnabled = baseSymbols.length >= 2;
  const opt = useApi<OptResp>(
    optEnabled ? `/analytics/optimize?symbols=${baseSymbols.join(",")}&range=1Y` : null,
  );
  const frontierRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!opt.data || !frontierRef.current) return;
    const el = frontierRef.current;
    const W = el.clientWidth || 420;
    const H = Math.max(200, el.clientHeight || 200);
    el.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const pts = opt.data.frontier.filter((p) => isFinite(p.risk_pct) && isFinite(p.return_pct));
    if (pts.length < 2) return;
    const M = { l: 40, r: 10, t: 10, b: 20 };
    const x0 = Math.min(...pts.map((p) => p.risk_pct)) * 0.95;
    const x1 = Math.max(...pts.map((p) => p.risk_pct)) * 1.03;
    const y0 = Math.min(...pts.map((p) => p.return_pct)) * 0.98;
    const y1 = Math.max(...pts.map((p) => p.return_pct)) * 1.05;
    const X = (v: number) => M.l + ((v - x0) / Math.max(x1 - x0, 1e-9)) * (W - M.l - M.r);
    const Y = (v: number) => M.t + (1 - (v - y0) / Math.max(y1 - y0, 1e-9)) * (H - M.t - M.b);
    let html = "";
    for (let g = 0; g <= 3; g++) {
      const gy = M.t + (g / 3) * (H - M.t - M.b);
      const val = y1 - (g / 3) * (y1 - y0);
      html += `<line x1="${M.l}" x2="${W - M.r}" y1="${gy}" y2="${gy}" stroke="#141821"/>`;
      html += `<text x="${M.l - 4}" y="${gy + 3}" text-anchor="end" font-size="8" fill="#5c667a">${val.toFixed(1)}%</text>`;
    }
    html += `<polyline points="${pts.map((p) => `${X(p.risk_pct).toFixed(1)},${Y(p.return_pct).toFixed(1)}`).join(" ")}" fill="none" stroke="#35d6e6" stroke-width="1.4"/>`;
    // sharpe-optimal marker
    const ms = opt.data.max_sharpe;
    html += `<circle cx="${X(ms.risk_pct)}" cy="${Y(ms.return_pct)}" r="4" fill="#ffb300"/>`;
    html += `<text x="${X(ms.risk_pct) + 6}" y="${Y(ms.return_pct) - 4}" font-size="9" fill="#ffb300">max Sharpe ${ms.sharpe?.toFixed(2) ?? ""}</text>`;
    // individual assets
    for (const s of opt.data.symbols) {
      const r = opt.data.vols[s];
      const m = opt.data.expected_returns[s];
      if (r == null || m == null) continue;
      if (r < x0 || r > x1 || m < y0 || m > y1) continue;
      html += `<circle cx="${X(r)}" cy="${Y(m)}" r="2.4" fill="#ff3b30"/><text x="${X(r) + 4}" y="${Y(m) + 3}" font-size="8" fill="#9aa3b2">${s}</text>`;
    }
    html += `<text x="${W / 2}" y="${H - 4}" text-anchor="middle" font-size="9" fill="#5c667a">risk σ %</text>`;
    el.innerHTML = html;
  }, [opt.data]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const s = sym.trim().toUpperCase();
    if (!s || !qty || !px) return;
    try {
      await api.post("/portfolio/positions", { symbol: s, qty: parseFloat(qty), entry_price: parseFloat(px) });
      setSym("");
      setQty("");
      setPx("");
      await refresh(true);
      loadWatchlist();
    } catch {
      /* surfaced by refresh error state */
    }
  };

  const del = async (s: string) => {
    try {
      await api.del(`/portfolio/positions/${s}`);
      await refresh(true);
    } catch {
      /* noop */
    }
  };

  const exportPositions = () => {
    if (!data) return;
    downloadCsv(
      `portfolio-${new Date().toISOString().slice(0, 10)}.csv`,
      ["symbol", "qty", "entry", "last", "value", "weight%", "pnl", "pnl%"],
      data.positions.map((p) => [p.symbol, p.qty, p.entry_price, p.last, p.value, +(p.weight * 100).toFixed(2), p.pnl, p.pnl_pct]),
    );
  };

  const exportOptCsv = () => {
    if (!opt.data) return;
    downloadCsv(
      `markowitz-${opt.data.symbols.length}assets.csv`,
      ["scheme", "asset", "weight", "return_pct", "risk_pct", "sharpe"],
      ([
        ["max_sharpe", opt.data.max_sharpe],
        ["min_vol", opt.data.min_vol],
        ["equal", opt.data.equal_weight],
      ] as const).flatMap(([scheme, block]) =>
        Object.entries(block.weights).map(([a, w]) => [
          scheme, a, w, block.return_pct, block.risk_pct, block.sharpe,
        ]),
      ),
    );
  };

  const exportPdfAll = async () => {
    if (!data || !opt.data) return;
    await exportPdf(
      `portfolio-report.pdf`,
      { title: "Portfolio risk + Markowitz", subtitle: `rf ${(opt.data.rf * 100).toFixed(2)}% · ${opt.data.n_obs} obs · quant terminal` },
      [
        { title: "Positions", header: ["symbol", "qty", "entry", "last", "value", "weight%", "pnl%"],
          rows: data.positions.map((p) => [p.symbol, p.qty, p.entry_price, p.last, p.value, +(p.weight * 100).toFixed(2), p.pnl_pct]) },
        { title: "Optimization", header: ["scheme", "weights", "return%", "risk%", "sharpe"],
          rows: ([
            ["max Sharpe", opt.data.max_sharpe], ["min vol", opt.data.min_vol], ["equal", opt.data.equal_weight],
          ] as const).map(([n, b]) => [
            n,
            Object.entries(b.weights).map(([k, v]) => `${k}:${(v * 100).toFixed(0)}%`).join(" "),
            b.return_pct, b.risk_pct, b.sharpe,
          ]) },
      ],
    );
  };

  if (loading && !data) return <div className="p-2 text-xs text-amber">LOADING PORT…</div>;
  if (error) return <div className="p-2 text-xs text-down">PORT ERROR: {error}</div>;
  if (!data) return null;

  const m = data.metrics ?? {};
  const conf = 95; // backend metrics use 95% by default; set VAR_CONFIDENCE to change

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="flex items-baseline gap-3 border-b border-obsidian-line px-2 py-1.5">
        <span className="text-sm font-semibold text-amber">PORT</span>
        <span className="text-2xs uppercase text-ink-low">Portfolio Risk · VaR · Sharpe · Correlation · Markowitz</span>
        <div className="ml-auto flex gap-1">
          <button onClick={exportPositions} className="border border-obsidian-line px-1.5 py-0.5 text-2xs text-ink-low hover:text-term">CSV</button>
          {opt.data && (
            <>
              <button onClick={exportOptCsv} className="border border-obsidian-line px-1.5 py-0.5 text-2xs text-ink-low hover:text-term">MVO CSV</button>
              <button onClick={exportPdfAll} className="border border-obsidian-line px-1.5 py-0.5 text-2xs text-ink-low hover:text-term">PDF</button>
            </>
          )}
        </div>
      </div>

      {/* add position */}
      <form onSubmit={submit} className="flex items-center gap-2 border-b border-obsidian-line bg-obsidian-elev/40 px-2 py-1.5">
        <span className="text-2xs uppercase text-ink-low">ADD</span>
        <input value={sym} onChange={(e) => setSym(e.target.value)} placeholder="SYM" spellCheck={false}
          className="num w-20 border border-obsidian-line bg-obsidian px-1.5 py-0.5 text-xs uppercase text-ink-hi outline-none focus:border-term/60" />
        <input value={qty} onChange={(e) => setQty(e.target.value)} placeholder="QTY" spellCheck={false}
          className="num w-20 border border-obsidian-line bg-obsidian px-1.5 py-0.5 text-xs text-ink-hi outline-none focus:border-term/60" />
        <input value={px} onChange={(e) => setPx(e.target.value)} placeholder="ENTRY PX" spellCheck={false}
          className="num w-24 border border-obsidian-line bg-obsidian px-1.5 py-0.5 text-xs text-ink-hi outline-none focus:border-term/60" />
        <button type="submit" className="border border-amber-dim bg-amber-dim/10 px-2 py-0.5 text-2xs uppercase text-amber hover:bg-amber-dim/20">
          ADD — or use: PORT ADD AAPL 100 190
        </button>
      </form>

      {!data.positions.length ? (
        <div className="px-2 py-2 text-xs text-ink-low">
          No positions — Markowitz runs on the first watchlist symbols. Add via the form or type{" "}
          <span className="num text-amber">PORT ADD BBCA.JK 100 8700</span> in the command bar.
        </div>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="text-2xs uppercase text-ink-low">
              <th className="px-2 py-1 text-left font-normal">Symbol</th>
              <th className="px-2 py-1 text-right font-normal">Qty</th>
              <th className="px-2 py-1 text-right font-normal">Entry</th>
              <th className="px-2 py-1 text-right font-normal">Last</th>
              <th className="px-2 py-1 text-right font-normal">Value</th>
              <th className="px-2 py-1 text-right font-normal">Weight</th>
              <th className="px-2 py-1 text-right font-normal">P&L</th>
              <th className="px-2 py-1 text-right font-normal">P&L %</th>
              <th className="px-2 py-1" />
            </tr>
          </thead>
          <tbody>
            {data.positions.map((p) => (
              <tr key={p.id} className="border-t border-obsidian-soft text-xs hover:bg-obsidian-elev/60">
                <td className="px-2 py-1 text-term">{p.symbol}</td>
                <td className="num px-2 py-1 text-right text-ink-hi">{fmtNum(p.qty, 0)}</td>
                <td className="num px-2 py-1 text-right text-ink-mid">{fmtNum(p.entry_price)}</td>
                <td className="num px-2 py-1 text-right text-ink-hi">{fmtNum(p.last)}</td>
                <td className="num px-2 py-1 text-right text-ink-hi">{fmtNum(p.value)}</td>
                <td className="num px-2 py-1 text-right text-amber">{fmtPct(p.weight * 100, 1)}</td>
                <td className={`num px-2 py-1 text-right ${chgClass(p.pnl)}`}>{fmtNum(p.pnl)}</td>
                <td className={`num px-2 py-1 text-right ${chgClass(p.pnl_pct)}`}>{fmtPct(p.pnl_pct)}</td>
                <td className="px-1 py-1 text-right">
                  <button onClick={() => del(p.symbol)} className="text-ink-low hover:text-down" title={`PORT DEL ${p.symbol}`}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {/* metrics */}
      <div className="mt-2 grid grid-cols-3 lg:grid-cols-6 border-t border-l border-obsidian-soft">
        <MetricCard label="Ann Return" value={fmtPct(m.ann_return != null ? m.ann_return * 100 : null)} />
        <MetricCard label="Ann Vol" value={fmtPct(m.ann_volatility != null ? m.ann_volatility * 100 : null)} />
        <MetricCard label="Sharpe" value={fmtNum(m.sharpe)} cls="text-amber" />
        <MetricCard label="Sortino" value={fmtNum(m.sortino)} />
        <MetricCard label="Max DD" value={fmtPct(m.max_drawdown != null ? m.max_drawdown * 100 : null)} cls="text-down" />
        <MetricCard label={`Beta (GSPC)`} value={fmtNum(m.beta_vs_gspc)} />
        <MetricCard label={`VaR ${conf}% Hist`} value={fmtPct(m.var_hist_95 != null ? m.var_hist_95 * 100 : null)} cls="text-down" />
        <MetricCard label={`VaR ${conf}% Param`} value={fmtPct(m.var_param_95 != null ? m.var_param_95 * 100 : null)} cls="text-down" />
        <MetricCard label={`CVaR ${conf}%`} value={fmtPct(m.cvar_95 != null ? m.cvar_95 * 100 : null)} cls="text-down" />
        <MetricCard label="N Obs" value={fmtNum(m.n_obs, 0)} />
        <MetricCard label="Conf" value={String(data.confidence ?? 0.95)} />
        <MetricCard label="Assets" value={String(data.positions.length)} />
      </div>

      {/* correlation */}
      {data.correlation?.symbols?.length > 1 && (
        <div className="border-t border-obsidian-line px-2 py-2">
          <div className="mb-1 text-2xs uppercase tracking-widest text-ink-low">
            Correlation (daily returns) — cyan positive · amber negative
          </div>
          <div className="inline-block">
            <table className="num text-2xs">
              <thead>
                <tr>
                  <th />
                  {data.correlation.symbols.map((s) => (
                    <th key={s} className="px-1.5 pb-1 text-term">{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.correlation.symbols.map((rowSym, i) => (
                  <tr key={rowSym}>
                    <td className="pr-2 text-term">{rowSym}</td>
                    {data.correlation.matrix[i].map((v, j) => (
                      <td
                        key={j}
                        style={{ backgroundColor: corrColor(v) }}
                        className="border border-obsidian-soft px-1.5 py-0.5 text-center text-ink-hi"
                        title={`${rowSym} / ${data.correlation.symbols[j]} = ${v ?? "—"}`}
                      >
                        {v != null ? v.toFixed(2) : "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Markowitz */}
      {(opt.data || opt.error) && (
        <div className="border-t border-obsidian-line px-2 py-2">
          <div className="mb-1 flex items-baseline gap-2 text-2xs uppercase tracking-widest text-ink-low">
            Markowitz — long-only efficient frontier · rf {opt.data ? fmtPct(opt.data.rf * 100) : "…"} ·{" "}
            {opt.data ? `${opt.data.n_obs} aligned obs` : `${baseSymbols.join(" ")} (1Y)`}
          </div>
          {opt.error && !opt.data && (
            <div className="text-2xs text-down">MVO unavailable: {opt.error}</div>
          )}
          {opt.data && (
            <div className="flex flex-wrap gap-4">
              <svg ref={frontierRef} className="h-[260px] w-full max-w-2xl lg:h-[320px]" />
              <div className="min-w-[260px] flex-1">
                <OptTable title="Max Sharpe (tangency)" block={opt.data.max_sharpe} cls="text-amber" />
                <OptTable title="Min Volatility" block={opt.data.min_vol} cls="text-term" />
                <OptTable title="Equal Weight (baseline)" block={opt.data.equal_weight} cls="text-ink-mid" />
                <div className="mt-1 text-2xs text-ink-low">
                  Per-asset E[R]: {opt.data.symbols.map((s) => `${s} ${fmtPct(opt.data!.expected_returns[s])}`).join(" · ")}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {data.note && <div className="px-2 py-2 text-xs text-ink-low">{data.note}</div>}
    </div>
  );
}

function OptTable({
  title,
  block,
  cls,
}: {
  title: string;
  block: OptResp["max_sharpe"];
  cls: string;
}) {
  return (
    <div className="mb-1.5 border border-obsidian-soft">
      <div className={`border-b border-obsidian-soft px-2 py-0.5 text-2xs uppercase tracking-wider ${cls}`}>
        {title} — E[R] {fmtPct(block.return_pct)} · σ {fmtPct(block.risk_pct)} · Sharpe {fmtNum(block.sharpe)}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 px-2 py-1">
        {Object.entries(block.weights).map(([s, w]) => (
          <span key={s} className="num text-2xs text-ink-mid">
            {s} <span className="text-ink-hi">{fmtPct(w * 100, 1)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
