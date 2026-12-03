# PRD.md — QUANT//TERMINAL Product Requirements Document

Version 0.1.0 · Status: implemented (M1–M4) · Owner: farisabqory1212-byte

---

## 1. Research findings (conducted before writing any code)

### 1.1 OpenBB (open-source investment research platform)

- **Architecture**: a Python *Platform* built on a **Router** pattern (namespaced endpoints such as `equity/price/history`, `news/company`) and a **Provider Interface** that standardizes vendor data (yfinance, FMP, Polygon, FRED…) behind one output schema. The same platform exposes both a Python interface and a **REST API**.
- **OpenBB Workspace / Terminal Pro**: widget-based UI; backends integrate by exposing a `widgets.json` generated from the OpenAPI schema — i.e., **data apps, not monoliths**. OpenBB owns no data; users bring vendor keys.
- **Legacy OpenBB Terminal (v3)** proved the killer interaction model: fast command-driven menus where the user chains a ticker + verb (`/stocks/load TSLA/desc`).

**What we adopted:** provider abstraction + uniform output envelope; REST-first; command-verb interaction as the *primary* UI (not a gimmick); key-optional provider tiers.

### 1.2 Fincept Terminal (open financial terminal, AGPL-3.0)

- Marketed as "institutional-grade analytics… unlimited data connectivity": **modular desks** (Dashboard, Markets, Equity Research, Portfolio, News, Economics, Backtesting, Equity Screener…), local **SQLite caching** for speed, embedded Python analytics (yfinance/pandas), bring-your-own-API-keys.
- Its distribution lesson: one core, many modules; the terminal feel comes from *density + tabbed functions*, not from visuals.

**What we adopted:** module-per-function desk (our dock tabs), local-first storage (SQLite/DuckDB), key-optional free data, screener + portfolio + macro as first-class modules.

### 1.3 Bloomberg Terminal (interaction & design reference)

- Verb system: `DES` description · `FA` financial analysis · `GP` graph price · `WEI` world economic indices · `PORT` portfolio analytics · `NEWS` news. Ticker + verb + one key is the fastest known command grammar in finance.
- Design language: amber-on-black monospace, hairline grid, zero decoration (see `DESIGN_RULES.md`).

**What we adopted:** the exact six verbs above as the product's command surface.

### 1.4 Free-tier constraints (measured/documented)

| Source | Limit | Mitigation |
| --- | --- | --- |
| yfinance (Yahoo) | unofficial; IP-based throttling on bursts | batch downloads, long TTLs, DuckDB persistence, SWR |
| Finnhub free | 60 calls/min and 30 calls/s; `429` beyond | news only, 5-min TTL, yfinance fallback |
| FRED | free key, generous | 6-h TTL snapshot |
| Binance WS | public, 1024 streams/conn, 300 conn/5min | single combined connection, reconnect+backoff |

---

## 2. Product definition

**Vision.** A zero-cost, instant-opening quant terminal in the browser that feels like a
Bloomberg keyboard workflow: type `BBCA.JK GP`, get the chart before you blink — even on a
rate-limited free API — because everything is served stale-while-revalidate from local stores.

**Personas.**
- *Retail quant (ID/global)* — watches IDX `.JK` + US mega caps, checks VaR/Sharpe before sizing.
- *Macro-curious trader* — wants CPI/rates/USD at a glance (WEI) next to crypto tape.
- *Developer* — wants a clean FastAPI + Vite codebase to extend with new verbs.

**Non-goals (v0.1):** order execution, auth/multi-user, mobile layout, LLM integration, alerts, websockets from Yahoo (not available) — polled quotes stand in.

---

## 3. Functional requirements

