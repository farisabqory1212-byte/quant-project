import { useState } from "react";
import { useApi } from "../hooks/useApi";
import { useTerminal } from "../store/terminal";
import * as api from "../api/client";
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

function MetricCard({ label, value, cls = "text-ink-hi" }: { label: string; value: string; cls?: string }) {
  return (
    <div className="border-b border-r border-obsidian-soft px-2 py-1.5">
      <div className="text-2xs uppercase tracking-wider text-ink-low">{label}</div>
      <div className={`num text-sm ${cls}`}>{value}</div>
    </div>
  );
}

function corrColor(v: number | null): string {
  if (v == null) return "transparent";
  const a = Math.min(Math.abs(v), 1);
  if (v >= 0) return `rgba(53, 214, 230, ${(0.08 + a * 0.5).toFixed(2)})`;
  return `rgba(255, 179, 0, ${(0.08 + a * 0.5).toFixed(2)})`;
}

/** PORT — positions, P&L, VaR/Sharpe/drawdown, correlation heatmap. */
export default function PortfolioPanel() {
  const { data, error, loading, refresh } = useApi<RiskResp>("/portfolio/risk", 30000);
  const [sym, setSym] = useState("");
  const [qty, setQty] = useState("");
  const [px, setPx] = useState("");
  const loadWatchlist = useTerminal((s) => s.loadWatchlist);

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

  if (loading && !data) return <div className="p-2 text-xs text-amber">LOADING PORT…</div>;
  if (error) return <div className="p-2 text-xs text-down">PORT ERROR: {error}</div>;
  if (!data) return null;

  const m = data.metrics ?? {};
  const conf = 95; // backend metrics use 95% by default; set VAR_CONFIDENCE to change

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="flex items-baseline gap-3 border-b border-obsidian-line px-2 py-1.5">
        <span className="text-sm font-semibold text-amber">PORT</span>
        <span className="text-2xs uppercase text-ink-low">Portfolio Risk · VaR · Sharpe · Correlation</span>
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
          No positions. Add via the form or type <span className="num text-amber">PORT ADD BBCA.JK 100 8700</span> in the
          command bar.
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

      {data.note && <div className="px-2 py-2 text-xs text-ink-low">{data.note}</div>}
    </div>
  );
}
