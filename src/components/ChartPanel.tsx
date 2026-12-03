import { useEffect, useMemo, useRef, useState } from "react";
import {
  ColorType,
  CrosshairMode,
  LineStyle,
  UTCTimestamp,
  createChart,
  IChartApi,
} from "lightweight-charts";
import { useApi } from "../hooks/useApi";
import { useTerminal } from "../store/terminal";
import { Candle, bollinger, ema, rsi, sma } from "../lib/indicators";
import { chgClass, fmtNum, fmtPct } from "../lib/format";

const RANGES = ["1D", "5D", "1M", "6M", "YTD", "1Y", "5Y", "MAX"] as const;
type Range = (typeof RANGES)[number];

interface CandlesResp {
  symbol: string;
  range: string;
  interval: string;
  candles: Candle[];
}

const INTRADAY = new Set(["1D", "5D", "1M"]);

function Toggle({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`border px-1.5 py-0.5 text-2xs ${
        on
          ? "border-amber-dim bg-amber-dim/10 text-amber"
          : "border-obsidian-line text-ink-low hover:text-ink-mid"
      }`}
    >
      {label}
    </button>
  );
}

/**
 * GP — candlestick chart + volume + EMA/SMA/BB overlays + synced RSI pane.
 * The chart layer is remounted via `remountKey` whenever symbol/range/toggle
 * set changes; lightweight-charts is recreated with the exact series set.
 */
