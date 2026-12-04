"""E2E smoke test: every API surface through FastAPI TestClient.

Run: BACKEND_DIR=backend .venv/bin/python scripts/smoke_api.py
Uses live network (Yahoo) from the sandbox - same path as production.
"""
import os
import sys
import time

BACKEND_DIR = os.environ.get("BACKEND_DIR", os.path.join(os.path.dirname(__file__), "..", "backend"))
sys.path.insert(0, os.path.abspath(BACKEND_DIR))
os.environ.setdefault("DATA_DIR", "/tmp/qtx-smoke")

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

client = TestClient(app, raise_server_exceptions=False)

PASS, FAIL = [], []


def check(name: str, cond: bool, extra: str = ""):
    (PASS if cond else FAIL).append(name)
    print(f"  {'PASS' if cond else 'FAIL'}  {name} {extra}")


def get(path, **kw):
    r = client.get(path, **kw)
    return r


def body(r):
    try:
        return r.json()
    except Exception:
        return {}


print("== core ==")
r = get("/api/health")
check("health 200", r.status_code == 200, str(body(r).get("ok")))

r = get("/api/quote?symbols=AAPL,MSFT")
check("quote", r.status_code == 200 and body(r)["data"]["AAPL"]["price"] > 0)

r = get("/api/candles?symbol=AAPL&range=6M")
d = body(r)
check("candles", r.status_code == 200 and len(d["data"]["candles"]) > 50, f"n={len(d.get('data', {}).get('candles', []))}")

print("== search ==")
r = get("/api/search?q=apple")
d = body(r)["data"]
check("search yahoo", r.status_code == 200 and len(d["results"]) > 0 and d["source"] == "yahoo",
      f"{len(d['results'])} results via {d['source']}")
first = d["results"][0]
check("search fields", all(k in first for k in ("symbol", "name", "exchange", "asset_class", "price")),
      f"{first['symbol']}/{first['exchange']} px={first['price']}")

r = get("/api/search?q=btc&asset_class=crypto")
d = body(r)["data"]
check("search crypto filter", r.status_code == 200 and all(x["asset_class"] == "crypto" for x in d["results"]),
      f"{len(d['results'])} results")

r = get("/api/search?q=gold&asset_class=commodities")
d = body(r)["data"]
check("search commodities", r.status_code == 200 and any(x["symbol"] == "GC=F" for x in d["results"]))

r = get("/api/search?q=nvd")
d = body(r)["data"]
check("search prefix", r.status_code == 200 and any(x["symbol"] == "NVDA" for x in d["results"]))

print("== rates ==")
r = get("/api/rates")
d = body(r)["data"]
check("rates", r.status_code == 200 and 0 < d["short"] < 0.2, f"src={d['source']} short={d['short']} mid={d['mid']} long={d['long']}")

print("== watchlist ==")
r = get("/api/watchlist")
d = body(r)["data"]
check("watchlist get", r.status_code == 200 and d["symbols"], f"{len(d['symbols'])} syms, sparks for {len(d['sparks'])}")
r = client.patch("/api/watchlist/AAPL", json={"pinned": True, "grp": "core"})
check("watchlist patch", r.status_code == 200 and body(r)["data"]["pinned"] is True)
r = get("/api/watchlist")
d = body(r)["data"]
item = next((i for i in d["items"] if i["symbol"] == "AAPL"), {})
check("watchlist meta persisted", item.get("pinned") is True and item.get("grp") == "core")
r = client.patch("/api/watchlist/AAPL", json={"pinned": False})
check("watchlist unpin", r.status_code == 200)

print("== analytics ==")
r = get("/api/analytics/stats/AAPL?range=1Y")
d = body(r)["data"]
check("stats", r.status_code == 200 and d["ann_volatility"] > 0.05 and d["n_obs"] > 100,
      f"vol={d['ann_volatility']} sharpe={d['sharpe']} beta={d.get('beta_vs_gspc')} capm={d.get('implied_return_capm')}")
