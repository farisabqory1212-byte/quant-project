import { useEffect, useMemo, useRef, useState } from "react";
import { useTerminal } from "../store/terminal";
import { chgClass, fmtNum, fmtPct } from "../lib/format";

interface SearchResult {
  symbol: string;
  name: string;
  exchange: string;
  asset_class: string;
  quote_type: string;
  price: number | null;
  change_pct: number | null;
  _added?: boolean;
}

const CLASSES = [
  { id: "all", label: "ALL" },
  { id: "stocks", label: "STOCKS" },
  { id: "etfs", label: "ETFs" },
  { id: "crypto", label: "CRYPTO" },
  { id: "forex", label: "FOREX" },
  { id: "indices", label: "INDICES" },
  { id: "commodities", label: "COMMODITIES" },
] as const;

type ClassId = (typeof CLASSES)[number]["id"];

const CLASS_COLOR: Record<string, string> = {
  stocks: "text-amber",
  etfs: "text-up",
  crypto: "text-term",
  forex: "text-ink-mid",
  indices: "text-ink-hi",
  commodities: "text-amber-dim",
  options: "text-ink-low",
};

const POPULAR: SearchResult[] = [
  { symbol: "AAPL", name: "Apple Inc.", exchange: "NASDAQ", asset_class: "stocks", quote_type: "equity", price: null, change_pct: null },
  { symbol: "NVDA", name: "NVIDIA Corp.", exchange: "NASDAQ", asset_class: "stocks", quote_type: "equity", price: null, change_pct: null },
  { symbol: "TSLA", name: "Tesla Inc.", exchange: "NASDAQ", asset_class: "stocks", quote_type: "equity", price: null, change_pct: null },
  { symbol: "BTC-USD", name: "Bitcoin USD", exchange: "BINANCE", asset_class: "crypto", quote_type: "crypto", price: null, change_pct: null },
  { symbol: "SPY", name: "SPDR S&P 500 ETF", exchange: "NYSE ARKA", asset_class: "etfs", quote_type: "etf", price: null, change_pct: null },
  { symbol: "BBCA.JK", name: "Bank Central Asia", exchange: "IDX", asset_class: "stocks", quote_type: "equity", price: null, change_pct: null },
];

/**
 * TradingView-style instant search: Ctrl/Cmd+K or "/" opens the palette,
 * debounced server search with asset-class filters, keyboard navigation
 * (up/down/enter/esc), one-click add-to-watchlist, price preview.
 */