export default function ChartPanel({ full }: { full: boolean }) {
  const symbol = useTerminal((s) => s.symbol);
  const [range, setRange] = useState<Range>("6M");
  const [showVol, setShowVol] = useState(true);
  const [showEma20, setShowEma20] = useState(true);
  const [showEma50, setShowEma50] = useState(true);
  const [showSma200, setShowSma200] = useState(false);
  const [showBB, setShowBB] = useState(false);
  const [showRsi, setShowRsi] = useState(true);

  const poll = INTRADAY.has(range) ? 30000 : undefined;
  const { data, meta, error, loading } = useApi<CandlesResp>(
    `/candles?symbol=${symbol}&range=${range}`,
    poll,
  );

  const candles = data?.candles ?? [];
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const lastChange = last && prev ? ((last.close - prev.close) / prev.close) * 100 : null;

  const remountKey = [
    symbol,
    range,
    showVol,
    showEma20,
    showEma50,
    showSma200,
    showBB,
    showRsi,
    full ? "f" : "s",
  ].join("-");

  return (
    <section className="flex min-h-0 flex-1 flex-col bg-obsidian-panel">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-obsidian-line px-2 py-1">
        <span className="text-sm font-semibold text-amber">{symbol}</span>
        <span className="text-2xs uppercase text-ink-low">{data?.interval ?? "…"} · GP</span>
        <span className="num text-sm text-ink-hi">{fmtNum(last?.close)}</span>
        <span className={`num text-xs ${chgClass(lastChange)}`}>{fmtPct(lastChange)}</span>
        {meta && (
          <span
            className={`border px-1 text-2xs uppercase ${
              meta.fresh ? "border-up/40 text-up" : "border-amber-dim/60 text-amber"
            }`}
          >
            {meta.fresh ? "fresh" : "cached"}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1">
          {RANGES.map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={`border px-1.5 py-0.5 text-2xs ${
                r === range
                  ? "border-term/60 bg-term/10 text-term"
                  : "border-obsidian-line text-ink-low hover:text-ink-mid"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <Toggle on={showVol} label="VOL" onClick={() => setShowVol((v) => !v)} />
          <Toggle on={showEma20} label="EMA20" onClick={() => setShowEma20((v) => !v)} />
          <Toggle on={showEma50} label="EMA50" onClick={() => setShowEma50((v) => !v)} />
          <Toggle on={showSma200} label="SMA200" onClick={() => setShowSma200((v) => !v)} />
          <Toggle on={showBB} label="BB 20,2" onClick={() => setShowBB((v) => !v)} />
          <Toggle on={showRsi} label="RSI14" onClick={() => setShowRsi((v) => !v)} />
        </div>
      </div>

      {error && <div className="border-b border-down/30 bg-down/10 px-2 py-1 text-xs text-down">{error}</div>}
      {loading && !candles.length && (
        <div className="px-2 py-1 text-xs text-amber">LOADING {symbol} {range}…</div>
      )}

      <div key={remountKey} className="relative flex min-h-0 flex-1 flex-col">
        <ChartBody
          candles={candles}
          showVol={showVol}
          showEma20={showEma20}
          showEma50={showEma50}
          showSma200={showSma200}
          showBB={showBB}
          showRsi={showRsi}
        />
        {last && (
          <div className="pointer-events-none absolute left-2 top-1 z-10 text-2xs text-ink-mid">
            <span className="text-ink-low">O </span>
            <span className="num">{fmtNum(last.open)}</span>
            <span className="text-ink-low"> H </span>
            <span className="num text-up">{fmtNum(last.high)}</span>
            <span className="text-ink-low"> L </span>
            <span className="num text-down">{fmtNum(last.low)}</span>
            <span className="text-ink-low"> C </span>
            <span className={`num ${chgClass(lastChange)}`}>{fmtNum(last.close)}</span>
            <span className="text-ink-low"> V </span>
            <span className="num">{fmtNum(last.volume, 0)}</span>
          </div>
        )}
      </div>
    </section>
  );
}

function ChartBody({
  candles,
  showVol,
  showEma20,
  showEma50,
  showSma200,
  showBB,
  showRsi,
}: {
  candles: Candle[];
  showVol: boolean;
  showEma20: boolean;
  showEma50: boolean;
  showSma200: boolean;
  showBB: boolean;
  showRsi: boolean;
}) {
  const mainRef = useRef<HTMLDivElement>(null);
  const rsiRef = useRef<HTMLDivElement>(null);
  const hasRsi = useMemo(() => candles.length > 15, [candles]);

  useEffect(() => {
    if (!mainRef.current) return;
    const common = {
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#9AA3B2",
        fontSize: 10,
      },
      grid: { vertLines: { color: "#141821" }, horzLines: { color: "#141821" } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: "#1C202B" },
      timeScale: { borderColor: "#1C202B", timeVisible: true, secondsVisible: false },
      autoSize: true,
    };

    const chart: IChartApi = createChart(mainRef.current, common);
    let rsiChart: IChartApi | null = null;

    if (candles.length) {
      const c = chart.addCandlestickSeries({
        upColor: "#00D26A",
        downColor: "#FF3B30",
        wickUpColor: "#00D26A",
        wickDownColor: "#FF3B30",
        borderVisible: false,
      });
      c.setData(
        candles.map((k) => ({
          time: k.time as UTCTimestamp,
          open: k.open,
          high: k.high,
          low: k.low,
          close: k.close,
        })),
      );

      if (showVol) {
        const vol = chart.addHistogramSeries({
          priceScaleId: "vol",
          priceFormat: { type: "volume" },
        });
        vol.setData(
          candles.map((k) => ({
            time: k.time as UTCTimestamp,
            value: k.volume,
            color: k.close >= k.open ? "#0B3B26" : "#3B1210",
          })),
        );
        chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.85, bottom: 0 } });
      }

      const addLine = (pts: { time: number; value: number }[], color: string, dotted = false) => {
        const s = chart.addLineSeries({
          color,
          lineWidth: 1,
          lastValueVisible: false,
          priceLineVisible: false,
          lineStyle: dotted ? LineStyle.Dotted : LineStyle.Solid,
        });
        s.setData(pts.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
      };
      if (showEma20) addLine(ema(candles, 20), "#FFB300");
      if (showEma50) addLine(ema(candles, 50), "#35D6E6");
      if (showSma200) addLine(sma(candles, 200), "#9AA3B2");
      if (showBB) {
        const bb = bollinger(candles, 20, 2);
        addLine(bb.upper, "#5C667A", true);
        addLine(bb.lower, "#5C667A", true);
      }

      if (showRsi && rsiRef.current && hasRsi) {
        rsiChart = createChart(rsiRef.current, {
          ...common,
          rightPriceScale: { borderColor: "#1C202B", scaleMargins: { top: 0.12, bottom: 0.08 } },
        });
        const r = rsiChart.addLineSeries({ color: "#B87D00", lineWidth: 1, priceLineVisible: false });
        const pts = rsi(candles, 14);
        r.setData(pts.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
        r.createPriceLine({ price: 70, color: "#FF3B30", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "70" });
        r.createPriceLine({ price: 30, color: "#00D26A", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "30" });

        let lock = false;
        chart.timeScale().subscribeVisibleLogicalRangeChange((rg) => {
          if (!rg || lock || !rsiChart) return;
          lock = true;
          rsiChart.timeScale().setVisibleLogicalRange(rg);
          lock = false;
        });
        rsiChart.timeScale().subscribeVisibleLogicalRangeChange((rg) => {
          if (!rg || lock) return;
          lock = true;
          chart.timeScale().setVisibleLogicalRange(rg);
          lock = false;
        });
      }

      chart.timeScale().fitContent();
    }

    return () => {
      rsiChart?.remove();
      chart.remove();
    };
  }, [candles, showVol, showEma20, showEma50, showSma200, showBB, showRsi, hasRsi]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={mainRef} className="min-h-0 flex-1" />
      {showRsi && hasRsi && (
        <>
          <div className="border-t border-obsidian-line bg-obsidian-panel px-2 text-2xs uppercase tracking-wider text-ink-low">
            RSI(14)
          </div>
          <div ref={rsiRef} className="h-[92px] shrink-0 bg-obsidian-panel" />
        </>
      )}
    </div>
  );
}
