export type Verb = "DES" | "FA" | "GP" | "WEI" | "PORT" | "NEWS" | "SCR" | "HELP" | "WATCH" | "OPT" | "SIM" | "AN" | "MC" | "ANALYTICS";

export interface Command {
  verb: Verb;
  ticker?: string;
  sub?: "ADD" | "DEL" | "CLEAR";
  args: string[];
  query?: string;
}

const VERBS = new Set([
  "DES", "FA", "GP", "WEI", "PORT", "NEWS", "SCR", "SCREENER", "HELP", "WATCH", "?",
  "OPT", "SIM", "MC", "AN", "ANALYTICS",
]);
const TICKER_RE = /^[A-Z0-9.\-^]{1,12}$/;
const SUBS = new Set(["ADD", "DEL", "CLEAR"]);

/**
 * Command grammar (order-free, Bloomberg-style):
 *   AAPL DES | DES AAPL     ticker + verb, either order
 *   GP BBCA.JK | BBCA.JK GP chart
 *   OPT AAPL | AAPL OPT     options chain + IV surface
 *   SIM | SIM NVDA          Monte Carlo simulation (GBM/Heston/Merton/GARCH/OU)
 *   AN | AN MSFT            statistical analytics pack
 *   WEI                     macro dashboard
 *   PORT                    portfolio risk
 *   PORT ADD AAPL 100 150.5 | PORT DEL AAPL | PORT CLEAR
 *   WATCH ADD BBRI.JK | WATCH DEL NVDA
 *   SCR tech | SCREENER     screener (free text = query)
 *   AAPL                    bare ticker -> DES
 *   some free text          -> screener query
 */
export function parseCommand(raw: string): Command | null {
  const tokens = raw.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;
  if (tokens[0] === "?") return { verb: "HELP", args: [] };

  const norm = (t: string) => (t === "SCREENER" ? "SCR" : t);

  if (VERBS.has(tokens[0])) {
    const verb = norm(tokens[0]) as Verb;
    const rest = tokens.slice(1);
    const sub = (rest.find((t) => SUBS.has(t)) || undefined) as Command["sub"];
    const ticker = rest.find((t) => TICKER_RE.test(t) && !SUBS.has(t) && !(verb === "PORT" && (t === "ADD" || t === "DEL")));
    const args = rest.filter((t) => t !== ticker && t !== sub);
    const query = (verb === "SCR" || verb === "NEWS") && !ticker ? rest.join(" ") : undefined;
    return { verb, ticker, sub, args, query };
  }

  if (TICKER_RE.test(tokens[0])) {
    const rest = tokens.slice(1);
    if (rest.length && VERBS.has(rest[0])) {
      const verb = norm(rest[0]) as Verb;
      const args = rest.slice(1);
      const sub = args.find((t) => SUBS.has(t)) as Command["sub"] | undefined;
      return { verb, ticker: tokens[0], sub, args };
    }
    return { verb: "DES", ticker: tokens[0], args: rest };
  }

  return { verb: "SCR", args: [], query: tokens.join(" ") };
}

export const VIEW_FOR_VERB: Record<Verb, string> = {
  DES: "DES",
  FA: "FA",
  GP: "CHART",
  OPT: "OPT",
  SIM: "SIM",
  MC: "SIM",
  AN: "AN",
  ANALYTICS: "AN",
  WEI: "WEI",
  PORT: "PORT",
  NEWS: "NEWS",
  SCR: "SCR",
  HELP: "HELP",
  WATCH: "DES",
};

export const VERB_LIST = ["DES", "FA", "GP", "OPT", "SIM", "AN", "WEI", "PORT", "NEWS", "SCR", "WATCH", "HELP"];
