export interface Candle {
  time: number; // epoch seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface LinePoint {
  time: number;
  value: number;
}

export function sma(candles: Candle[], n: number): LinePoint[] {
  const out: LinePoint[] = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close;
    if (i >= n) sum -= candles[i - n].close;
    if (i >= n - 1) out.push({ time: candles[i].time, value: sum / n });
  }
  return out;
}

export function ema(candles: Candle[], n: number): LinePoint[] {
  if (candles.length < n) return [];
  const k = 2 / (n + 1);
  const out: LinePoint[] = [];
  let prev = 0;
  for (let i = 0; i < n; i++) prev += candles[i].close;
  prev /= n;
  out.push({ time: candles[n - 1].time, value: prev });
  for (let i = n; i < candles.length; i++) {
    prev = candles[i].close * k + prev * (1 - k);
    out.push({ time: candles[i].time, value: prev });
  }
  return out;
}

export function rsi(candles: Candle[], n = 14): LinePoint[] {
  if (candles.length <= n) return [];
  const out: LinePoint[] = [];
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = candles[i].close - candles[i - 1].close;
    if (d >= 0) gain += d;
    else loss -= d;
  }
  let ag = gain / n;
  let al = loss / n;
  out.push({ time: candles[n].time, value: 100 - 100 / (1 + ag / (al || 1e-9)) });
  for (let i = n + 1; i < candles.length; i++) {
    const d = candles[i].close - candles[i - 1].close;
    ag = (ag * (n - 1) + Math.max(d, 0)) / n;
    al = (al * (n - 1) + Math.max(-d, 0)) / n;
    out.push({ time: candles[i].time, value: 100 - 100 / (1 + ag / (al || 1e-9)) });
  }
  return out;
}

export function macd(candles: Candle[], fast = 12, slow = 26, signal = 9) {
  const ef = ema(candles, fast);
  const es = ema(candles, slow);
  const esMap = new Map(es.map((p) => [p.time, p.value]));
  const macdLine: LinePoint[] = [];
  for (const p of ef) {
    const s = esMap.get(p.time);
    if (s !== undefined) macdLine.push({ time: p.time, value: p.value - s });
  }
  if (macdLine.length < signal) return { macdLine, signalLine: [], hist: [] };
  const k = 2 / (signal + 1);
  const signalLine: LinePoint[] = [];
  let prev = 0;
  for (let i = 0; i < signal; i++) prev += macdLine[i].value;
  prev /= signal;
  signalLine.push({ time: macdLine[signal - 1].time, value: prev });
  for (let i = signal; i < macdLine.length; i++) {
    prev = macdLine[i].value * k + prev * (1 - k);
    signalLine.push({ time: macdLine[i].time, value: prev });
  }
  const sigMap = new Map(signalLine.map((p) => [p.time, p.value]));
  const hist: LinePoint[] = [];
  for (const p of macdLine) {
    const s = sigMap.get(p.time);
    if (s !== undefined) hist.push({ time: p.time, value: p.value - s });
  }
  return { macdLine, signalLine, hist };
}

export function bollinger(candles: Candle[], n = 20, mult = 2) {
  const mid = sma(candles, n);
  const upper: LinePoint[] = [];
  const lower: LinePoint[] = [];
  const midMap = new Map(mid.map((p) => [p.time, p.value]));
  for (let i = n - 1; i < candles.length; i++) {
    const m = midMap.get(candles[i].time);
    if (m === undefined) continue;
    let sq = 0;
    for (let j = i - n + 1; j <= i; j++) sq += (candles[j].close - m) ** 2;
    const sd = Math.sqrt(sq / n);
    upper.push({ time: candles[i].time, value: m + mult * sd });
    lower.push({ time: candles[i].time, value: m - mult * sd });
  }
  return { mid, upper, lower };
}
