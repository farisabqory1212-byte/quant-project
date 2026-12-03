import { create } from "zustand";
import { parseCommand, VIEW_FOR_VERB } from "../lib/commands";
import * as api from "../api/client";

export type ViewId = "CHART" | "DES" | "FA" | "NEWS" | "PORT" | "WEI" | "SCR" | "HELP";

export interface Tick {
  price: number;
  open?: number;
  changePct?: number;
  ts: number;
  source: "crypto" | "equity";
}

interface TerminalState {
  symbol: string;
  view: ViewId;
  cmdMsg: string | null;
  history: string[];
  watchlist: string[];
  ticks: Record<string, Tick>;
  wsStatus: "connecting" | "live" | "offline";
  latencyMs: number | null;
  setSymbol: (s: string) => void;
  setView: (v: ViewId) => void;
  setWs: (s: TerminalState["wsStatus"]) => void;
  setLatency: (ms: number) => void;
  mergeTicks: (m: Record<string, Tick>) => void;
  exec: (raw: string) => Promise<void>;
  loadWatchlist: () => Promise<void>;
  watchAdd: (s: string) => Promise<void>;
  watchRemove: (s: string) => Promise<void>;
}

export const useTerminal = create<TerminalState>((set, get) => ({
  symbol: "AAPL",
  view: "DES",
  cmdMsg: null,
  history: [],
  watchlist: [],
  ticks: {},
  wsStatus: "connecting",
  latencyMs: null,

  setSymbol: (s) => set({ symbol: s.toUpperCase() }),
  setView: (v) => set({ view: v }),
  setWs: (wsStatus) => set({ wsStatus }),
  setLatency: (latencyMs) => set({ latencyMs }),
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
          set({ cmdMsg: "USAGE: WATCH ADD BBCA.JK" });
        }
        return;
      }
      default: {
        if (!cmd.ticker) {
          set({ cmdMsg: "INVALID — try: AAPL DES · GP BBCA.JK · WEI · HELP" });
          return;
        }
        const view = VIEW_FOR_VERB[cmd.verb] as ViewId;
        set({ symbol: cmd.ticker, view, cmdMsg: `${cmd.ticker} ${cmd.verb}` });
      }
    }
  },

  loadWatchlist: async () => {
    try {
      const r = await api.get<{ symbols: string[] }>("/watchlist");
      set({ watchlist: r.data.symbols });
    } catch {
      /* backend offline */
    }
  },

  watchAdd: async (s) => {
    await api.post("/watchlist", { symbol: s.toUpperCase() });
    await get().loadWatchlist();
  },

  watchRemove: async (s) => {
    await api.del(`/watchlist/${s}`);
    await get().loadWatchlist();
  },
}));
