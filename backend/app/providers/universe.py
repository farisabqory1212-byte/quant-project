"""Default screener universe + offline symbol catalog for instant search.

CATALOG feeds the search API as a zero-latency fallback whenever the
Yahoo search upstream is slow or unreachable (serverless egress), and
seed results while keystrokes debounce. Kept small enough to stay free
of any storage or rate-limit concerns (~130 names across 6 classes).
"""

US = {
    "AAPL": "Apple Inc.", "MSFT": "Microsoft Corp.", "NVDA": "NVIDIA Corp.",
    "GOOGL": "Alphabet Inc. A", "AMZN": "Amazon.com Inc.", "META": "Meta Platforms",
    "TSLA": "Tesla Inc.", "BRK-B": "Berkshire Hathaway B", "JPM": "JPMorgan Chase",
    "V": "Visa Inc.", "MA": "Mastercard Inc.", "UNH": "UnitedHealth Group",
    "XOM": "Exxon Mobil", "JNJ": "Johnson & Johnson", "WMT": "Walmart Inc.",
    "PG": "Procter & Gamble", "KO": "Coca-Cola Co.", "PEP": "PepsiCo Inc.",
    "COST": "Costco Wholesale", "ORCL": "Oracle Corp.", "AMD": "Advanced Micro Devices",
    "NFLX": "Netflix Inc.", "DIS": "Walt Disney Co.", "QCOM": "Qualcomm Inc.",
    "TXN": "Texas Instruments", "CAT": "Caterpillar Inc.", "BA": "Boeing Co.",
    "GS": "Goldman Sachs", "BAC": "Bank of America", "PLTR": "Palantir Technologies",
    "COIN": "Coinbase Global", "CRM": "Salesforce Inc.", "ADBE": "Adobe Inc.",
    "UBER": "Uber Technologies", "INTC": "Intel Corp.", "CVX": "Chevron Corp.",
}

IDX = {
    "BBCA.JK": "Bank Central Asia", "BBRI.JK": "Bank Rakyat Indonesia",
    "BMRI.JK": "Bank Mandiri", "TLKM.JK": "Telkom Indonesia",
    "ASII.JK": "Astra International", "UNVR.JK": "Unilever Indonesia",
    "ICBP.JK": "Indofood CBP", "INDF.JK": "Indofood Sukses Makmur",
    "ADRO.JK": "Adaro Energy", "ANTM.JK": "Aneka Tambang",
    "GOTO.JK": "GoTo Gojek Tokopedia", "BREN.JK": "Barito Renewables",
}

UNIVERSE: dict[str, str] = {**US, **IDX}

BENCHMARK = "^GSPC"

# ------------------------------------------------------------- catalog ----

def _c(cls: str, exch: str, d: dict[str, str]) -> list[dict]:
    return [
        {"symbol": s, "name": n, "exchange": exch, "asset_class": cls}
        for s, n in d.items()
    ]


CATALOG: list[dict] = [
    *_c("stocks", "NASDAQ", {**US}),
    *_c("stocks", "IDX", {**IDX}),
    *_c("etfs", "NYSE ARKA", {
        "SPY": "SPDR S&P 500 ETF", "QQQ": "Invesco QQQ Trust",
        "VTI": "Vanguard Total Stock Market", "VOO": "Vanguard S&P 500",
        "IWM": "iShares Russell 2000", "EEM": "iShares MSCI Emerging Mkts",
        "TLT": "iShares 20+ Yr Treasury", "ARKK": "ARK Innovation ETF",
        "EIDO": "iShares MSCI Indonesia", "VWRA": "Vanguard FTSE All-World",
    }),
    *_c("crypto", "BINANCE", {
        "BTC-USD": "Bitcoin USD", "ETH-USD": "Ethereum USD",
        "SOL-USD": "Solana USD", "BNB-USD": "BNB USD",
        "XRP-USD": "XRP USD", "ADA-USD": "Cardano USD",
        "DOGE-USD": "Dogecoin USD", "AVAX-USD": "Avalanche USD",
    }),
    *_c("forex", "FX", {
        "EURUSD=X": "Euro / US Dollar", "GBPUSD=X": "British Pound / USD",
        "USDJPY=X": "US Dollar / Japanese Yen", "AUDUSD=X": "Australian Dollar / USD",
        "USDIDR=X": "US Dollar / Rupiah", "USDCNY=X": "US Dollar / Yuan",
        "USDSGD=X": "US Dollar / Singapore Dollar", "EURGBP=X": "Euro / British Pound",
    }),
    *_c("indices", "CBOE", {
        "^GSPC": "S&P 500 Index", "^IXIC": "NASDAQ Composite",
        "^DJI": "Dow Jones Industrial", "^VIX": "CBOE Volatility Index",
        "^JKSE": "IDX Composite", "^FTSE": "FTSE 100",
        "^N225": "Nikkei 225", "^HSI": "Hang Seng Index",
        "^GDAXI": "DAX Index", "^STOXX50E": "Euro Stoxx 50",
    }),
    *_c("commodities", "COMEX/NYMEX", {
        "GC=F": "Gold Futures", "SI=F": "Silver Futures",
        "CL=F": "WTI Crude Oil Futures", "NG=F": "Natural Gas Futures",
        "HG=F": "Copper Futures", "PL=F": "Platinum Futures",
        "ZW=F": "Wheat Futures", "KC=F": "Coffee Futures",
        "CT=F": "Cotton Futures", "PA=F": "Palladium Futures",
    }),
]

CATALOG_BY_SYMBOL: dict[str, dict] = {c["symbol"]: c for c in CATALOG}

ASSET_CLASSES = ("stocks", "etfs", "crypto", "forex", "indices", "commodities")

# Yahoo quoteType -> terminal asset class
QUOTE_TYPE_CLASS = {
    "EQUITY": "stocks",
    "ETF": "etfs",
    "MUTUALFUND": "etfs",
    "INDEX": "indices",
    "CURRENCY": "forex",
    "CRYPTOCURRENCY": "crypto",
    "FUTURE": "commodities",
    "COMMODITY": "commodities",
    "OPTION": "options",
}