| ID | Module | Requirement | Acceptance criteria |
| --- | --- | --- | --- |
| FR-1 | Commands | Ticker+verb grammar, order-free: `AAPL DES`, `GP BBRI.JK`, `WEI`, `PORT ADD AAPL 100 190`, `WATCH ADD NVDA`, `SCR tech`, `HELP` | Parser routes all forms; history via ↑/↓; `/` focuses bar; unknown text → screener |
| FR-2 | DES | Security description: identity, sector/industry, mkt cap, P/E, P/B, div yield, beta, 52w, margins, ROE, summary | Renders ≤1s from cache; badge FRESH/CACHED |
| FR-3 | FA | Ratios grid + annual income/balance/cashflow tables | 4 year columns where available; NaN → `—` |
| FR-4 | GP | Candlesticks + volume + EMA20/50 + SMA200 + Bollinger(20,2) + synced RSI(14) pane; ranges 1D 5D 1M 6M YTD 1Y 5Y MAX | Canvas-rendered (lightweight-charts); range switch <300ms from store |
| FR-5 | WEI | FRED panel: CPI, Fed Funds, UNRATE, 10Y, GDP, USD index, USD/EUR, HY OAS — value, Δd/d, YoY, sparkline | Works keyless-notice when `FRED_API_KEY` missing |
| FR-6 | PORT | Positions CRUD + portfolio risk: ann return/vol, Sharpe, Sortino, max DD, VaR hist/param, CVaR, beta vs S&P, correlation heatmap | Weighted portfolio returns aligned on common calendar; live P&L per position |
| FR-7 | NEWS | Company headlines; Finnhub when keyed, yfinance fallback keyless | Provider badge shown |
| FR-8 | Watchlist | Left rail, virtualized (tanstack), live crypto ticks + 15s quotes, inline add/remove | 100 symbols scroll at 60fps |
| FR-9 | Screener | Filter built-in US+IDX universe by text/sector/max P/E/min yield | Snapshot cached 30min, rebuilt in background |
| FR-10 | Ticker tape | Marquee of crypto (WS) + equities (poll), pauses on hover, click sets symbol | Updates batched per animation frame |

## 4. Non-functional requirements

| ID | Requirement | Target |
| --- | --- | --- |
| NFR-1 | Perceived instant-open | First paint < 1s; any previously-visited symbol renders from SQLite/DuckDB/memory with **zero** provider calls |
| NFR-2 | Rate-limit resilience | Provider hit only when cache older than TTL; background refresh single-flighted per key; stale data always served |
| NFR-3 | CPU discipline | WebSocket ticks buffered and flushed once per `requestAnimationFrame`; no per-tick React renders |
| NFR-4 | Lazy loading | Non-chart function panels ship as separate chunks (`React.lazy`); first paint loads core only |
| NFR-5 | TTL policy | quotes 15s · intraday candles 60s · daily candles 15min · news 5min · fundamentals/des 6h · macro 6h · screener 30min |
| NFR-6 | Uniform envelope | Every endpoint returns `{data, meta:{fresh, ts, provider?, …}}` — UI renders freshness truthfully |
| NFR-7 | Keyless boot | App fully usable with no API keys (yfinance + Binance); keys enrich (Finnhub news, FRED macro) |

---

## 5. Architecture

```
┌──────────────────────────── browser ────────────────────────────┐
│ Vite + React 18 + TS + Tailwind                                 │
│  CommandBar ── grammar (lib/commands) ── store (zustand)        │
│  TickerTape/Watchlist ── @tanstack/react-virtual                │
│  ChartPanel ── lightweight-charts (canvas) + indicators (local) │
│  useLiveStream ── WS buffer ── requestAnimationFrame flush       │
│  useApi ── fetch + soft poll (SWR-friendly)                     │
└───────────────┬─────────────────────────────┬───────────────────┘
        /api (HTTP, proxied)            /ws/stream (WS)
┌───────────────▼─────────────────────────────▼───────────────────┐
│ FastAPI + orjson responses                                      │
│  routers: quote · market(GP) · fundamentals(FA) · macro(WEI)    │
│           screener · portfolio(PORT) · watchlist · stream       │
│  SWRCache: fresh→serve · stale→serve+bg-refresh · miss→fetch    │
│  analytics/risk.py: numpy/pandas VaR·Sharpe·Sortino·DD·corr     │
│  providers: yfinance(async to_thread) · finnhub · fred          │
│             binance_ws (upstream fanout hub)                    │
└───────────────┬─────────────────────────────┬───────────────────┘
        SQLite (WAL)                    DuckDB
        watchlist · positions           ohlcv(symbol,interval,ts)
        settings                        vectorized closes for risk
```

