"""Central configuration. Everything is env-driven; defaults work keyless."""
import os

from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(os.path.dirname(__file__)), ".env"))
load_dotenv()  # fallback to CWD .env


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except (TypeError, ValueError):
        return default


def _float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, str(default)))
    except (TypeError, ValueError):
        return default


def _default_data_dir() -> str:
    """Vercel/serverless: repo FS is read-only, only /tmp is writable."""
    if os.getenv("VERCEL"):
        return "/tmp/qtx-data"
    return os.path.join(os.path.dirname(os.path.dirname(__file__)), "data")


class Settings:
    host: str = os.getenv("HOST", "127.0.0.1")
    port: int = _int("PORT", 8000)

    finnhub_api_key: str = os.getenv("FINNHUB_API_KEY", "")
    alphavantage_api_key: str = os.getenv("ALPHAVANTAGE_API_KEY", "")
    fred_api_key: str = os.getenv("FRED_API_KEY", "")

    data_dir: str = os.getenv("DATA_DIR", _default_data_dir())

    ttl_quote: int = _int("CACHE_TTL_QUOTE", 15)
    ttl_candles: int = _int("CACHE_TTL_CANDLES", 900)
    ttl_fundamentals: int = _int("CACHE_TTL_FUNDAMENTALS", 21600)
    ttl_macro: int = _int("CACHE_TTL_MACRO", 21600)
    ttl_news: int = _int("CACHE_TTL_NEWS", 300)

    rf_annual: float = _float("RF_ANNUAL", 0.04)
    var_confidence: float = _float("VAR_CONFIDENCE", 0.95)


settings = Settings()
try:
    os.makedirs(settings.data_dir, exist_ok=True)
except OSError:
    settings.data_dir = "/tmp/qtx-data"
    os.makedirs(settings.data_dir, exist_ok=True)
