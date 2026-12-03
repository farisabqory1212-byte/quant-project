import { useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useApi } from "../hooks/useApi";
import { useTerminal } from "../store/terminal";
import { chgClass, fmtCompact, fmtNum, fmtPct } from "../lib/format";

interface ScreenerRow {
  symbol: string;
  name: string;
  sector: string;
  country: string;
  currency: string;
  market_cap: number | null;
  pe: number | null;
  pb: number | null;
  div_yield: number | null;
  roe: number | null;
  price: number | null;
  change_pct: number | null;
}

const SECTORS = ["", "Technology", "Financial Services", "Healthcare", "Consumer Cyclical", "Consumer Defensive", "Energy", "Industrials", "Communication Services", "Basic Materials", "Utilities", "Real Estate"];

/** SCREENER — filter the built-in US + IDX universe (snapshot cached 30 min). */
export default function ScreenerPanel({ query }: { query?: string }) {
  const [q, setQ] = useState(query ?? "");
  const [sector, setSector] = useState("");
  const [minYield, setMinYield] = useState("");
  const [maxPe, setMaxPe] = useState("");
  const parentRef = useRef<HTMLDivElement>(null);
  const setSymbol = useTerminal((s) => s.setSymbol);

  const path = useMemo(() => {
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (sector) p.set("sector", sector);
    if (minYield) p.set("min_yield", minYield);
    if (maxPe) p.set("max_pe", maxPe);
    const qs = p.toString();
    return `/screener${qs ? `?${qs}` : ""}`;
  }, [q, sector, minYield, maxPe]);

  const { data, meta, error, loading } = useApi<ScreenerRow[]>(path, 120000);
  const rows = data ?? [];

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 26,
    overscan: 10,
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-baseline gap-3 border-b border-obsidian-line px-2 py-1.5">
        <span className="text-sm font-semibold text-amber">SCREENER</span>
        <span className="text-2xs uppercase text-ink-low">US mega caps + IDX blue chips</span>
        {meta && (
          <span
            className={`border px-1 text-2xs uppercase ${
              meta.fresh ? "border-up/40 text-up" : "border-amber-dim/60 text-amber"
            }`}
          >
            {meta.fresh ? "fresh" : "cached"}
          </span>
        )}
        <span className="num ml-auto text-2xs text-ink-low">{rows.length} ROWS</span>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-obsidian-line bg-obsidian-elev/40 px-2 py-1.5">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="SEARCH SYMBOL / NAME"
          spellCheck={false}
          className="num w-44 border border-obsidian-line bg-obsidian px-1.5 py-0.5 text-xs uppercase text-ink-hi outline-none focus:border-term/60"
        />
        <select
          value={sector}
          onChange={(e) => setSector(e.target.value)}
          className="border border-obsidian-line bg-obsidian px-1.5 py-0.5 text-xs text-ink-hi outline-none focus:border-term/60"
        >
          {SECTORS.map((s) => (
            <option key={s} value={s}>{s || "ALL SECTORS"}</option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-2xs text-ink-low">
          MAX P/E
          <input value={maxPe} onChange={(e) => setMaxPe(e.target.value)} placeholder="∞"
            className="num w-14 border border-obsidian-line bg-obsidian px-1 py-0.5 text-xs text-ink-hi outline-none focus:border-term/60" />
        </label>
        <label className="flex items-center gap-1 text-2xs text-ink-low">
          MIN DIV %
          <input value={minYield} onChange={(e) => setMinYield(e.target.value)} placeholder="0"
            className="num w-14 border border-obsidian-line bg-obsidian px-1 py-0.5 text-xs text-ink-hi outline-none focus:border-term/60" />
        </label>
        {loading && <span className="text-2xs text-amber">BUILDING SNAPSHOT…</span>}
      </div>

      {error && <div className="px-2 py-1 text-xs text-down">{error}</div>}

      <div className="grid grid-cols-[110px_1fr_90px_70px_70px_80px_80px] gap-0 border-b border-obsidian-line px-2 py-1 text-2xs uppercase text-ink-low">
        <span>Symbol</span>
        <span>Name / Sector</span>
        <span className="text-right">Mkt Cap</span>
        <span className="text-right">Price</span>
        <span className="text-right">Chg%</span>
        <span className="text-right">P/E</span>
        <span className="text-right">Div%</span>
      </div>

      <div ref={parentRef} className="min-h-0 flex-1 overflow-auto">
        <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
          {virtualizer.getVirtualItems().map((vi) => {
            const r = rows[vi.index];
            return (
              <div
                key={r.symbol}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: vi.size,
                  transform: `translateY(${vi.start}px)`,
                }}
                onClick={() => setSymbol(r.symbol)}
                className="grid cursor-pointer grid-cols-[110px_1fr_90px_70px_70px_80px_80px] items-center px-2 text-xs hover:bg-obsidian-elev/70"
              >
                <span className="text-term">{r.symbol}</span>
                <span className="truncate text-ink-mid">
                  {r.name}
                  <span className="text-ink-low"> · {r.sector || "?"} · {r.country || "?"}</span>
                </span>
                <span className="num text-right text-ink-hi">{fmtCompact(r.market_cap)}</span>
                <span className="num text-right text-ink-hi">{fmtNum(r.price)}</span>
                <span className={`num text-right ${chgClass(r.change_pct)}`}>{fmtPct(r.change_pct)}</span>
                <span className="num text-right text-amber">{fmtNum(r.pe)}</span>
                <span className="num text-right text-up">
                  {r.div_yield != null && r.div_yield > 0
                    ? `${(r.div_yield > 1 ? r.div_yield / 100 : r.div_yield).toFixed(2)}%`
                    : "—"}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
