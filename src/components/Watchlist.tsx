import { useLayoutEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useTerminal } from "../store/terminal";
import { chgClass, fmtNum, fmtPct } from "../lib/format";
import * as api from "../api/client";

interface Quote {
  price: number | null;
  change_pct: number | null;
}

/** Left rail: virtualized watchlist with live ticks (crypto) + 15s quotes. */
export default function Watchlist() {
  const { watchlist, ticks, symbol, loadWatchlist, watchRemove } = useTerminal();
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [adding, setAdding] = useState("");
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

  const rows = watchlist.map((s) => {
    const t = ticks[s];
    const q = quotes[s];
    return {
      sym: s,
      price: t?.price ?? q?.price ?? null,
      pct: t?.changePct ?? q?.change_pct ?? null,
      live: t?.source === "crypto",
    };
  });

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 26,
    overscan: 8,
  });

  const submitAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const s = adding.trim().toUpperCase();
    if (!s) return;
    try {
      await api.post("/watchlist", { symbol: s });
      await loadWatchlist();
    } catch {
      /* dup or offline */
    }
    setAdding("");
  };

  return (
    <aside className="flex min-h-0 flex-col border-r border-obsidian-line bg-obsidian-panel">
      <div className="flex items-center justify-between border-b border-obsidian-line px-2 py-1">
        <span className="text-2xs uppercase tracking-widest text-ink-mid">Watchlist</span>
        <span className="num text-2xs text-ink-low">{watchlist.length}</span>
      </div>

      <div ref={parentRef} className="min-h-0 flex-1 overflow-auto">
        <div style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
          {virtualizer.getVirtualItems().map((vi) => {
            const row = rows[vi.index];
            const active = row.sym === symbol;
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
                className={`group flex cursor-pointer items-center gap-2 px-2 text-xs ${
                  active ? "bg-obsidian-elev text-amber" : "text-ink-hi hover:bg-obsidian-elev/60"
                }`}
              >
                <span className={`w-20 shrink-0 truncate ${active ? "text-amber" : "text-term"}`}>
                  {row.sym}
                </span>
                <span className="num flex-1 text-right">
                  {fmtNum(row.price, row.price != null && row.price > 1000 ? 0 : 2)}
                </span>
                <span className={`num w-16 text-right ${chgClass(row.pct)}`}>{fmtPct(row.pct)}</span>
                <span className={`w-1 ${row.live ? "text-up live-dot" : "text-transparent"}`}>·</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    watchRemove(row.sym);
                  }}
                  className="text-ink-low opacity-0 hover:text-down group-hover:opacity-100"
                  title={`WATCH DEL ${row.sym}`}
                >
                  ×
                </button>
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
