# QUANT//TERMINAL

> Institutional-feel quant terminal in the browser — Bloomberg-style verb commands,
> realtime crypto tape, candlesticks with indicators, screener, macro panel and
> portfolio risk (VaR · Sharpe · correlation). **Free data sources only, keyless boot.**

```
┌──────────────────────────────────────────────────────────────────┐
│ > AAPL DES · GP BBCA.JK · WEI · PORT ADD AAPL 100 190 · NEWS TSLA│
├──────────────────────────────────────────────────────────────────┤
│ ● BTC 104,320 +1.24%   ETH 3,912 -0.42%   AAPL 229.61 +0.87% …   │
├────────────┬─────────────────────────────────────────────────────┤
│ WATCHLIST  │  AAPL  6M  candles · VOL · EMA20 · EMA50 · RSI14    │
│ AAPL  229.6│  ┌───────────────────────────────────────────────┐  │
│ BBCA.JK 8,7│  │            canvas candlestick chart           │  │
│ BBRI.JK 4,1│  └───────────────────────────────────────────────┘  │
│ TLKM.JK 2,4│ ──────────────────── FUNCTION DOCK ──────────────── │
│            │  DES │ FA │ GP │ NEWS │ PORT │ WEI │ SCR │ HELP    │
├────────────┴─────────────────────────────────────────────────────┤
│ WS ●LIVE · API 42ms · data: yfinance/finnhub/fred/binance        │
└──────────────────────────────────────────────────────────────────┘
```

| Layer | Stack |
| --- | --- |
| Frontend | Vite · React 18 · TypeScript · Tailwind CSS · **lightweight-charts** (canvas candles) · **@tanstack/react-virtual** · zustand |
| Backend | Python **FastAPI** · httpx (async) · websockets · stdlib JSON (numpy-aware renderer) |
| Data (free) | **yfinance** (global equities + IDX `.JK`) · **Finnhub** news (optional key) · **FRED** macro (optional key) · **Binance public WebSocket** (crypto realtime) |
| Storage | **SQLite (WAL)** app state + OHLCV candle cache (stdlib, Vercel-bundle-safe) |
| Resilience | **stale-while-revalidate** TTL cache (never block on a rate limit) · single-flight background refresh · rAF-batched WS ticks · lazy-loaded function panels |

---

## 1 · Clone & configure

```bash
git clone https://github.com/farisabqory1212-byte/quant-project.git
cd quant-project

# optional API keys (terminal works fully without them)
cp .env.example backend/.env
#   FINNHUB_API_KEY=...      -> https://finnhub.io/register        (news)
#   FRED_API_KEY=...         -> https://fredaccount.stlouisfed.org/apikeys (WEI macro)
#   ALPHAVANTAGE_API_KEY=... -> https://www.alphavantage.co/support/#api-key (spare)
```

## 2 · Backend (FastAPI)

```bash
cd backend
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# one-shot DB initializer: SQLite (WAL) tables (app state + ohlcv cache)
# + seeds the default watchlist. Safe to re-run.
python scripts/init_db.py

uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
# API  -> http://127.0.0.1:8000/api/health
cd ..
```

## 3 · Frontend (Vite — at the repo root)

```bash
npm install
npm run dev
# UI -> http://localhost:5173   (Vite proxies /api and /ws to :8000)

npm run build   # type-check + production build in dist/
```

Production mode without the dev proxy: serve `dist/` and set `VITE_API_BASE`, or
point the Vite `server.proxy` targets in `vite.config.ts` at your host.

## 4 · Go live (deploy)

**Recommended: Vercel** (free Hobby plan). One project serves everything:
static frontend on the CDN + FastAPI as a single Python serverless function
(Fluid compute). The whole app — Vite UI, `api/index.py` function and the
`backend/` package — lives at the **repository root**, so the import wizard
works with all defaults; `vercel.json` takes care of the rest.

### Deploy on Vercel (free)

