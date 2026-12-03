import { useApi } from "../hooks/useApi";
import { useTerminal } from "../store/terminal";
import { fmtCompact, fmtNum } from "../lib/format";

interface Des {
  longName?: string;
  shortName?: string;
  symbol: string;
  exchange?: string;
  quoteType?: string;
  currency?: string;
  country?: string;
  sector?: string;
  industry?: string;
  website?: string;
  longBusinessSummary?: string;
  fullTimeEmployees?: number;
  marketCap?: number;
  trailingPE?: number;
  forwardPE?: number;
  priceToBook?: number;
  dividendYield?: number;
  beta?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
  averageVolume?: number;
  profitMargins?: number;
  returnOnEquity?: number;
  revenueGrowth?: number;
}

function Row({ k, v, cls = "text-ink-hi" }: { k: string; v: React.ReactNode; cls?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-obsidian-soft px-2 py-1">
      <span className="text-2xs uppercase tracking-wider text-ink-low">{k}</span>
      <span className={`num text-right text-xs ${cls}`}>{v}</span>
    </div>
  );
}

/** DES — security description & key stats. */
export default function DesPanel() {
  const symbol = useTerminal((s) => s.symbol);
  const { data, meta, error, loading } = useApi<Des>(`/des/${symbol}`);

  if (loading) return <div className="p-2 text-xs text-amber">LOADING DES {symbol}…</div>;
  if (error) return <div className="p-2 text-xs text-down">DES ERROR: {error}</div>;
  if (!data) return null;

  const pct = (v?: number | null, digits = 1) =>
    v == null ? "—" : `${(v * 100).toFixed(digits)}%`;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="flex items-baseline gap-3 border-b border-obsidian-line px-2 py-1.5">
        <span className="text-base font-semibold text-amber">{data.symbol}</span>
        <span className="text-sm text-ink-hi">{data.longName ?? data.shortName}</span>
        <span className="text-2xs uppercase text-ink-low">
          {data.exchange} · {data.currency} · {data.quoteType}
        </span>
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

      <div className="grid grid-cols-2 lg:grid-cols-4">
        <Row k="Mkt Cap" v={fmtCompact(data.marketCap)} />
        <Row k="P/E (TTM)" v={fmtNum(data.trailingPE)} />
        <Row k="P/E FWD" v={fmtNum(data.forwardPE)} />
        <Row k="P/B" v={fmtNum(data.priceToBook)} />
        <Row k="Div Yield" v={data.dividendYield != null ? pct(data.dividendYield > 1 ? data.dividendYield / 100 : data.dividendYield) : "—"} />
        <Row k="Beta" v={fmtNum(data.beta)} />
        <Row k="52W High" v={fmtNum(data.fiftyTwoWeekHigh)} cls="text-up" />
        <Row k="52W Low" v={fmtNum(data.fiftyTwoWeekLow)} cls="text-down" />
        <Row k="Avg Vol" v={fmtCompact(data.averageVolume)} />
        <Row k="Profit Margin" v={pct(data.profitMargins)} />
        <Row k="ROE" v={pct(data.returnOnEquity)} />
        <Row k="Rev Growth" v={pct(data.revenueGrowth)} />
        <Row k="Sector" v={data.sector ?? "—"} />
        <Row k="Industry" v={data.industry ?? "—"} />
        <Row k="Country" v={data.country ?? "—"} />
        <Row k="Employees" v={data.fullTimeEmployees != null ? fmtCompact(data.fullTimeEmployees) : "—"} />
      </div>

      {data.website && (
        <div className="px-2 py-1">
          <a href={data.website} target="_blank" rel="noreferrer" className="text-term hover:underline">
            {data.website}
          </a>
        </div>
      )}
      {data.longBusinessSummary && (
        <p className="border-t border-obsidian-soft px-2 py-2 text-xs leading-relaxed text-ink-mid">
          {data.longBusinessSummary}
        </p>
      )}
    </div>
  );
}
