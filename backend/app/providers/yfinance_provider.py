"""yfinance provider - global equities + IDX (.JK).

All calls are sync (yfinance is sync) and dispatched to threads with
asyncio.to_thread so the event loop never blocks. Every function is
fail-loud: routers decide how to degrade.
"""
import asyncio
import os
import re

import pandas as pd
import yfinance as yf


def _cache_dir() -> str:
    """Writable location for yfinance's TzCache/CookieCache.

    On Vercel the repo FS is read-only - yfinance's default
    ~/.cache/py-yfinance fails with "[Errno 30] Read-only file system" on
    every request. /tmp persists for the lifetime of a warm Fluid
    instance, so cookies fetched for Yahoo's quoteSummary endpoints are
    reused across invocations instead of re-fetched (and re-failed) each
    time.
    """
    if os.getenv("VERCEL"):
        d = "/tmp/qtx-yf-cache"
    else:
        d = os.path.join(
            os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
            ".yf-cache",
        )
    try:
        os.makedirs(d, exist_ok=True)
    except OSError:
        import tempfile
        d = os.path.join(tempfile.gettempdir(), "qtx-yf-cache")
        os.makedirs(d, exist_ok=True)
    return d


yf.set_tz_cache_location(_cache_dir())


def _harden_tz_cache() -> None:
    """Widen the tz-cache write window for concurrent serverless requests.

    yfinance's TzCache is a peewee SQLite DB (tkr-tz.db) that every download
    thread touches on first sight of a symbol. Concurrent API requests on
    Vercel (screener builds, watchlist quote batches, search previews - each
    with yfinance-internal threads) raced on it with peewee's default 5 s
    busy timeout, surfacing as OperationalError('database is locked') and
    killing whole quote batches. Swap in the same WAL SqliteDatabase with a
    30 s busy timeout BEFORE the first yfinance call; best-effort by design.
    """
    try:
        from yfinance import cache as _yfc

        if _yfc._TzDBManager._db is None:
            _yfc._TzDBManager._db = _yfc._peewee.SqliteDatabase(
                os.path.join(_cache_dir(), "tkr-tz.db"),
                pragmas={"journal_mode": "wal", "cache_size": -64, "busy_timeout": 30000},
                timeout=30,
            )
    except Exception:
        pass  # yfinance recreates its own cache if this ever fails


_harden_tz_cache()

RANGE_MAP = {
    "1D": ("1d", "5m"), "5D": ("5d", "15m"), "1M": ("1mo", "1h"),
    "6M": ("6mo", "1d"), "YTD": ("ytd", "1d"), "1Y": ("1y", "1d"),
    "5Y": ("5y", "1wk"), "MAX": ("max", "1mo"),
}

# Crypto ticks from the Binance hub use exchange-native ids (BTCUSDT);
# Yahoo only knows them as BTC-USD style pairs. Without this mapping every
# click on a crypto tape item 404s on Yahoo (seen in production for SOLUSDT).
_CRYPTO_USDT = re.compile(r"^([A-Z0-9]{2,10})USDT$")
_CRYPTO_FX = {"EURUSDT": "EURUSD=X"}  # fiat proxy -> FX rate pair


def yahoo_symbol(symbol: str) -> str:
    """Map terminal symbols to Yahoo Finance symbols."""
    s = symbol.upper()
    if s in _CRYPTO_FX:
        return _CRYPTO_FX[s]
    m = _CRYPTO_USDT.match(s)
    if m:
        return f"{m.group(1)}-USD"
    return s


def _f(v, default: float = 0.0) -> float:
    """NaN-safe float: Yahoo rows regularly carry NaN volume/high/low."""
    try:
        if v is None or pd.isna(v):
            return default
    except (TypeError, ValueError):
        pass
    return float(v)


async def _t(fn, *args, **kwargs):
    return await asyncio.to_thread(fn, *args, **kwargs)


# ----------------------------------------------------------------- quotes ---

def _quotes_sync(symbols: list[str]) -> dict:
    yahoo_of = {s: yahoo_symbol(s) for s in symbols}
    df = yf.download(
        list(yahoo_of.values()), period="5d", interval="1d", group_by="ticker",
        auto_adjust=False, progress=False, threads=True,
    )
    out: dict = {}
    for s, y in yahoo_of.items():
        try:
            sub = df[y].dropna(how="all").dropna(subset=["Close"])
            if sub.empty:
                out[s] = None
                continue
            last = sub.iloc[-1]
            prev = sub.iloc[-2] if len(sub) >= 2 else last
            close = _f(last["Close"])
            pc = _f(prev["Close"], default=close) or close
            out[s] = {
                "symbol": s,
                "price": round(close, 4),
                "prev_close": round(pc, 4),
                "change": round(close - pc, 4),
                "change_pct": round((close / pc - 1) * 100, 2) if pc else 0.0,
                "high": round(_f(last["High"]), 4) or None,
                "low": round(_f(last["Low"]), 4) or None,
                "volume": _f(last["Volume"]),
                "ts": int(sub.index[-1].timestamp()),
            }
        except Exception:
            out[s] = None
    return out


