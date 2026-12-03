import { useApi } from "../hooks/useApi";
import Sparkline from "./Sparkline";
import { chgClass, fmtNum } from "../lib/format";

interface MacroRow {
  series_id: string;
  label: string;
  unit: string;
  last: number | null;
  prev: number | null;
  yoy: number | null;
  spark: number[];
  updated: string;
}

function cardDelta(row: MacroRow): number | null {
  if (row.last == null || row.prev == null || row.prev === 0) return null;
  return ((row.last / row.prev - 1) * 100);
}

/** WEI — world economic indicators (FRED). */
export default function MacroPanel() {
  const { data, meta, error, loading } = useApi<MacroRow[]>("/macro", 120000);

  if (loading) return <div className="p-2 text-xs text-amber">LOADING WEI…</div>;
  if (error) return <div className="p-2 text-xs text-down">WEI ERROR: {error}</div>;

  if (meta?.mode === "unconfigured") {
    return (
      <div className="p-3 text-xs leading-relaxed text-ink-mid">
        <div className="mb-1 font-semibold text-amber">WEI — FRED NOT CONFIGURED</div>
        Get a free API key at{" "}
        <a
          className="text-term hover:underline"
          href="https://fredaccount.stlouisfed.org/apikeys"
          target="_blank"
          rel="noreferrer"
        >
          fredaccount.stlouisfed.org/apikeys
        </a>
        , then set <span className="num text-ink-hi">FRED_API_KEY=…</span> in{" "}
        <span className="num text-ink-hi">backend/.env</span> and restart the API.
      </div>
    );
  }

  const rows = data ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="flex items-baseline gap-3 border-b border-obsidian-line px-2 py-1.5">
        <span className="text-sm font-semibold text-amber">WEI</span>
        <span className="text-2xs uppercase text-ink-low">World Economic Indicators · FRED</span>
        <span
          className={`ml-auto border px-1 text-2xs uppercase ${
            meta?.fresh ? "border-up/40 text-up" : "border-amber-dim/60 text-amber"
          }`}
        >
          {meta?.fresh ? "fresh" : "cached"}
        </span>
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-4">
        {rows.map((r) => {
          const d = cardDelta(r);
          return (
            <div key={r.series_id} className="border-b border-r border-obsidian-soft p-2">
              <div className="text-2xs uppercase tracking-wider text-ink-low">{r.label}</div>
              <div className="flex items-baseline gap-2">
                <span className="num text-base text-ink-hi">{fmtNum(r.last)}</span>
                <span className={`num text-2xs ${chgClass(d)}`}>
                  {d != null ? `${d >= 0 ? "+" : ""}${d.toFixed(2)}% d/d` : ""}
                </span>
              </div>
              <div className="flex items-end justify-between">
                <div className="num text-2xs text-ink-low">
                  {r.yoy != null && (
                    <span className={chgClass(r.yoy)}>
                      YoY {r.yoy >= 0 ? "+" : ""}
                      {r.yoy.toFixed(2)}%{" "}
                    </span>
                  )}
                  · {r.unit} · {r.updated}
                </div>
                <Sparkline values={r.spark} color={r.last != null && r.prev != null && r.last >= r.prev ? "#00d26a" : "#ff3b30"} />
              </div>
            </div>
          );
        })}
      </div>
      {!rows.length && <div className="px-2 py-2 text-xs text-ink-low">No series returned.</div>}
    </div>
  );
}
