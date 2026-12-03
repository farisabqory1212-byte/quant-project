import { useEffect, useState } from "react";
import { useTerminal } from "../store/terminal";

/** Bottom rail: stream status, API latency, UTC clock, disclaimer. */
export default function StatusBar() {
  const { wsStatus, latencyMs } = useTerminal();
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const dot =
    wsStatus === "live" ? "text-up" : wsStatus === "connecting" ? "text-amber" : "text-down";
  const utc = now.toISOString().slice(11, 19);

  return (
    <div className="flex items-center gap-4 border-t border-obsidian-line bg-obsidian-panel px-3 py-1 text-2xs text-ink-mid">
      <span className="flex items-center gap-1">
        <span className={dot}>{wsStatus === "live" ? "●" : "○"}</span>
        <span className={wsStatus === "live" ? "text-up" : "text-ink-mid"}>
          WS {wsStatus.toUpperCase()}
        </span>
      </span>
      <span className="num">API {latencyMs != null ? `${latencyMs}ms` : "—"}</span>
      <span className="text-ink-low">DATA: YFINANCE · FINNHUB · FRED · BINANCE — NOT INVESTMENT ADVICE</span>
      <span className="num ml-auto text-ink-mid">{utc} UTC</span>
      <span className="text-ink-low">v0.1.0</span>
    </div>
  );
}