export default function CommandPalette() {
  const open = useTerminal((s) => s.paletteOpen);
  const openPalette = useTerminal((s) => s.openPalette);
  const [query, setQuery] = useState("");
  const [cls, setCls] = useState<ClassId>("all");
  const [results, setResults] = useState<SearchResult[]>(POPULAR);
  const [source, setSource] = useState<string>("catalog");
  const [busy, setBusy] = useState(false);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const watchlist = useTerminal((s) => s.watchlist);
  const watchAdd = useTerminal((s) => s.watchAdd);

  // global hotkeys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inInput = ["INPUT", "TEXTAREA", "SELECT"].includes((e.target as HTMLElement)?.tagName);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openPalette(!open);
      } else if (e.key === "/" && !inInput && !open) {
        e.preventDefault();
        openPalette(true);
      } else if (e.key === "Escape" && open) {
        openPalette(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, openPalette]);

  // focus + reset on open
  useEffect(() => {
    if (open) {
      setCursor(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  // debounced search
  const trimmed = query.trim();
  useEffect(() => {
    if (!open) return;
    if (!trimmed) {
      setResults(POPULAR);
      setSource("catalog");
      return;
    }
    const ctl = new AbortController();
    setBusy(true);
    const id = window.setTimeout(async () => {
      try {
        const r = await fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}&asset_class=${cls}&limit=14`,
          { signal: ctl.signal },
        );
        const json = await r.json();
        const hits: SearchResult[] = json?.data?.results ?? [];
        setResults(hits);
        setSource(json?.data?.source ?? "yahoo");
        setCursor(0);
      } catch {
        /* aborted or offline */
      } finally {
        setBusy(false);
      }
    }, 220);
    return () => {
      ctl.abort();
      window.clearTimeout(id);
    };
  }, [trimmed, cls, open]);

  const select = (r: SearchResult) => {
    useTerminal.getState().setSymbol(r.symbol);
    openPalette(false);
  };

  const add = async (e: React.MouseEvent, r: SearchResult) => {
    e.stopPropagation();
    try {
      await watchAdd(r.symbol);
      r._added = true;
      setResults([...results]);
    } catch {
      /* dup or invalid */
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor((c) => Math.min(c + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
    } else if (e.key === "Enter" && results[cursor]) {
      select(results[cursor]);
    }
  };

  // keep cursor row visible
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${cursor}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  const addedSet = useMemo(() => new Set(watchlist), [watchlist]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center bg-black/60 pt-[8vh]" onClick={() => openPalette(false)}>
      <div
        className="w-[560px] max-w-[92vw] border border-obsidian-line bg-obsidian-panel shadow-[0_0_40px_rgba(0,0,0,0.7)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* input */}
        <div className="flex items-center gap-2 border-b border-obsidian-line px-3 py-2">
          <span className="text-term font-bold">&gt;</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search symbol, name, crypto pair, index…"
            spellCheck={false}
            autoComplete="off"
            className="w-full bg-transparent text-sm text-ink-hi caret-amber outline-none placeholder:text-ink-low"
          />
          {busy && <span className="text-2xs uppercase text-amber">…</span>}
          <kbd className="border border-obsidian-line px-1 text-2xs text-ink-low">ESC</kbd>
        </div>

        {/* class filters */}
        <div className="flex flex-wrap gap-1 border-b border-obsidian-line px-3 py-1.5">
          {CLASSES.map((c) => (
            <button
              key={c.id}
              onClick={() => setCls(c.id)}
              className={`border px-1.5 py-0.5 text-2xs uppercase tracking-wider ${
                cls === c.id
                  ? "border-term/60 bg-term/10 text-term"
                  : "border-obsidian-line text-ink-low hover:text-ink-mid"
              }`}
            >
              {c.label}
            </button>
          ))}
          <span className="ml-auto self-center text-2xs text-ink-low">
            {source === "catalog" ? "LOCAL CATALOG" : "YAHOO"} · ↑↓ ENTER
          </span>
        </div>

        {/* results */}
        <div ref={listRef} className="max-h-[46vh] overflow-auto">
          {!results.length && (
            <div className="px-3 py-4 text-xs text-ink-low">No matches for “{trimmed}” in {cls}.</div>
          )}
          {results.map((r, i) => {
            const inWatch = addedSet.has(r.symbol) || (r as any)._added;
            return (
              <div
                key={`${r.symbol}-${i}`}
                data-idx={i}
                onClick={() => select(r)}
                onMouseEnter={() => setCursor(i)}
                className={`flex cursor-pointer items-center gap-2 border-b border-obsidian-soft px-3 py-1.5 ${
                  i === cursor ? "bg-obsidian-elev" : ""
                }`}
              >
                <div className="w-24 shrink-0">
                  <span className={`num text-xs font-semibold ${i === cursor ? "text-amber" : "text-ink-hi"}`}>
                    {r.symbol}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs text-ink-mid" title={r.name}>{r.name}</div>
                  <div className="text-2xs text-ink-low">
                    <span className={CLASS_COLOR[r.asset_class] ?? "text-ink-low"}>{r.exchange || "?"}</span>
                    <span> · {r.asset_class.replace("_", " ")}</span>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="num text-xs text-ink-hi">
                    {fmtNum(r.price, r.price != null && r.price > 1000 ? 0 : 2)}
                  </div>
                  <div className={`num text-2xs ${chgClass(r.change_pct)}`}>{fmtPct(r.change_pct)}</div>
                </div>
                <button
                  onClick={(e) => add(e, r)}
                  title={`Add ${r.symbol} to watchlist`}
                  className={`w-5 shrink-0 text-center text-sm ${
                    inWatch ? "text-up" : "text-ink-low hover:text-amber"
                  }`}
                >
                  {inWatch ? "✓" : "+"}
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between border-t border-obsidian-line px-3 py-1 text-2xs text-ink-low">
          <span>ENTER loads the ticker across every module · + adds to watchlist</span>
          <span>Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