Data path for `GP BBCA.JK` (cold): command → chart fetch → SWR miss → yfinance → persist DuckDB → cache → canvas. (warm): SWR fresh hit → canvas, provider untouched. (rate-limited): SWR stale hit → old candles instantly, single background refresh retries with stale serving on failure.

---

## 6. API surface

| Method | Path | Module | Notes |
| --- | --- | --- | --- |
| GET | `/api/quote?symbols=` | tape/watchlist | 30-symbol cap, batch yf.download |
| GET | `/api/des/{symbol}` | DES | 6h TTL |
| GET | `/api/fa/{symbol}` | FA | statements + ratios |
| GET | `/api/candles?symbol=&range=` | GP | range: 1D 5D 1M 6M YTD 1Y 5Y MAX |
| GET | `/api/candles/from-store` | GP | DuckDB-only debug read |
| GET | `/api/risk/summary?symbol=&range=` | risk | single-asset card |
| GET | `/api/macro`, `/api/macro/{sid}` | WEI | FRED snapshot/detail |
| GET | `/api/news?symbol=&limit=` | NEWS | provider auto-fallback |
| GET | `/api/screener?q=&sector=&max_pe=&min_yield=` | SCREENER | universe snapshot |
| GET/POST/DELETE | `/api/portfolio/…` | PORT | positions CRUD + `/risk` |
| GET/POST/DELETE | `/api/watchlist…` | WATCH | SQLite-backed |
| WS | `/ws/stream` | tape | snapshot then live ticks |
| GET | `/api/health` | ops | cache stats, provider status |

---

## 7. Storage schemas

SQLite (`state.db`, WAL):
```sql
watchlist(symbol TEXT PK, sort INT, added_at TEXT);
positions(id PK AUTOINC, symbol TEXT, qty REAL, entry_price REAL, added_at TEXT);
settings(key TEXT PK, value TEXT);
```
DuckDB (`market.duckdb`):
```sql
ohlcv(symbol VARCHAR, interval VARCHAR, ts BIGINT, open DOUBLE, high DOUBLE,
      low DOUBLE, close DOUBLE, volume DOUBLE, PRIMARY KEY(symbol, interval, ts));
```

## 8. Milestones

| M | Scope | Status |
| --- | --- | --- |
| M1 | Design rules research + PRD research | done |
| M2 | Backend: FastAPI, SWR cache, SQLite/DuckDB, providers, risk analytics | done |
| M3 | Frontend: command bar, tape, watchlist, chart, DES/FA/NEWS/WEI/PORT/SCR | done |
| M4 | Docs: README runbook, .env template, init scripts | done |
| M5 | Backlog: OpenBB-style `widgets.json` endpoint; asset news without symbol; alerts; multi-watchlists; auth; Docker compose | open |

## 9. Risks & mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| yfinance IP throttle / breakage | quotes/candles stale | SWR + DuckDB persistence + Alpha Vantage fallback slot in `.env` |
| Finnhub 429 | news gaps | yfinance news fallback, 5-min TTL |
| Binance geo-block | tape crypto frozen | status badge `WS OFFLINE`, auto-reconnect backoff |
| FRED key missing | WEI empty | explicit setup hint panel (honest empty state) |
| Yahoo unofficial data | correctness | freshness badges + disclaimer in status bar; not investment advice |
