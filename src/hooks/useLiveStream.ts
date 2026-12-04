import { useEffect, useRef } from "react";
import { Tick, useTerminal } from "../store/terminal";

interface StreamMessage {
  type: "snapshot" | "tick";
  data: Record<string, Omit<Tick, "source"> & { source?: string }>;
}

/**
 * Live crypto ticks, dual-path:
 *
 * 1. WebSocket /ws/stream — realtime fanout, requestAnimationFrame
 *    batching keeps CPU flat even with fast markets.
 * 2. REST /api/ticks — polled every 8s whenever the socket has NOT
 *    delivered data in the last 15s. Serverless platforms recycle
 *    long-lived sockets and some networks block upgrades entirely, so
 *    the tape must never depend on WS alone.
 */
export function useLiveStream() {
  const raf = useRef(0);
  const buf = useRef<Record<string, Tick>>({});

  useEffect(() => {
    let ws: WebSocket | null = null;
    let closed = false;
    let retry: number | undefined;
    let heartbeat: number | undefined;
    let poll: number | undefined;
    let lastWsData = 0;

    const flush = () => {
      raf.current = 0;
      if (Object.keys(buf.current).length) {
        useTerminal.getState().mergeTicks(buf.current);
        buf.current = {};
      }
    };

    const ingest = (data: Record<string, any>) => {
      for (const [sym, t] of Object.entries(data)) {
        if (!t || typeof t.price !== "number") continue;
        buf.current[sym.toUpperCase()] = {
          price: t.price,
          open: t.open,
          changePct: t.changePct ?? t.change_pct,
          ts: t.ts,
          source: "crypto",
        };
      }
      if (!raf.current) raf.current = requestAnimationFrame(flush);
    };

    const pollOnce = async () => {
      if (closed) return;
      if (Date.now() - lastWsData < 15000) return; // WS healthy, skip
      try {
        const res = await fetch("/api/ticks");
        if (!res.ok) return;
        const json = await res.json();
        const ticks = json?.data?.ticks;
        if (ticks && Object.keys(ticks).length) ingest(ticks);
      } catch {
        /* backend warming up */
      }
    };

    const connect = () => {
      if (closed) return;
      const proto = location.protocol === "https:" ? "wss" : "ws";
      try {
        ws = new WebSocket(`${proto}://${location.host}/ws/stream`);
      } catch {
        return; // onclose/retry handles reconnection attempts
      }

      ws.onopen = () => {
        useTerminal.getState().setWs("live");
        heartbeat = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) ws.send("ping");
        }, 20000);
      };

      ws.onmessage = (ev) => {
        lastWsData = Date.now();
        try {
          const msg: StreamMessage = JSON.parse(ev.data);
          if (msg.type !== "snapshot" && msg.type !== "tick") return;
          ingest(msg.data);
        } catch {
          /* malformed frame */
        }
      };

      ws.onclose = () => {
        useTerminal.getState().setWs("offline");
        if (heartbeat) window.clearInterval(heartbeat);
        if (!closed) retry = window.setTimeout(connect, 3000);
      };

      ws.onerror = () => ws?.close();
    };

    pollOnce(); // fill the tape before the socket + upstream connect
    poll = window.setInterval(pollOnce, 8000);
    connect();
    return () => {
      closed = true;
      if (retry) window.clearTimeout(retry);
      if (heartbeat) window.clearInterval(heartbeat);
      if (poll) window.clearInterval(poll);
      if (raf.current) cancelAnimationFrame(raf.current);
      ws?.close();
    };
  }, []);
}
