import { useEffect, useRef, useState } from "react";
import { useTerminal } from "../store/terminal";
import { useApi } from "../hooks/useApi";
import { downloadCsv } from "../lib/export";
import { bsm, binomial, impliedVol } from "../lib/quant";
import { fmtCompact, fmtNum } from "../lib/format";
import { surface3d } from "../lib/charts";

interface ChainRow {
  type: "call" | "put";
  strike: number;
  bid: number | null;
  ask: number | null;
  last: number | null;
  volume: number | null;
  oi: number | null;
  iv: number | null;
  iv_engine: number | null;
  bsm_price: number | null;
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
  rho: number | null;
}

interface ChainResp {
  symbol: string;
  spot: number;
  expiry: string;
  expirations: string[];
  t_years: number;
  rf: number;
  calls: ChainRow[];
  puts: ChainRow[];
}

interface SmileResp {
  symbol: string;
  expiry: string;
  expirations: string[];
  spot: number | null;
  strikes: number[];
  call_iv: (number | null)[];
  put_iv: (number | null)[];
  atm_strike: number | null;
  atm_iv: number | null;
}

interface SurfaceResp {
  symbol: string;
  spot: number;
  moneyness: number[];
  surface: { expiry: string; t_years: number; iv: (number | null)[] }[];
}

/** OPT — options chain + IV smile + 3D volatility surface + Greeks calculator. */
export default function OptionsPanel() {
  const symbol = useTerminal((s) => s.symbol);
  const [expiry, setExpiry] = useState("");
  const [tab, setTab] = useState<"chain" | "smile" | "surface" | "calc">("chain");
  const [calcStrike, setCalcStrike] = useState<number | null>(null);

  const chain = useApi<ChainResp>(
    `/options/${symbol}${expiry ? `?exp=${expiry}` : ""}`,
    60000,
  );
  const smile = useApi<SmileResp>(
    tab === "smile" ? `/options/${symbol}/smile${expiry ? `?exp=${expiry}` : ""}` : null,
  );
  const surface = useApi<SurfaceResp>(tab === "surface" ? `/options/${symbol}/surface` : null);

  useEffect(() => {
    setExpiry("");
  }, [symbol]);

  useEffect(() => {
    if (!expiry && chain.data?.expiry) setExpiry(chain.data.expiry);
  }, [chain.data?.expiry]); // eslint-disable-line react-hooks/exhaustive-deps

  const expirations = chain.data?.expirations ?? smile.data?.expirations ?? [];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-obsidian-line px-2 py-1.5">
        <span className="text-sm font-semibold text-amber">OPT</span>
        <span className="text-xs text-term">{symbol}</span>
        {chain.data && (
          <span className="num text-sm text-ink-hi">{fmtNum(chain.data.spot)}</span>
        )}
        <span className="text-2xs uppercase text-ink-low">
          chain · IV smile · vol surface · Greeks · rf {chain.data ? (chain.data.rf * 100).toFixed(2) + "%" : "…"}
        </span>
        <select
          value={expiry}
          onChange={(e) => setExpiry(e.target.value)}
          className="border border-obsidian-line bg-obsidian px-1 py-0.5 text-2xs text-ink-hi outline-none"
        >
          {!expirations.length && <option value="">…</option>}
          {expirations.map((e) => (
            <option key={e} value={e}>{e}</option>
          ))}
        </select>
        <div className="ml-auto flex gap-1">
          {(["chain", "smile", "surface", "calc"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`border px-1.5 py-0.5 text-2xs uppercase ${
                tab === t ? "border-term/60 bg-term/10 text-term" : "border-obsidian-line text-ink-low hover:text-ink-mid"
              }`}
            >
              {t === "calc" ? "CALC" : t}
            </button>
          ))}
        </div>
      </div>

      {chain.error && (
        <div className="border-b border-down/30 bg-down/10 px-2 py-1 text-xs text-down">
          OPT ERROR: {chain.error}
          <span className="ml-2 text-2xs text-ink-low">
            (options are listed for exchange-traded underlyings — crypto/FX pairs have no chain)
          </span>
        </div>
      )}

      {tab === "chain" && <ChainTable resp={chain.data} loading={chain.loading} symbol={symbol} onPickStrike={(k) => { setCalcStrike(k); setTab("calc"); }} />}
      {tab === "smile" && <SmileView resp={smile.data} loading={smile.loading} />}
      {tab === "surface" && <SurfaceView resp={surface.data} loading={surface.loading} />}
      {tab === "calc" && <GreeksCalc spot={chain.data?.spot} initStrike={calcStrike} />}
    </div>
  );
}

