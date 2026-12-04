import { create } from "zustand";
import { parseCommand, VIEW_FOR_VERB } from "../lib/commands";
import * as api from "../api/client";

export type ViewId = "CHART" | "DES" | "FA" | "OPT" | "SIM" | "AN" | "NEWS" | "PORT" | "WEI" | "SCR" | "HELP";

export interface Tick {
  price: number;
  open?: number;
  changePct?: number;
  ts: number;
  source: "crypto" | "equity";
}

export interface WatchMeta {
  pinned: boolean;
  flagged: boolean;
  grp: string;
}

const LS = {
  symbol: "qtx.symbol",
  view: "qtx.view",
  watch: "qtx.watch",
};

function lsGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function lsSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

interface TerminalState {
  symbol: string;
  view: ViewId;
  cmdMsg: string | null;
  history: string[];
  watchlist: string[];
  watchMeta: Record<string, WatchMeta>;
  sparks: Record<string, number[]>;
  paletteOpen: boolean;
  ticks: Record<string, Tick>;
  wsStatus: "connecting" | "live" | "offline";
  latencyMs: number | null;
  setSymbol: (s: string) => void;
  setView: (v: ViewId) => void;
  setWs: (s: TerminalState["wsStatus"]) => void;
  setLatency: (ms: number) => void;
  openPalette: (open?: boolean) => void;
  mergeTicks: (m: Record<string, Tick>) => void;
  exec: (raw: string) => Promise<void>;
  loadWatchlist: () => Promise<void>;
  watchAdd: (s: string) => Promise<void>;
  watchRemove: (s: string) => Promise<void>;
  watchPatch: (s: string, meta: Partial<WatchMeta>) => Promise<void>;
}

function loadLocalWatch(): Record<string, WatchMeta> | null {
  try {
    const raw = lsGet(LS.watch);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, WatchMeta>;
    return parsed && Object.keys(parsed).length ? parsed : null;
  } catch {
    return null;
  }
}

function saveLocalWatch(meta: Record<string, WatchMeta>) {
  lsSet(LS.watch, JSON.stringify(meta));
}

function metaToSyncPayload(meta: Record<string, WatchMeta>) {
  return Object.entries(meta).map(([symbol, m], i) => ({
    symbol,
    sort: i,
    pinned: !!m.pinned,
    flagged: !!m.flagged,
    grp: m.grp || "",
  }));
}

