import { useEffect } from "react";
import { useTerminal, Tick } from "../store/terminal";
import { chgClass, fmtNum, fmtPct } from "../lib/format";

const EQUITY = ["AAPL", "MSFT", "NVDA", "BBCA.JK", "BBRI.JK", "TLKM.JK"];
const CRYPTO = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "EURUSDT"];

function TapeItem({ sym }: { sym: string }) {
  const tick: Tick | undefined = useTerminal((s) => s.ticks[sym]);
  const pct = tick?.changePct;
  const price = tick?.price;
  return (
    <button
      onClick={() => useTerminal.getState().setSymbol(sym)}
      className="flex shrink-0 items-center gap-2 px-3 py-0.5 hover:bg-obsidian-elev"
      title={sym}
    >
      <span className={tick?.source === "crypto" ? "text-term" : "text-amber"}>{sym}</span>
      <span className="num text-ink-hi">{fmtNum(price, price != null && price > 1000 ? 0 : 2)}</span>
      <span className={`num ${chgClass(pct)}`}>{fmtPct(pct)}</span>
      {tick?.source === "crypto" && <span className="live-dot text-up">·</span>}
    </button>
  );
}

/** Top tape: crypto ticks stream live over WS, equities poll every 15s. */
export default function TickerTape() {
  useEffect(() => {
    let alive = true;
    const poll = async () => {
      try {
        const res = await fetch(`/api/quote?symbols=${EQUITY.join(",")}`);
        const json = await res.json();
        if (!alive || !json?.data) return;
        const map: Record<string, Tick> = {};
        for (const [sym, q] of Object.entries<any>(json.data)) {
          if (!q) continue;
          map[sym] = { price: q.price, changePct: q.change_pct, ts: q.ts, source: "equity" };
        }
        useTerminal.getState().mergeTicks(map);
      } catch {
        /* backend warming up */
      }
    };
    poll();
    const id = window.setInterval(poll, 15000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  const items = [...CRYPTO, ...EQUITY];
  return (
    <div className="overflow-hidden border-b border-obsidian-line bg-obsidian">
      <div className="tape flex w-max">
        {[0, 1].map((copy) => (
          <div key={copy} className="flex">
            {items.map((s) => (
              <TapeItem key={`${copy}-${s}`} sym={s} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
