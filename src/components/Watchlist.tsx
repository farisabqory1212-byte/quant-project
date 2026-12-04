import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useTerminal } from "../store/terminal";
import { chgClass, fmtNum, fmtPct } from "../lib/format";
import { downloadCsv } from "../lib/export";
import * as api from "../api/client";

interface Quote {
  price: number | null;
  change_pct: number | null;
}

interface Row {
  sym: string;
  price: number | null;
  pct: number | null;
  live: boolean;
  pinned: boolean;
  flagged: boolean;
  grp: string;
  spark: number[];
}

const ROW_H = 34;

function MiniSpark({ values, up }: { values: number[]; up: boolean }) {
  if (!values || values.length < 3) return <svg width={64} height={ROW_H - 8} />;
  const w = 64;
  const h = ROW_H - 8;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => `${((i / (values.length - 1)) * (w - 2) + 1).toFixed(1)},${(h - 2 - ((v - min) / span) * (h - 4)).toFixed(1)}`)
    .join(" ");
  return (
    <svg width={w} height={h} className="shrink-0">
      <polyline points={pts} fill="none" stroke={up ? "#00d26a" : "#ff3b30"} strokeWidth="1" opacity="0.8" />
    </svg>
  );
}

/** Left rail: virtualized watchlist with live ticks, sparklines, pin/flag
 *  groups, one-click add/remove, CSV export, and palette launcher. */
