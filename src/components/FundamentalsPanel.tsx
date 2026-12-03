import { useApi } from "../hooks/useApi";
import { useTerminal } from "../store/terminal";
import { fmtCompact, fmtNum } from "../lib/format";

interface Frame {
  years: string[];
  rows: { metric: string; values: (number | null)[] }[];
}

interface Fa {
  ratios: Record<string, number>;
  income: Frame | null;
  balance: Frame | null;
  cash: Frame | null;
}

const RATIO_LABELS: Record<string, string> = {
  trailingPE: "P/E (TTM)",
  forwardPE: "P/E FWD",
  priceToBook: "P/B",
  dividendYield: "Div Yield",
  beta: "Beta",
  profitMargins: "Profit Margin",
  returnOnEquity: "ROE",
  returnOnAssets: "ROA",
  debtToEquity: "Debt/Equity",
  currentRatio: "Current Ratio",
  quickRatio: "Quick Ratio",
  revenueGrowth: "Rev Growth",
  earningsGrowth: "Earnings Growth",
  totalCash: "Total Cash",
  totalDebt: "Total Debt",
  freeCashflow: "Free Cashflow",
  operatingCashflow: "Operating CF",
};

const PCT_KEYS = new Set([
  "dividendYield", "profitMargins", "returnOnEquity", "returnOnAssets",
  "revenueGrowth", "earningsGrowth",
]);
const RAW_KEYS = new Set(["totalCash", "totalDebt", "freeCashflow", "operatingCashflow"]);

function fmtRatio(k: string, v: number | undefined): string {
  if (v == null || !isFinite(v)) return "—";
  if (PCT_KEYS.has(k)) {
    const val = Math.abs(v) > 1 ? v / 100 : v;
    return `${(val * 100).toFixed(1)}%`;
  }
  if (RAW_KEYS.has(k)) return fmtCompact(v);
  return fmtNum(v);
}

function StatementTable({ title, frame }: { title: string; frame: Frame | null }) {
  if (!frame?.rows?.length) return null;
  return (
    <div className="border-t border-obsidian-line">
      <div className="bg-obsidian-elev px-2 py-1 text-2xs uppercase tracking-widest text-term">
        {title}
      </div>
      <table className="w-full">
        <thead>
          <tr className="text-2xs text-ink-low">
            <th className="px-2 py-1 text-left font-normal">METRIC</th>
            {frame.years.map((y) => (
              <th key={y} className="num px-2 py-1 text-right font-normal">
                {y}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {frame.rows.map((r) => (
            <tr key={r.metric} className="border-t border-obsidian-soft hover:bg-obsidian-elev/60">
              <td className="px-2 py-1 text-xs text-ink-mid">{r.metric}</td>
              {r.values.map((v, i) => (
                <td key={i} className="num px-2 py-1 text-right text-xs text-ink-hi">
                  {v == null ? "—" : Math.abs(v) >= 1e6 ? fmtCompact(v) : fmtNum(v)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** FA — fundamentals: ratios + annual statements. */
export default function FundamentalsPanel() {
  const symbol = useTerminal((s) => s.symbol);
  const { data, meta, error, loading } = useApi<Fa>(`/fa/${symbol}`);

  if (loading) return <div className="p-2 text-xs text-amber">LOADING FA {symbol}…</div>;
  if (error) return <div className="p-2 text-xs text-down">FA ERROR: {error}</div>;
  if (!data) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="flex items-baseline gap-3 border-b border-obsidian-line px-2 py-1.5">
        <span className="text-sm font-semibold text-amber">FA</span>
        <span className="text-sm text-ink-hi">{symbol}</span>
        {meta && (
          <span
            className={`ml-auto border px-1 text-2xs uppercase ${
              meta.fresh ? "border-up/40 text-up" : "border-amber-dim/60 text-amber"
            }`}
          >
            {meta.fresh ? "fresh" : "cached"}
          </span>
        )}
      </div>

      <div className="grid grid-cols-3 lg:grid-cols-6">
        {Object.entries(RATIO_LABELS).map(([k, label]) => (
          <div key={k} className="border-b border-r border-obsidian-soft px-2 py-1.5">
            <div className="text-2xs uppercase tracking-wider text-ink-low">{label}</div>
            <div className="num text-sm text-ink-hi">{fmtRatio(k, data.ratios[k])}</div>
          </div>
        ))}
      </div>

      <StatementTable title="Income Statement (annual)" frame={data.income} />
      <StatementTable title="Balance Sheet (annual)" frame={data.balance} />
      <StatementTable title="Cash Flow (annual)" frame={data.cash} />

      {!data.income && !data.balance && !data.cash && (
        <div className="px-2 py-2 text-xs text-ink-low">
          No statement data for {symbol} (ETFs / delisted symbols report ratios only).
        </div>
      )}
    </div>
  );
}
