/** HELP — command reference. */
const COMMANDS: [string, string][] = [
  ["Ctrl+K  |  /", "Instant symbol search palette (TradingView-style)"],
  ["<TICKER> DES  |  DES <TICKER>", "Security description & key stats"],
  ["<TICKER> FA    |  FA <TICKER>", "Fundamentals: ratios + annual statements"],
  ["<TICKER> GP    |  GP <TICKER>", "Price graph: candles + EMA/SMA/BB + RSI"],
  ["<TICKER> OPT   |  OPT <TICKER>", "Options chain, IV smile, 3D vol surface, Greeks calculator"],
  ["<TICKER> SIM   |  SIM", "Monte Carlo: GBM · Heston · Merton · GARCH(1,1) · OU"],
  ["<TICKER> AN    |  AN", "Stat pack: CAGR, vol paths, VaR/CVaR, beta, CAPM"],
  ["<TICKER> NEWS  |  NEWS <TICKER>", "Company headlines (Finnhub / yfinance)"],
  ["WEI", "World economic indicators (FRED)"],
  ["PORT", "Portfolio risk: VaR, Sharpe, drawdown, correlation"],
  ["PORT ADD <SYM> <QTY> <ENTRY>", "Add position — e.g. PORT ADD BBCA.JK 100 8700"],
  ["PORT DEL <SYM>  |  PORT CLEAR", "Remove position(s)"],
  ["WATCH ADD <SYM>  |  WATCH DEL <SYM>", "Edit the left-rail watchlist"],
  ["SCR <text>  |  SCREENER", "Screen the US + IDX universe"],
  ["<TICKER>", "Bare ticker = DES"],
  ["<free text>", "Anything else = screener query"],
  ["↑ / ↓", "Walk command history"],
];

const PANELS: [string, string][] = [
  ["Full-page modules", "Every tab opens its own full-height page — OPT, SIM, AN, PORT, DES, FA, NEWS, WEI, SCR, HELP each get the whole content area; GP switches to the full-page chart"],
  ["SEARCH palette", "Debounced Yahoo search across Stocks/ETFs/Crypto/Forex/Indices/Commodities with live price preview; ENTER loads the ticker across all modules, + adds it to the watchlist"],
  ["WATCHLIST rail", "Pin (▪) to top, flag (●), group chips, per-row sparkline, live price + change; CSV export; list persists locally and re-syncs the backend after cold starts"],
  ["OPT", "Around-the-money chain with engine-computed BSM Greeks, IV smile per expiry, pseudo-3D volatility surface (moneyness × expiry), instant Greeks calculator (BSM + CRR American binomial)"],
  ["SIM", "Monte Carlo calibrated on the selected ticker's history: percentile fan chart P5-P95, terminal histogram, horizon VaR/CVaR, P(profit); controls for paths, horizon, seed, antithetic variates"],
  ["AN", "CAGR/Sharpe/Sortino/MaxDD, skew & excess kurtosis, historical + parametric VaR, CVaR, beta vs ^GSPC and CAPM implied expected return, rolling vs EWMA volatility, return histogram"],
  ["PORT + Markowitz", "Efficient frontier, max-Sharpe and min-vol weights from the live risk-free curve, per-asset expected returns/vols, correlation heatmap; CSV + PDF export"],
];

export default function HelpPanel() {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto p-2">
      <div className="mb-2 text-sm font-semibold text-amber">COMMAND REFERENCE</div>
      <table className="w-full max-w-4xl">
        <tbody>
          {COMMANDS.map(([cmd, desc]) => (
            <tr key={cmd} className="border-b border-obsidian-soft">
              <td className="num w-72 px-2 py-1 align-top text-term">{cmd}</td>
              <td className="px-2 py-1 align-top text-xs text-ink-mid">{desc}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mb-2 mt-4 text-sm font-semibold text-amber">FUNCTION PANELS</div>
      <table className="w-full max-w-4xl">
        <tbody>
          {PANELS.map(([cmd, desc]) => (
            <tr key={cmd} className="border-b border-obsidian-soft">
              <td className="w-40 px-2 py-1 align-top text-2xs uppercase tracking-wider text-amber">{cmd}</td>
              <td className="px-2 py-1 align-top text-xs text-ink-mid">{desc}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-3 max-w-4xl text-2xs leading-relaxed text-ink-low">
        Data stack — yfinance (equities, ETFs, FX, indices, futures, crypto pairs, options chains; search with
        cookie/crumb plumbing), Binance public WebSocket (crypto realtime), FRED macro (optional key), Finnhub news
        (optional key), risk-free curve cascading FRED → Yahoo Treasury proxies (^IRX/^TNX/^TYX) → constants.
        Quant engine — NumPy: Black-Scholes-Merton + CRR trees, GARCH(1,1) MLE (Nelder-Mead), Heston
        full-truncation Euler, Merton jump-diffusion, Ornstein-Uhlenbeck, Markowitz projected-gradient
        optimization, RiskMetrics EWMA. Every quote/candle serves stale-while-revalidate — the terminal never
        blocks on a rate-limited provider. Selection, watchlist (pin/flag/groups) and layout persist across
        reloads; CSV + PDF export on every data panel.
      </div>
    </div>
  );
}