export default function Watchlist() {
  const { watchlist, watchMeta, sparks, ticks, symbol, loadWatchlist, watchRemove, watchPatch, openPalette: openPal } = useTerminal();
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [adding, setAdding] = useState("");
  const [grpFilter, setGrpFilter] = useState<string>("*");
  const parentRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    let alive = true;
    const poll = async () => {
      if (!watchlist.length) return;
      try {
        const r = await api.get<{ quotes: Record<string, Quote> }>(
          `/quote?symbols=${watchlist.join(",")}`,
        );
        if (alive) setQuotes(r.data.quotes ?? {});
      } catch {
        /* offline */
      }
    };
    poll();
    const id = window.setInterval(poll, 15000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [watchlist]);

  const groups = useMemo(() => {
    const gs = new Set<string>();
    for (const s of watchlist) {
      const g = watchMeta[s]?.grp;
      if (g) gs.add(g);
    }
    return [...gs].sort();
  }, [watchlist, watchMeta]);

  const rows: Row[] = useMemo(() => {
    const out: Row[] = watchlist.map((s) => {
      const t = ticks[s];
      const q = quotes[s];
      const meta = watchMeta[s] ?? { pinned: false, flagged: false, grp: "" };
      return {
        sym: s,
        price: t?.price ?? q?.price ?? null,
        pct: t?.changePct ?? q?.change_pct ?? null,
        live: t?.source === "crypto",
        pinned: meta.pinned,
        flagged: meta.flagged,
        grp: meta.grp,
        spark: sparks[s] ?? [],
      };
    });
    // client-side ordering: pinned first, flagged second, rest by list order
    return out.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.flagged ? 1 : 0) - (a.flagged ? 1 : 0));
  }, [watchlist, watchMeta, quotes, ticks, sparks]);

  const visible = grpFilter === "*" ? rows : rows.filter((r) => r.grp === grpFilter);

  const virtualizer = useVirtualizer({
    count: visible.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_H,
    overscan: 10,
  });

  const submitAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const s = adding.trim().toUpperCase();
    if (!s) return;
    try {
      await api.post("/watchlist", { symbol: s });
      await loadWatchlist();
    } catch {
      /* unknown symbol or offline */
    }
    setAdding("");
  };

  const exportCsv = () => {
    downloadCsv(
      `watchlist-${new Date().toISOString().slice(0, 10)}.csv`,
      ["symbol", "price", "change_pct", "pinned", "flagged", "group"],
      rows.map((r) => [r.sym, r.price, r.pct, r.pinned ? 1 : 0, r.flagged ? 1 : 0, r.grp]),
    );
  };

  return (
    <aside className="flex min-h-0 flex-col border-r border-obsidian-line bg-obsidian-panel">
      <div className="flex items-center justify-between border-b border-obsidian-line px-2 py-1">
        <span className="text-2xs uppercase tracking-widest text-ink-mid">Watchlist</span>
        <div className="flex items-center gap-1.5">
          <span className="num text-2xs text-ink-low">{watchlist.length}</span>
          <button onClick={exportCsv} className="text-2xs text-ink-low hover:text-term" title="Export CSV">CSV</button>
          <button onClick={() => openPal(true)} className="text-2xs text-amber hover:text-up" title="Search (Ctrl+K)">SEARCH</button>
        </div>
      </div>

      {/* group filter chips */}
      {groups.length > 0 && (
        <div className="flex flex-wrap gap-1 border-b border-obsidian-line px-2 py-1">
          <button
            onClick={() => setGrpFilter("*")}
            className={`border px-1 text-2xs ${grpFilter === "*" ? "border-term/60 text-term" : "border-obsidian-line text-ink-low"}`}
          >
            ALL
          </button>
          {groups.map((g) => (
            <button
              key={g}
              onClick={() => setGrpFilter(grpFilter === g ? "*" : g)}
              className={`border px-1 text-2xs ${grpFilter === g ? "border-term/60 text-term" : "border-obsidian-line text-ink-low"}`}
            >
              {g}
            </button>
          ))}
        </div>
      )}

      <div ref={parentRef} className="min-h-0 flex-1 overflow-auto">
        <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
          {virtualizer.getVirtualItems().map((vi) => {
            const row = visible[vi.index];
            const active = row.sym === symbol;
            const sparkUp = row.spark.length > 1 && row.spark[row.spark.length - 1] >= row.spark[0];
            return (
              <div
                key={row.sym}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: vi.size,
                  transform: `translateY(${vi.start}px)`,
                }}
                onClick={() => useTerminal.getState().setSymbol(row.sym)}
                className={`group flex cursor-pointer items-center gap-1.5 px-2 text-xs ${
                  active ? "bg-obsidian-elev text-amber" : "text-ink-hi hover:bg-obsidian-elev/60"
                }`}
              >
                {/* status dots: pin (amber) + flag (cyan) */}
                <span className="flex w-3 shrink-0 flex-col items-center gap-[2px]">
                  {row.pinned && <span className="block h-1.5 w-1.5 bg-amber" title="pinned" />}
                  {row.flagged && <span className="block h-1.5 w-1.5 bg-term" title="flagged" />}
                </span>
                <div className="w-[74px] shrink-0">
                  <div className={`truncate ${active ? "text-amber" : "text-term"}`}>{row.sym}</div>
                  {row.grp && <div className="truncate text-2xs text-ink-low">{row.grp}</div>
                  }
                </div>
                <MiniSpark values={row.spark} up={sparkUp} />
                <div className="ml-auto shrink-0 text-right">
                  <div className="num">{fmtNum(row.price, row.price != null && row.price > 1000 ? 0 : 2)}</div>
                  <div className={`num text-2xs ${chgClass(row.pct)}`}>{fmtPct(row.pct)}</div>
                </div>
                {row.live && <span className="live-dot shrink-0 text-up">·</span>}
                <span className="flex w-10 shrink-0 items-center justify-end gap-1">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      watchPatch(row.sym, { pinned: !row.pinned });
                    }}
                    title={row.pinned ? "Unpin" : "Pin to top"}
                    className={`text-2xs leading-none ${row.pinned ? "text-amber" : "text-ink-low opacity-0 hover:text-amber group-hover:opacity-100"}`}
                  >
                    ▪
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      watchPatch(row.sym, { flagged: !row.flagged });
                    }}
                    title={row.flagged ? "Unflag" : "Flag"}
                    className={`text-2xs leading-none ${row.flagged ? "text-term" : "text-ink-low opacity-0 hover:text-term group-hover:opacity-100"}`}
                  >
                    ●
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      watchRemove(row.sym);
                    }}
                    className="text-2xs leading-none text-ink-low opacity-0 hover:text-down group-hover:opacity-100"
                    title={`WATCH DEL ${row.sym}`}
                  >
                    ×
                  </button>
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <form onSubmit={submitAdd} className="flex items-center gap-1 border-t border-obsidian-line px-2 py-1">
        <span className="text-ink-low">+</span>
        <input
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          placeholder="ADD SYMBOL"
          spellCheck={false}
          className="num w-full bg-transparent text-2xs uppercase text-ink-hi outline-none placeholder:text-ink-low"
        />
      </form>
    </aside>
  );
}