export const useTerminal = create<TerminalState>((set, get) => {
  const localWatch = loadLocalWatch();

  return {
    symbol: lsGet(LS.symbol) || "AAPL",
    view: (lsGet(LS.view) as ViewId) || "DES",
    cmdMsg: null,
    history: [],
    watchlist: localWatch ? Object.keys(localWatch) : [],
    watchMeta: localWatch || {},
    sparks: {},
    paletteOpen: false,
    ticks: {},
    wsStatus: "connecting",
    latencyMs: null,

    setSymbol: (s) => {
      const symbol = s.toUpperCase();
      set({ symbol });
      lsSet(LS.symbol, symbol);
      api.put("/settings/ui.symbol", symbol).catch(() => {});
    },
    setView: (v) => {
      set({ view: v });
      lsSet(LS.view, v);
      api.put("/settings/ui.view", v).catch(() => {});
    },
    setWs: (wsStatus) => set({ wsStatus }),
    setLatency: (latencyMs) => set({ latencyMs }),
    openPalette: (open) => set({ paletteOpen: open ?? true }),
    mergeTicks: (m) => set((st) => ({ ticks: { ...st.ticks, ...m } })),

    exec: async (raw) => {
      const cmd = parseCommand(raw);
      if (!cmd) return;
      set((st) => ({ history: [raw.trim(), ...st.history].slice(0, 50) }));

      switch (cmd.verb) {
        case "HELP":
          set({ view: "HELP", cmdMsg: "HELP — command reference" });
          return;
        case "WEI":
          set({ view: "WEI", cmdMsg: "WEI — macro dashboard" });
          return;
        case "SCR":
          set({ view: "SCR", cmdMsg: cmd.query ? `SCREENER — ${cmd.query}` : "SCREENER" });
          return;
        case "PORT": {
          if (cmd.sub === "ADD" && cmd.ticker && cmd.args.length >= 2) {
            try {
              await api.post("/portfolio/positions", {
                symbol: cmd.ticker,
                qty: parseFloat(cmd.args[0]),
                entry_price: parseFloat(cmd.args[1]),
              });
              set({ view: "PORT", cmdMsg: `POSITION ADDED — ${cmd.ticker}` });
            } catch (e) {
              set({ cmdMsg: `ERR ${(e as Error).message}` });
            }
          } else if (cmd.sub === "DEL" && cmd.ticker) {
            try {
              await api.del(`/portfolio/positions/${cmd.ticker}`);
              set({ view: "PORT", cmdMsg: `POSITION REMOVED — ${cmd.ticker}` });
            } catch (e) {
              set({ cmdMsg: `ERR ${(e as Error).message}` });
            }
          } else if (cmd.sub === "CLEAR") {
            try {
              await api.del("/portfolio/positions");
              set({ view: "PORT", cmdMsg: "ALL POSITIONS CLEARED" });
            } catch (e) {
              set({ cmdMsg: `ERR ${(e as Error).message}` });
            }
          } else {
            set({ view: "PORT", cmdMsg: "PORT — portfolio risk" });
          }
          return;
        }
        case "WATCH": {
          if (cmd.sub === "ADD" && cmd.ticker) {
            try {
              await get().watchAdd(cmd.ticker);
              set({ cmdMsg: `WATCHLIST + ${cmd.ticker}` });
            } catch (e) {
              set({ cmdMsg: `ERR ${(e as Error).message}` });
            }
          } else if (cmd.sub === "DEL" && cmd.ticker) {
            try {
              await get().watchRemove(cmd.ticker);
              set({ cmdMsg: `WATCHLIST − ${cmd.ticker}` });
            } catch (e) {
              set({ cmdMsg: `ERR ${(e as Error).message}` });
            }
          } else {
            set({ cmdMsg: "USAGE: WATCH ADD BBCA.JK · WATCH DEL NVDA · pin/flag in the rail" });
          }
          return;
        }
        default: {
          const view = VIEW_FOR_VERB[cmd.verb] as ViewId;
          if (!cmd.ticker) {
            // OPT / SIM / AN run on the already-selected ticker
            if (cmd.verb === "OPT" || cmd.verb === "SIM" || cmd.verb === "MC" || cmd.verb === "AN" || cmd.verb === "ANALYTICS") {
              set({ view, cmdMsg: `${cmd.verb} — using ${get().symbol}` });
              return;
            }
            set({ cmdMsg: "INVALID — try: AAPL DES · GP BBCA.JK · OPT TSLA · SIM · AN · WEI · HELP" });
            return;
          }
          set({ symbol: cmd.ticker, view, cmdMsg: `${cmd.ticker} ${cmd.verb}` });
        }
      }
    },

    loadWatchlist: async () => {
      const st = get();
      const localMeta = st.watchMeta;

      // 1) restore persisted list into the backend after a cold start
      if (localMeta && Object.keys(localMeta).length) {
        try {
          await api.post("/watchlist/sync", { symbols: metaToSyncPayload(localMeta) });
        } catch {
          /* backend warming - local state still renders */
        }
      }

      // 2) authoritative fetch (meta + quotes + sparks)
      try {
        const r = await api.get<{
          symbols: string[];
          items: { symbol: string; pinned: boolean; flagged: boolean; grp: string }[];
          quotes: Record<string, { price: number | null; change_pct: number | null }>;
          sparks: Record<string, number[]>;
        }>("/watchlist");
        const meta: Record<string, WatchMeta> = {};
        for (const it of r.data.items ?? []) {
          meta[it.symbol] = { pinned: !!it.pinned, flagged: !!it.flagged, grp: it.grp || "" };
        }
        const symbols = (r.data.items ?? []).map((it) => it.symbol);
        // keep client order (pinned first etc comes from backend already)
        const merged = Object.keys(localMeta ?? {}).length && !symbols.length ? (localMeta as Record<string, WatchMeta>) : meta;
        set({
          watchlist: symbols.length ? symbols : Object.keys(merged),
          watchMeta: merged,
          sparks: r.data.sparks ?? {},
        });
        saveLocalWatch(merged);
      } catch {
        /* offline - local state remains */
      }
    },

    watchAdd: async (s) => {
      const symbol = s.toUpperCase();
      try {
        await api.post("/watchlist", { symbol });
      } catch (e) {
        const msg = (e as Error).message;
        if (msg.includes("unknown symbol")) {
          await api.post("/watchlist?force=1", { symbol });
        } else if (!msg.includes("unknown")) {
          throw e;
        }
      }
      const st = get();
      if (!st.watchlist.includes(symbol)) {
        const meta = { ...st.watchMeta, [symbol]: { pinned: false, flagged: false, grp: "" } };
        set({ watchlist: [...st.watchlist, symbol], watchMeta: meta });
        saveLocalWatch(meta);
      }
      await st.loadWatchlist();
    },

    watchRemove: async (s) => {
      await api.del(`/watchlist/${s.toUpperCase()}`).catch(() => {});
      const st = get();
      const meta = { ...st.watchMeta };
      delete meta[s.toUpperCase()];
      set({ watchlist: st.watchlist.filter((x) => x !== s.toUpperCase()), watchMeta: meta });
      saveLocalWatch(meta);
    },

    watchPatch: async (s, patch) => {
      const symbol = s.toUpperCase();
      try {
        await api.patch(`/watchlist/${symbol}`, patch);
      } catch {
        /* server copy stale; local wins */
      }
      const st = get();
      const prev = st.watchMeta[symbol] ?? { pinned: false, flagged: false, grp: "" };
      const meta = { ...st.watchMeta, [symbol]: { ...prev, ...patch } as WatchMeta };
      set({ watchMeta: meta });
      saveLocalWatch(meta);
    },
  };
});
