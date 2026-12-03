"""Default screener universe: US mega caps + IDX blue chips.

Kept deliberately small (~52 names) so the whole snapshot can be
built and refreshed inside free-tier rate limits.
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