1. Code is already on GitHub: `farisabqory1212-byte/quant-project`.
2. Go to [vercel.com/new](https://vercel.com/new) → **Import Git Repository**
   → pick `quant-project`.
3. Vercel reads `vercel.json` + root `requirements.txt` + `.python-version`
   automatically. Leave **Framework Preset / Root Directory / Build / Output**
   untouched — no override needed. Click **Deploy**.
4. First build takes ~2-3 min (npm install + Vite build + Python deps). Live at
   `https://quant-project-xxxx.vercel.app`.
5. Optional env vars (Project → Settings → Environment Variables):
   `FINNHUB_API_KEY`, `FRED_API_KEY`. The app runs keyless without them.

Notes on the Hobby plan:
- **Cold starts**: after ~minutes of inactivity the first request can take
  5-20 s (imports pandas/yfinance + fetches fresh quotes). Fluid compute
  keeps the instance warm and concurrent while traffic continues.
- **State is per-instance**: watchlist/positions live in SQLite under `/tmp`,
  which resets when the function instance recycles or redeploys. For durable
  state, move storage to Vercel Postgres / Upstash Redis later.
- Serverless limits apply (250 MB uncompressed bundle, max 60 s per request —
  already set in `vercel.json`).

### Docker anywhere (alternative)

```bash
docker build -t quant-terminal .
docker run -p 8000:8000 -v $(pwd)/data:/data quant-terminal
# optional keys: -e FINNHUB_API_KEY=... -e FRED_API_KEY=...
# live at http://localhost:8000
```

Works the same on Railway, Fly.io, Cloud Run, Koyeb, Hugging Face Spaces
(Docker) — any container host. `PORT` and `DATA_DIR` are env-driven. This
single-container mode also keeps WebSocket crypto ticks (`/ws/stream`) alive,
which the Vercel serverless build does not guarantee.

---

## Command reference (the whole product is one input line)

| Command | Function |
| --- | --- |
| `AAPL DES` (or `DES AAPL`, or bare `AAPL`) | Security description + key stats |
| `AAPL FA` | Fundamentals: ratios + annual statements |
| `GP BBCA.JK` | Fullscreen candlestick chart + RSI |
| `AAPL NEWS` | Headlines (Finnhub → yfinance fallback) |
| `WEI` | World economic indicators (FRED) |
| `PORT` | Portfolio risk: VaR, Sharpe, Sortino, max DD, beta, correlation heatmap |
| `PORT ADD AAPL 100 190.25` | Add 100 shares @ 190.25 |
| `PORT DEL AAPL` / `PORT CLEAR` | Remove position(s) |
| `WATCH ADD BBRI.JK` / `WATCH DEL NVDA` | Edit watchlist |
| `SCR tech` / `SCREENER` | Screen US + IDX universe (sector, max P/E, min yield) |
| `/` focuses the bar · `↑/↓` history · `Tab` complete | Keyboard-first |

Chart toggles: `VOL EMA20 EMA50 SMA200 BB(20,2) RSI14`; ranges `1D 5D 1M 6M YTD 1Y 5Y MAX`.

---

## Architecture

```
browser (Vite/React/TS/Tailwind)
  command grammar -> zustand store -> lazy function panels
  lightweight-charts canvas  |  tanstack-virtual rails
  WS /ws/stream -> buffer -> requestAnimationFrame flush (1 render/frame max)
      │ /api (proxied)                    │ /ws
FastAPI (stdlib json) ──────────────────────
  SWR cache   fresh→serve · stale→serve+bg-refresh · miss→single-flight fetch
  routers     quote · market(GP) · fa · macro(WEI) · screener · portfolio · watchlist
  analytics   numpy/pandas: VaR(hist+param) · CVaR · Sharpe · Sortino · MDD · beta · corr
  providers   yfinance(to_thread, batch) · finnhub · fred · binance-ws hub (auto-reconnect)
      │                                   │
SQLite (WAL): watchlist/positions      ohlcv: candle cache table
              settings                 (per symbol+interval partitions)
```

**Why it opens instantly:** any row you have looked at before is served from
memory/SQLite in milliseconds; providers are only touched when the TTL
expires, and then only in the background while stale data keeps rendering
(see `DESIGN_RULES.md` §NFR and `PRD.md` §4).

## Data sources & limits

| Source | Used for | Free-tier reality | Strategy |
| --- | --- | --- | --- |
| yfinance | quotes, candles, fundamentals, IDX `.JK` | unofficial, burst-throttled | batch calls, 15s–6h TTLs, SQLite persistence |
| Finnhub | company/market news | 60 req/min (`429` past) | 5-min TTL + yfinance fallback |
| FRED | macro series (WEI) | free key | 6-h TTL snapshot |
| Binance WS | crypto + EUR tape | public, auto-reconnect | single combined stream, backoff |

## Project structure

```
quant-project/                 # everything at the root -> Vercel-proof
├── DESIGN_RULES.md        # binding anti-slop UI contract (obsidian/amber/cyan)
├── PRD.md                 # research findings + requirements (OpenBB/Fincept-derived)
├── .env.example
├── vercel.json            # build + rewrites (/api/*, /ws/* -> api/index.py)
├── requirements.txt       # Python deps for the Vercel function (no uvicorn)
├── api/
│   └── index.py           # Vercel Python entrypoint (ASGI -> backend app)
├── backend/
│   ├── requirements.txt
│   ├── scripts/init_db.py        # SQLite WAL initializer (app state + ohlcv)
│   └── app/
│       ├── main.py               # FastAPI app, lifespan, CORS, timing
│       ├── config.py  db.py  cache.py  utils.py
│       ├── providers/            # yfinance · finnhub · fred · binance_ws · universe
│       ├── routers/              # quote · market · fundamentals · macro · screener
│       │                         # portfolio · watchlist · stream(ws)
│       └── analytics/risk.py     # vectorized risk metrics
├── index.html  package.json  vite.config.ts  tailwind.config.js  postcss.config.js
└── src/                   # Vite app at the repository root
    ├── App.tsx  main.tsx  index.css
    ├── store/terminal.ts     # zustand + command execution
    ├── lib/                  # commands grammar · indicators · formatting
    ├── hooks/                # useApi (soft-poll) · useLiveStream (rAF batching)
    ├── api/client.ts
    └── components/           # CommandBar · TickerTape · Watchlist · ChartPanel
                              # DesPanel · FundamentalsPanel · NewsPanel · MacroPanel
                              # PortfolioPanel · ScreenerPanel · HelpPanel · StatusBar
```

## Extending

- **New verb**: add to `lib/commands.ts` (`VERBS`, `VIEW_FOR_VERB`), add a panel in
  `src/components/`, lazy-load it in `App.tsx`. Backend: new router file, include in
  `main.py`, wrap fetches in `cache.get_or_fetch`.
- **New provider**: implement async functions in `app/providers/`, raise `HTTPException`
  on hard failure; routers decide degradation.

## Disclaimer

Data comes from free unofficial sources and may be delayed or wrong. This is a
research/education tool — **not investment advice**, no trading execution.

## License

MIT — see [LICENSE](LICENSE).
