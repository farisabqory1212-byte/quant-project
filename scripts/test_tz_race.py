"""Race test: hammer the yfinance tz cache from many threads at once.

Reproduces the production 'OperationalError(database is locked)' seen in
Vercel logs (dpl_J16xvXqc) when the screener/watchlist/search hit yfinance
concurrently. Passes when every thread completes with no OperationalError.
Run: BACKEND_DIR=backend .venv/bin/python scripts/test_tz_race.py
"""
import os
import sys

BACKEND_DIR = os.environ.get("BACKEND_DIR", os.path.join(os.path.dirname(__file__), "..", "backend"))
sys.path.insert(0, os.path.abspath(BACKEND_DIR))
os.environ.setdefault("DATA_DIR", "/tmp/qtx-race")

# Import the provider first so _harden_tz_cache() runs before yfinance's
# tz cache is created anywhere.
from app.providers import yfinance_provider  # noqa: E402,F401

from concurrent.futures import ThreadPoolExecutor  # noqa: E402

import yfinance as yf  # noqa: E402
from yfinance import cache as _yfc  # noqa: E402

db = _yfc._TzDBManager.get_database()
assert db is not None, "tz db missing"
print("tz db pragmas:", db._pragmas, "timeout:", db._timeout)
assert db._timeout >= 30, "hardening did not apply"
assert db._pragmas and any(p[0] == "busy_timeout" for p in db._pragmas)

errors: list[str] = []


def hammer(i: int) -> None:
    try:
        for j in range(30):
            key = f"SYM{i % 12}-{j % 7}"
            cached = yf.cache.get_tz_cache().lookup(key)
            if cached is None:
                yf.cache.get_tz_cache().store(key, f"America/New_York_{j}")
    except Exception as exc:  # noqa: BLE001
        errors.append(f"thread {i}: {type(exc).__name__}: {exc}")


with ThreadPoolExecutor(max_workers=24) as pool:
    list(pool.map(hammer, range(24)))

if errors:
    print(f"FAIL: {len(errors)} errors")
    for e in errors[:5]:
        print("  ", e)
    sys.exit(1)
print("TZ RACE TEST: ALL OK (24 threads x 30 ops, zero lock errors)")
