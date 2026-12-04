import { useEffect, useRef } from "react";
import { useTerminal } from "../store/terminal";
import { useApi } from "../hooks/useApi";
import { multiLine, histogram as histogramSvg } from "../lib/charts";
import { downloadCsv, exportPdf } from "../lib/export";
import { fmtNum, fmtPct } from "../lib/format";

interface StatsResp {
  symbol: string;
  range: string;
  n_obs: number;
  cagr: number | null;
  ann_return_arith: number | null;
  ann_volatility: number | null;
  sharpe: number | null;
  sortino: number | null;
  max_drawdown: number | null;
  skew: number | null;
  kurtosis: number | null;
  var_hist_95: number | null;
  var_param_95: number | null;
  cvar_95: number | null;
  best_day: number | null;
  worst_day: number | null;
  beta_vs_gspc?: number | null;
  market_ann_return?: number | null;
  implied_return_capm?: number | null;
  rolling_vol: { t: number; v: number }[];
  ewma_vol_series: { t: number; v: number }[];
  histogram: { edges: number[]; counts: number[] };
}

/** AN — statistical pack: moments, rolling/EWMA vol, VaR/CVaR, CAPM implied return. */
export default function AnalyticsPanel() {
  const symbol = useTerminal((s) => s.symbol);
  const { data, meta, error, loading } = useApi<StatsResp>(`/analytics/stats/${symbol}?range=1Y`, 120000);
  const volRef = useRef<SVGSVGElement>(null);
  const histRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!data || !volRef.current) return;
    multiLine(
      volRef.current,
      [
        { pts: data.rolling_vol ?? [], color: "#35d6e6", label: "rolling 30d" },
        { pts: data.ewma_vol_series ?? [], color: "#ffb300", label: "EWMA λ=0.94", dashed: true },
      ],
      {},
    );
  }, [data]);

  useEffect(() => {
    if (!data || !histRef.current) return;
    histogramSvg(histRef.current, data.histogram?.edges ?? [], data.histogram?.counts ?? [], {
      color: "#9aa3b2",
      xlabel: "daily return %",
    });
  }, [data]);

  const exportCsv = () => {
    if (!data) return;
    downloadCsv(
      `stats-${data.symbol}-1Y.csv`,
      ["metric", "value"],
      [
        ["CAGR", pct(data.cagr)],
        ["Ann return (arith)", pct(data.ann_return_arith)],
        ["Ann volatility", pct(data.ann_volatility)],
        ["Sharpe", num(data.sharpe)],
        ["Sortino", num(data.sortino)],
        ["Max drawdown", pct(data.max_drawdown)],
        ["Skew", num(data.skew)],
        ["Excess kurtosis", num(data.kurtosis)],
        ["VaR hist 95%", pct(data.var_hist_95)],
        ["VaR param 95%", pct(data.var_param_95)],
        ["CVaR 95%", pct(data.cvar_95)],
        ["Best day %", num(data.best_day)],
        ["Worst day %", num(data.worst_day)],
        ["Beta vs ^GSPC", num(data.beta_vs_gspc)],
        ["Implied return (CAPM)", pct(data.implied_return_capm)],
        ["N obs", num(data.n_obs)],
      ],
    );
  };

  const exportPdfPanel = async () => {
    if (!data) return;
    await exportPdf(
      `analytics-${data.symbol}.pdf`,
      { title: `Analytics — ${data.symbol}`, subtitle: "1Y daily closes · Yahoo Finance via quant terminal" },
      [
        { title: "Risk / return", header: ["metric", "value"], rows: [
          ["CAGR", pct(data.cagr)], ["Ann return", pct(data.ann_return_arith)],
          ["Ann vol", pct(data.ann_volatility)], ["Sharpe", num(data.sharpe)],
          ["Sortino", num(data.sortino)], ["Max DD", pct(data.max_drawdown)],
          ["Beta vs ^GSPC", num(data.beta_vs_gspc)],
          ["Implied return (CAPM)", pct(data.implied_return_capm)],
        ] },
        { title: "Distribution & tail", header: ["metric", "value"], rows: [
          ["Skew", num(data.skew)], ["Excess kurtosis", num(data.kurtosis)],
          ["VaR hist 95%", pct(data.var_hist_95)], ["VaR param 95%", pct(data.var_param_95)],
          ["CVaR 95%", pct(data.cvar_95)], ["Best day", `${num(data.best_day)}%`],
          ["Worst day", `${num(data.worst_day)}%`],
        ] },
      ],
    );
  };

  if (loading && !data) return <div className="px-2 py-2 text-xs text-amber">LOADING AN {symbol}…</div>;
  if (error) return <div className="px-2 py-2 text-xs text-down">AN ERROR: {error}</div>;
  if (!data) return null;

  const pctv = (v: number | null | undefined) => (v == null ? "—" : fmtPct(v * 100));

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="flex items-baseline gap-3 border-b border-obsidian-line px-2 py-1.5">
        <span className="text-sm font-semibold text-amber">AN</span>
        <span className="text-xs text-term">{data.symbol}</span>
        <span className="text-2xs uppercase text-ink-low">
          1Y daily · {data.n_obs} obs {meta && !meta.fresh ? "· cached" : ""}
        </span>
        <div className="ml-auto flex gap-1">
          <button onClick={exportCsv} className="border border-obsidian-line px-1.5 py-0.5 text-2xs text-ink-low hover:text-term">CSV</button>
          <button onClick={exportPdfPanel} className="border border-obsidian-line px-1.5 py-0.5 text-2xs text-ink-low hover:text-term">PDF</button>
        </div>
      </div>

      <div className="grid grid-cols-4 border-t border-l border-obsidian-soft lg:grid-cols-8">
        <Metric label="CAGR" value={pctv(data.cagr)} />
        <Metric label="Ann Return" value={pctv(data.ann_return_arith)} />
        <Metric label="Ann Vol" value={pctv(data.ann_volatility)} cls="text-amber" />
        <Metric label="Sharpe" value={fmtNum(data.sharpe)} />
        <Metric label="Sortino" value={fmtNum(data.sortino)} />
        <Metric label="Max DD" value={pctv(data.max_drawdown)} cls="text-down" />
        <Metric label="Skew" value={fmtNum(data.skew)} />
        <Metric label="Ex Kurt" value={fmtNum(data.kurtosis)} />
        <Metric label="VaR 95% hist" value={pctv(data.var_hist_95)} cls="text-down" />
        <Metric label="VaR 95% param" value={pctv(data.var_param_95)} cls="text-down" />
        <Metric label="CVaR 95%" value={pctv(data.cvar_95)} cls="text-down" />
        <Metric label="Best / Worst d" value={`${fmtNum(data.best_day)} / ${fmtNum(data.worst_day)}`} />
        <Metric label="Beta ^GSPC" value={fmtNum(data.beta_vs_gspc)} />
        <Metric label="Mkt Ann Ret" value={pctv(data.market_ann_return)} />
        <Metric label="Implied Ret (CAPM)" value={pctv(data.implied_return_capm)} cls="text-up" />
        <Metric label="N Obs" value={String(data.n_obs)} />
      </div>

      <div className="flex min-h-[320px] flex-1 flex-col px-1">
        <div className="px-1 pt-2 text-2xs uppercase tracking-widest text-ink-low">
          Volatility — rolling 30d (cyan) vs EWMA λ=0.94 (amber, RiskMetrics), annualized
        </div>
        <svg ref={volRef} className="min-h-[190px] flex-[3]" />

        <div className="px-1 pt-1 text-2xs uppercase tracking-widest text-ink-low">
          Daily return distribution (clipped P0.5-P99.5)
        </div>
        <svg ref={histRef} className="min-h-[150px] flex-[2] pb-1" />
      </div>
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

const num = (v: number | null | undefined) => (v == null ? "—" : String(v));
const pct = (v: number | null | undefined) => (v == null ? "—" : `${(v * 100).toFixed(3)}%`);