async def quotes(symbols: list[str]) -> dict:
    symbols = [s.upper() for s in symbols]
    return await _t(_quotes_sync, symbols)


# ---------------------------------------------------------------- history ---

def _history_sync(symbol: str, period: str, interval: str) -> list[dict]:
    df = yf.Ticker(yahoo_symbol(symbol)).history(
        period=period, interval=interval, auto_adjust=False
    )
    df = df.dropna(subset=["Open", "High", "Low", "Close"])
    candles = []
    for idx, row in df.iterrows():
        ts = int(idx.timestamp())
        candles.append({
            "time": ts,
            "open": float(row["Open"]),
            "high": float(row["High"]),
            "low": float(row["Low"]),
            "close": float(row["Close"]),
            "volume": _f(row["Volume"]),
        })
    return candles


async def history(symbol: str, rng: str = "6M") -> tuple[list[dict], str]:
    period, interval = RANGE_MAP.get(rng.upper(), ("6mo", "1d"))
    candles = await _t(_history_sync, symbol.upper(), period, interval)
    return candles, interval


# ------------------------------------------------------------ description ---

DESC_FIELDS = [
    "longName", "shortName", "symbol", "exchange", "quoteType", "currency",
    "country", "sector", "industry", "website", "longBusinessSummary",
    "fullTimeEmployees", "marketCap", "trailingPE", "forwardPE", "priceToBook",
    "dividendYield", "beta", "fiftyTwoWeekHigh", "fiftyTwoWeekLow",
    "averageVolume", "profitMargins", "returnOnEquity", "revenueGrowth",
]


def _desc_sync(symbol: str) -> dict:
    info = yf.Ticker(yahoo_symbol(symbol)).info or {}
    out = {}
    for k in DESC_FIELDS:
        v = info.get(k)
        if v is not None:
            if isinstance(v, float) and pd.isna(v):
                continue
            out[k] = v
    if not out:
        raise ValueError(f"no description data for {symbol!r} (delisted or bad symbol)")
    out["symbol"] = symbol.upper()
    return out


async def description(symbol: str) -> dict:
    return await _t(_desc_sync, symbol.upper())


# ----------------------------------------------------------- fundamentals ---

_RATIO_FIELDS = [
    "trailingPE", "forwardPE", "priceToBook", "dividendYield", "beta",
    "profitMargins", "returnOnEquity", "returnOnAssets", "debtToEquity",
    "currentRatio", "quickRatio", "revenueGrowth", "earningsGrowth",
    "totalCash", "totalDebt", "freeCashflow", "operatingCashflow",
]


def _clean(v):
    try:
        if v is None or pd.isna(v):
            return None
    except (TypeError, ValueError):
        pass
    if isinstance(v, (int, float,)):
        return float(v)
    return v


def _frame(df: pd.DataFrame, metrics: list[str]) -> dict | None:
    if df is None or df.empty:
        return None
    cols = list(df.columns)
    years = [str(getattr(c, "year", c)) for c in cols][::-1]
    rows = []
    for m in metrics:
        if m not in df.index:
            continue
        vals = [_clean(df.loc[m, c]) for c in cols][::-1]
        rows.append({"metric": m, "values": vals})
    return {"years": years, "rows": rows} if rows else None


def _fundamentals_sync(symbol: str) -> dict:
    t = yf.Ticker(yahoo_symbol(symbol))
    info = t.info or {}
    ratios = {k: _clean(info.get(k)) for k in _RATIO_FIELDS}
    ratios = {k: v for k, v in ratios.items() if v is not None}
    income = _frame(
        t.income_stmt,
        ["Total Revenue", "Operating Income", "Net Income", "EBITDA",
         "Gross Profit", "Basic EPS", "Diluted EPS"],
    )
    balance = _frame(
        t.balance_sheet,
        ["Total Assets", "Total Liabilities Net Minority Interest",
         "Stockholders Equity", "Total Debt", "Cash And Cash Equivalents"],
    )
    cash = _frame(
        t.cashflow,
        ["Operating Cash Flow", "Capital Expenditure", "Free Cash Flow"],
    )
    if income is None and not ratios:
        raise ValueError(f"no fundamentals for {symbol!r}")
    return {"ratios": ratios, "income": income, "balance": balance, "cash": cash}


async def fundamentals(symbol: str) -> dict:
    return await _t(_fundamentals_sync, symbol.upper())


# ------------------------------------------------------------------- news ---

def _news_sync(symbol: str, count: int) -> list[dict]:
    items = yf.Ticker(yahoo_symbol(symbol)).get_news(count=count) or []
    out = []
    for it in items:
        content = it.get("content", it)
        out.append({
            "title": content.get("title") or it.get("title", ""),
            "source": (content.get("provider") or {}).get("displayName", it.get("publisher", "yahoo")),
            "url": (content.get("canonicalUrl") or {}).get("url", it.get("link", "")),
            "ts": content.get("pubDate") or content.get("providerPublishTime") or it.get("providerPublishTime"),
            "symbol": symbol,
        })
    return [n for n in out if n["title"]]


async def news(symbol: str, count: int = 12) -> list[dict]:
    return await _t(_news_sync, symbol.upper(), count)
