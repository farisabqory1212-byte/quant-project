import { useApi } from "../hooks/useApi";
import { useTerminal } from "../store/terminal";
import { fmtDate } from "../lib/format";

interface NewsItem {
  title: string;
  source: string;
  url: string;
  ts: number | string | null;
  symbol?: string;
  summary?: string;
}

/** NEWS — company headlines (Finnhub, yfinance fallback). */
export default function NewsPanel() {
  const symbol = useTerminal((s) => s.symbol);
  const { data, meta, error, loading } = useApi<{ items: NewsItem[] }>(
    `/news?symbol=${symbol}&limit=16`,
    60000,
  );

  if (loading) return <div className="p-2 text-xs text-amber">LOADING NEWS {symbol}…</div>;
  if (error) return <div className="p-2 text-xs text-down">NEWS ERROR: {error}</div>;

  const items = data?.items ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="flex items-baseline gap-3 border-b border-obsidian-line px-2 py-1.5">
        <span className="text-sm font-semibold text-amber">NEWS</span>
        <span className="text-sm text-ink-hi">{symbol}</span>
        {meta?.provider && (
          <span className="border border-obsidian-line px-1 text-2xs uppercase text-term">
            {meta.provider}
          </span>
        )}
      </div>
      {!items.length && (
        <div className="px-2 py-2 text-xs text-ink-low">
          No headlines. Finnhub key improves coverage (see .env.example).
        </div>
      )}
      {items.map((n, i) => (
        <a
          key={i}
          href={n.url || undefined}
          target="_blank"
          rel="noreferrer"
          className="block border-b border-obsidian-soft px-2 py-1.5 hover:bg-obsidian-elev/70"
        >
          <div className="flex items-baseline gap-2 text-2xs text-ink-low">
            <span className="num">{typeof n.ts === "number" ? fmtDate(n.ts) : String(n.ts ?? "").slice(0, 10)}</span>
            <span className="text-term">{n.source}</span>
          </div>
          <div className="text-xs leading-snug text-ink-hi">{n.title}</div>
          {n.summary && (
            <div className="mt-0.5 text-2xs leading-snug text-ink-mid line-clamp-2">{n.summary}</div>
          )}
        </a>
      ))}
    </div>
  );
}