check("stats vol series", len(d["rolling_vol"]) > 20 and len(d["ewma_vol_series"]) > 20,
      f"rolling={len(d['rolling_vol'])} ewma={len(d['ewma_vol_series'])}")
check("stats hist", len(d["histogram"]["counts"]) > 10)

for model in ["GBM", "HESTON", "MERTON", "GARCH", "OU"]:
    t0 = time.time()
    r = client.post("/api/analytics/simulate", json={
        "symbol": "AAPL", "range": "1Y", "model": model,
        "n_paths": 3000, "horizon_days": 60, "seed": 42, "antithetic": True,
    })
    d = body(r).get("data", {})
    ok = r.status_code == 200 and d.get("bands", {}).get("5") and d.get("risk", {}).get("var_95_pct", 0) > 0
    check(f"simulate {model}", ok, f"{time.time()-t0:.2f}s var95={d.get('risk', {}).get('var_95_pct')}%")

r = client.post("/api/analytics/optimize", json={"symbols": ["AAPL", "MSFT", "NVDA"], "range": "1Y"})
d = body(r)["data"]
check("optimize POST", r.status_code == 200 and abs(sum(d["max_sharpe"]["weights"].values()) - 1) < 0.02,
      f"maxSharpe={d['max_sharpe']['weights']} ret={d['max_sharpe']['return_pct']}%")

r = get("/api/analytics/optimize?symbols=AAPL,MSFT,NVDA&range=1Y")
d = body(r)["data"]
check("optimize GET", r.status_code == 200 and len(d["frontier"]) >= 10, f"frontier={len(d['frontier'])} pts")

r = get("/api/analytics/correlation?symbols=AAPL,MSFT,NVDA")
d = body(r)["data"]
check("correlation", r.status_code == 200 and len(d["matrix"]) == 3 and d["vols"]["AAPL"] > 0.1,
      f"AAPL/MSFT={d['matrix'][0][1]}")

print("== options ==")
r = get("/api/options/AAPL")
d = body(r)["data"]
check("options chain", r.status_code == 200 and d["calls"] and d["puts"] and d["spot"] > 0,
      f"exp={d.get('expiry')} calls={len(d.get('calls', []))} puts={len(d.get('puts', []))}")
check("chain greeks", any(0 < (c["delta"] or -1) < 1 for c in d["calls"]), "delta in (0,1) present")
check("chain iv", any(0.001 < (c["iv"] or 0) < 3 for c in d["calls"]))

exp0 = d["expirations"][0]
r = get(f"/api/options/AAPL/smile?exp={exp0}")
d = body(r)["data"]
check("iv smile", r.status_code == 200 and len(d["strikes"]) > 3 and d["atm_iv"] is not None,
      f"{len(d['strikes'])} strikes atm_iv={d['atm_iv']}")

r = get("/api/options/AAPL/surface")
d = body(r)["data"]
check("iv surface", r.status_code == 200 and len(d["surface"]) >= 4 and len(d["moneyness"]) == 9,
      f"{len(d['surface'])} expiries x {len(d['moneyness'])} moneyness")

print("== settings ==")
r = client.put("/api/settings/ui.symbol", json={"value": "TSLA"})
check("settings put", r.status_code == 200)
r = get("/api/settings/ui.symbol")
check("settings get", r.status_code == 200 and body(r)["data"]["value"] == "TSLA")

print("== errors ==")
r = get("/api/options/NOSUCHTICKER123")
check("options bad symbol -> 4xx", 400 <= r.status_code < 500, str(r.status_code))
r = get("/api/search?q=")
check("search empty -> empty results", r.status_code == 200)

print(f"\n{len(PASS)} passed, {len(FAIL)} failed")
if FAIL:
    print("FAILED:", FAIL)
    sys.exit(1)
print("E2E SMOKE: ALL OK")
