import { useEffect, useRef } from "react";
import { Tick, useTerminal } from "../store/terminal";

interface StreamMessage {
  type: "snapshot" | "tick";
  data: Record<string, Omit<Tick, "source"> & { source?: string }>;
}

/**
 * Live Binance ticks over /ws/stream with requestAnimationFrame batching:
 * every incoming message lands in a buffer, and React state is updated at
 * most once per frame — keeps CPU flat even with fast markets.
 */
export function useLiveStream() {
  const raf = useRef(0);
  const buf = useRef<Record<string, Tick>>({});

  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false;
    let retry: number | undefined;
    let heartbeat: number | undefined;

    const flush = () => {
      raf.current = 0;
      if (Object.keys(buf.current).length) {
        useTerminal.getState().mergeTicks(buf.current);
        buf.current = {};
      }
    };

    const connect = () => {
      if (closed) return;
      const proto = location.protocol === "https:" ? "wss" : "ws";
      ws = new WebSocket(`${proto}://${location.host}/ws/stream`);

      ws.onopen = () => {
        useTerminal.getState().setWs("live");
        heartbeat = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) ws.send("ping");
        }, 20000);
      };

      ws.onmessage = (ev) => {
        try {
          const msg: StreamMessage = JSON.parse(ev.data);
          if (msg.type !== "snapshot" && msg.type !== "tick") return;
          for (const [sym, t] of Object.entries(msg.data)) {
            buf.current[sym] = {
              price: t.price,
              open: t.open,
              changePct: t.changePct,
              ts: t.ts,
              source: "crypto",
            };
          }
          if (!raf.current) raf.current = requestAnimationFrame(flush);
        } catch {
          /* malformed frame */
        }
      };

      ws.onclose = () => {
        useTerminal.getState().setWs("offline");
        if (heartbeat) window.clearInterval(heartbeat);
        if (!closed) retry = window.setTimeout(connect, 2000);
      };

      ws.onerror = () => ws?.close();
    };

    connect();
    return () => {
      closed = true;
      if (retry) window.clearTimeout(retry);
      if (heartbeat) window.clearInterval(heartbeat);
      if (raf.current) cancelAnimationFrame(raf.current);
      ws?.close();
    };
  }, []);
}