function ChainTable({
  resp,
  loading,
  symbol,
  onPickStrike,
}: {
  resp: ChainResp | null;
  loading: boolean;
  symbol: string;
  onPickStrike: (k: number) => void;
}) {
  if (loading && !resp) return <div className="px-2 py-2 text-xs text-amber">LOADING CHAIN {symbol}…</div>;
  if (!resp) return null;

  const exportChain = () => {
    downloadCsv(
      `chain-${resp.symbol}-${resp.expiry}.csv`,
      ["type", "strike", "bid", "ask", "last", "iv", "delta", "volume", "oi"],
      [...resp.calls, ...resp.puts].map((r) => [
        r.type, r.strike, r.bid, r.ask, r.last,
        r.iv != null ? +(r.iv * 100).toFixed(2) : null,
        r.delta, r.volume, r.oi,
      ]),
    );
  };

  const spot = resp.spot;
  // around-the-money window: 10 strikes each side
  const strikes = [...new Set(resp.calls.map((c) => c.strike))]
    .sort((a, b) => a - b)
    .sort((a, b) => Math.abs(a - spot) - Math.abs(b - spot))
    .slice(0, 21)
    .sort((a, b) => a - b);
  const callByStrike = new Map(resp.calls.map((c) => [c.strike, c]));
  const putByStrike = new Map(resp.puts.map((p) => [p.strike, p]));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-obsidian-line px-2 py-1">
        <span className="text-2xs uppercase text-ink-low">{resp.expiry} · T = {resp.t_years.toFixed(3)}y · ATM window ±10 strikes</span>
        <button onClick={exportChain} className="ml-auto border border-obsidian-line px-1.5 py-0.5 text-2xs text-ink-low hover:text-term">CSV</button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full text-2xs">
          <thead className="sticky top-0 bg-obsidian-panel">
            <tr className="text-ink-low">
              <th colSpan={5} className="border-b border-obsidian-soft px-1 py-0.5 text-center text-up">CALLS</th>
              <th className="border-b border-obsidian-soft px-1 py-0.5 text-center text-amber">STRIKE</th>
              <th colSpan={5} className="border-b border-obsidian-soft px-1 py-0.5 text-center text-down">PUTS</th>
            </tr>
            <tr className="text-ink-low">
              {["IV", "Δ", "Last", "Bid×Ask", "OI/Vol"].map((h) => (
                <th key={`c${h}`} className="px-1 py-0.5 text-right font-normal">{h}</th>
              ))}
              <th className="px-1 py-0.5 text-center font-normal">—</th>
              {["OI/Vol", "Bid×Ask", "Last", "Δ", "IV"].map((h) => (
                <th key={`p${h}`} className="px-1 py-0.5 text-right font-normal">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {strikes.map((k) => {
              const c = callByStrike.get(k);
              const p = putByStrike.get(k);
              const atm = Math.abs(k - spot) < (strikes[1] ?? 1) * 0.5;
              return (
                <tr
                  key={k}
                  onClick={() => onPickStrike(k)}
                  className={`cursor-pointer border-t border-obsidian-soft hover:bg-obsidian-elev ${atm ? "bg-amber-dim/10" : ""}`}
                  title={`Load strike ${k} into the Greeks calculator`}
                >
                  <td className="num px-1 py-0.5 text-right text-ink-mid">{ivPct(c?.iv_engine ?? c?.iv)}</td>
                  <td className="num px-1 py-0.5 text-right text-term">{fmtNum(c?.delta, 2)}</td>
                  <td className="num px-1 py-0.5 text-right text-ink-hi">{fmtNum(c?.last)}</td>
                  <td className="num px-1 py-0.5 text-right text-ink-low">{fmtNum(c?.bid)}×{fmtNum(c?.ask)}</td>
                  <td className="num px-1 py-0.5 text-right text-ink-low">{fmtCompact(c?.oi)}/{fmtCompact(c?.volume)}</td>
                  <td className={`num border-x border-obsidian-line px-1 py-0.5 text-center ${atm ? "text-amber" : "text-ink-hi"}`}>
                    {fmtNum(k, k >= 1000 ? 0 : 2)}
                  </td>
                  <td className="num px-1 py-0.5 text-right text-ink-low">{fmtCompact(p?.oi)}/{fmtCompact(p?.volume)}</td>
                  <td className="num px-1 py-0.5 text-right text-ink-low">{fmtNum(p?.bid)}×{fmtNum(p?.ask)}</td>
                  <td className="num px-1 py-0.5 text-right text-ink-hi">{fmtNum(p?.last)}</td>
                  <td className="num px-1 py-0.5 text-right text-term">{fmtNum(p?.delta, 2)}</td>
                  <td className="num px-1 py-0.5 text-right text-ink-mid">{ivPct(p?.iv_engine ?? p?.iv)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SmileView({ resp, loading }: { resp: SmileResp | null; loading: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!resp || !ref.current) return;
    const el = ref.current;
    const W = el.clientWidth || 520;
    const H = Math.max(240, el.clientHeight || 240);
    el.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const M = { l: 40, r: 12, t: 12, b: 22 };
    const strikes = resp.strikes;
    if (!strikes.length || resp.spot == null) return;
    // focus on liquid region: +-30% of spot
    const lo = resp.spot * 0.7;
    const hi = resp.spot * 1.3;
    const idx = strikes.map((k, i) => ({ k, i })).filter(({ k }) => k >= lo && k <= hi);
    if (!idx.length) return;
    const xs = idx.map(({ k }) => k);
    const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
    const ys = idx.flatMap(({ i }) => [resp.call_iv[i], resp.put_iv[i]]).filter((v): v is number => v != null);
    if (!ys.length) return;
    const [y0, y1] = [Math.min(...ys) * 0.92, Math.max(...ys) * 1.08];
    const X = (k: number) => M.l + ((k - x0) / Math.max(x1 - x0, 1e-9)) * (W - M.l - M.r);
    const Y = (v: number) => M.t + (1 - (v - y0) / Math.max(y1 - y0, 1e-9)) * (H - M.t - M.b);
    const path = (arr: (number | null)[]) => {
      let d = "";
      let started = false;
      for (const { i, k } of idx) {
        const v = arr[i];
        if (v == null) { started = false; continue; }
        d += `${started ? "L" : "M"}${X(k).toFixed(1)},${Y(v).toFixed(1)} `;
        started = true;
      }
      return d;
    };
    let html = "";
    for (let g = 0; g <= 4; g++) {
      const gy = M.t + (g / 4) * (H - M.t - M.b);
      const val = y1 - (g / 4) * (y1 - y0);
      html += `<line x1="${M.l}" x2="${W - M.r}" y1="${gy}" y2="${gy}" stroke="#141821"/>`;
      html += `<text x="${M.l - 4}" y="${gy + 3}" text-anchor="end" font-size="9" fill="#5c667a">${(val * 100).toFixed(0)}%</text>`;
    }
    html += `<line x1="${X(resp.spot)}" x2="${X(resp.spot)}" y1="${M.t}" y2="${H - M.b}" stroke="#ffb300" stroke-dasharray="3 3"/>`;
    html += `<text x="${X(resp.spot) + 3}" y="${M.t + 10}" font-size="9" fill="#ffb300">SPOT</text>`;
    html += `<path d="${path(resp.call_iv)}" fill="none" stroke="#00d26a" stroke-width="1.4"/>`;
    html += `<path d="${path(resp.put_iv)}" fill="none" stroke="#ff3b30" stroke-width="1.4"/>`;
    html += `<text x="${W - M.r}" y="${M.t + 10}" text-anchor="end" font-size="9" fill="#00d26a">calls</text>`;
    html += `<text x="${W - M.r}" y="${M.t + 22}" text-anchor="end" font-size="9" fill="#ff3b30">puts</text>`;
    html += `<text x="${M.l}" y="${H - 6}" font-size="9" fill="#5c667a">${fmtNum(x0, 0)}</text>`;
    html += `<text x="${W - M.r}" y="${H - 6}" text-anchor="end" font-size="9" fill="#5c667a">${fmtNum(x1, 0)}</text>`;
    html += `<text x="${W / 2}" y="${H - 6}" text-anchor="middle" font-size="9" fill="#5c667a">strike</text>`;
    el.innerHTML = html;
  }, [resp]);
  if (loading && !resp) return <div className="px-2 py-2 text-xs text-amber">LOADING SMILE…</div>;
  if (!resp) return null;
  return (
    <div className="flex min-h-0 flex-1 flex-col px-2 py-2">
      <div className="text-2xs uppercase tracking-widest text-ink-low">
        Implied volatility smile — {resp.expiry} · ATM IV {ivPct(resp.atm_iv)}
      </div>
      <svg ref={ref} className="min-h-0 flex-1" />
    </div>
  );
}

function SurfaceView({ resp, loading }: { resp: SurfaceResp | null; loading: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (resp && canvasRef.current) surface3d(canvasRef.current, resp.moneyness, resp.surface);
  }, [resp]);
  if (loading && !resp) return <div className="px-2 py-2 text-xs text-amber">LOADING SURFACE…</div>;
  if (!resp) return null;
  return (
    <div className="flex min-h-0 flex-1 flex-col px-2 py-2">
      <div className="text-2xs uppercase tracking-widest text-ink-low">
        3D volatility surface — IV over moneyness × expiry (nearest {resp.surface.length} expiries)
      </div>
      <div className="min-h-0 flex-1">
        <canvas ref={canvasRef} className="h-full w-full" />
      </div>
      <div className="mt-1 grid grid-cols-[auto_1fr] gap-1 text-2xs text-ink-low">
        <span>EXPIRY</span>
        <span>{resp.surface.map((s) => s.expiry.slice(5)).join(" · ")}</span>
      </div>
    </div>
  );
}

function GreeksCalc({ spot: spotProp, initStrike }: { spot?: number; initStrike?: number | null }) {
  const [S, setS] = useState(String(spotProp ?? 100));
  const [K, setK] = useState(String(spotProp ?? 100));
  const [pctDiff, setPctDiff] = useState(0);
  const [ivPct_, setIvPct] = useState("30");
  const [tDays, setTDays] = useState(30);
  const [rate, setRate] = useState(4.3);
  const [kind, setKind] = useState<"call" | "put">("call");
  const [style, setStyle] = useState<"euro" | "american">("euro");

  useEffect(() => {
    if (spotProp) {
      setS(String(+spotProp.toFixed(2)));
      setK(String(+(initStrike ?? spotProp).toFixed(2)));
      setPctDiff(0);
    }
  }, [spotProp, initStrike]);

  const num = (v: string, d = 0) => (parseFloat(v) || d);
  const spot = num(S), strike = num(K, spot);
  const effStrike = strike * (1 + pctDiff / 100);
  const sigma = num(ivPct_, 30) / 100;
  const T = Math.max(tDays, 0.5) / 365;
  const r = rate / 100;

  const bsmG = bsm(spot, effStrike, T, r, sigma, kind);
  const binPx = binomial(spot, effStrike, T, r, sigma, kind, style === "american", 250);
  const ivBack = impliedVol(bsmG.price, spot, effStrike, T, r, kind);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto px-2 py-2">
      <div className="grid grid-cols-3 gap-x-4 gap-y-1 lg:grid-cols-6">
        <Field label="SPOT" value={S} onChange={setS} />
        <Field label={`STRIKE (${pctDiff >= 0 ? "+" : ""}${pctDiff}%)`} value={fmtNum(effStrike, effStrike >= 1000 ? 0 : 2)} readOnly />
        <Field label="IV %" value={ivPct_} onChange={setIvPct} />
        <label className="flex flex-col gap-0.5">
          <span className="text-2xs uppercase text-ink-low">T (days)</span>
          <select value={tDays} onChange={(e) => setTDays(+e.target.value)}
            className="border border-obsidian-line bg-obsidian px-1 py-0.5 text-xs text-ink-hi outline-none">
            {[7, 14, 30, 60, 90, 180, 365, 730].map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </label>
        <Field label="RATE %" value={String(rate)} onChange={(v) => setRate(+v || 0)} />
        <div className="flex items-end gap-1">
          <button onClick={() => setKind(kind === "call" ? "put" : "call")}
            className={`border px-2 py-0.5 text-2xs ${kind === "call" ? "border-up/50 text-up" : "border-down/50 text-down"}`}>
            {kind.toUpperCase()}
          </button>
          <button onClick={() => setStyle(style === "euro" ? "american" : "euro")}
            className="border border-obsidian-line px-2 py-0.5 text-2xs text-ink-mid">
            {style === "euro" ? "BSM (EURO)" : "BINOMIAL (AMER)"}
          </button>
        </div>
        <div className="col-span-3 flex items-center gap-1 lg:col-span-6">
          <span className="text-2xs uppercase text-ink-low">MONEYNESS</span>
          {[-20, -10, -5, 0, 5, 10, 20].map((d) => (
            <button key={d} onClick={() => setPctDiff(d)}
              className={`border px-1 text-2xs ${pctDiff === d ? "border-amber-dim text-amber" : "border-obsidian-line text-ink-low"}`}>
              {d > 0 ? "+" : ""}{d}%
            </button>
          ))}
        </div>
      </div>

      <div className="mt-2 grid grid-cols-3 border border-l border-t border-obsidian-soft lg:grid-cols-6">
        <G label="Price (BSM)" value={fmtNum(bsmG.price, 3)} cls="text-amber" />
        <G label={style === "euro" ? "Price (model)" : `Price (binomial ${style})`} value={fmtNum(binPx, 3)} />
        <G label="Delta" value={fmtNum(bsmG.delta, 4)} cls="text-term" />
        <G label="Gamma" value={fmtNum(bsmG.gamma, 4)} />
        <G label="Theta /day" value={fmtNum(bsmG.theta, 3)} cls="text-down" />
        <G label="Vega /1%iv" value={fmtNum(bsmG.vega, 3)} />
        <G label="Rho /1%rate" value={fmtNum(bsmG.rho, 3)} />
        <G label="IV (from price)" value={ivBack != null ? `${(ivBack * 100).toFixed(2)}%` : "—"} />
        <G label="Intrinsic" value={fmtNum(kind === "call" ? Math.max(spot - effStrike, 0) : Math.max(effStrike - spot, 0), 3)} />
        <G label="Time value" value={fmtNum(Math.max(bsmG.price - (kind === "call" ? Math.max(spot - effStrike, 0) : Math.max(effStrike - spot, 0)), 0), 3)} />
        <G label="Moneyness K/S" value={fmtNum(effStrike / spot, 3)} />
        <G label="Breakeven" value={fmtNum(kind === "call" ? effStrike + bsmG.price : effStrike - bsmG.price, 2)} />
      </div>
      <div className="mt-1 text-2xs text-ink-low">
        Black-Scholes-Merton closed form + CRR binomial tree (American early exercise), computed client-side in TS —
        mirrors the backend numpy engine. Click any chain row to load that strike.
      </div>
    </div>
  );
}

function Field({ label, value, onChange, readOnly }: { label: string; value: string; onChange?: (v: string) => void; readOnly?: boolean }) {
  return (
    <label className="flex flex-col gap-0.5">
      <span className="text-2xs uppercase text-ink-low">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        readOnly={readOnly}
        className="num border border-obsidian-line bg-obsidian px-1 py-0.5 text-xs text-ink-hi outline-none focus:border-term/60"
      />
    </label>
  );
}

function G({ label, value, cls = "text-ink-hi" }: { label: string; value: string; cls?: string }) {
  return (
    <div className="border-b border-r border-obsidian-soft px-2 py-1.5">
      <div className="text-2xs uppercase tracking-wider text-ink-low">{label}</div>
      <div className={`num text-sm ${cls}`}>{value}</div>
    </div>
  );
}

function ivPct(v: number | null | undefined): string {
  if (v == null || !isFinite(v)) return "—";
  return `${(v * 100).toFixed(1)}%`;
}

function fmtPct(v: number | null | undefined): string {
  if (v == null || !isFinite(v)) return "—";
  return `${(v * 100).toFixed(2)}%`;
}
