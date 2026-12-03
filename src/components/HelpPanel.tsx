/** HELP — command reference. */
const COMMANDS: [string, string][] = [
  ["<TICKER> DES  |  DES <TICKER>", "Security description & key stats"],
  ["<TICKER> FA    |  FA <TICKER>", "Fundamentals: ratios + annual statements"],
  ["<TICKER> GP    |  GP <TICKER>", "Price graph: candles + EMA/SMA/BB + RSI"],
  ["<TICKER> NEWS  |  NEWS <TICKER>", "Company headlines (Finnhub / yfinance)"],
  ["WEI", "World economic indicators (FRED)"],
  ["PORT", "Portfolio risk: VaR, Sharpe, drawdown, correlation"],
  ["PORT ADD <SYM> <QTY> <ENTRY>", "Add position — e.g. PORT ADD BBCA.JK 100 8700"],
  ["PORT DEL <SYM>  |  PORT CLEAR", "Remove position(s)"],
  ["WATCH ADD <SYM>  |  WATCH DEL <SYM>", "Edit the left-rail watchlist"],
  ["SCR <text>  |  SCREENER", "Screen the US + IDX universe"],
  ["<TICKER>", "Bare ticker = DES"],
  ["<free text>", "Anything else = screener query"],
  ["/ (slash)", "Focus the command bar"],
  ["↑ / ↓", "Walk command history"],
];

export default function HelpPanel() {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto p-2">
      <div className="mb-2 text-sm font-semibold text-amber">COMMAND REFERENCE</div>
      <table className="w-full max-w-3xl">
        <tbody>
          {COMMANDS.map(([cmd, desc]) => (
            <tr key={cmd} className="border-b border-obsidian-soft">
              <td className="num w-72 px-2 py-1 align-top text-term">{cmd}</td>
              <td className="px-2 py-1 align-top text-xs text-ink-mid">{desc}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 max-w-3xl text-2xs leading-relaxed text-ink-low">
        Free data only: yfinance (global equities + IDX .JK), Finnhub news (optional key), FRED macro
        (optional key), Binance public WebSocket (crypto realtime). Quotes/candles are served
        stale-while-revalidate — the terminal never blocks on a rate-limited provider.
      </div>
    </div>
  );
}
