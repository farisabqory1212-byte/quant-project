/** Dependency-free SVG/canvas chart primitives for the quant panels.
 *  Dark-terminal palette consistent with tailwind.config.js. */

export interface Pt {
  t: number;
  v: number;
}

const AXIS = "#1c202b";
const GRID = "#141821";

function niceExtent(min: number, max: number): [number, number] {
  if (!isFinite(min) || !isFinite(max)) return [0, 1];
  if (min === max) return [min * 0.98, max * 1.02 + 1e-9];
  const pad = (max - min) * 0.06;
  return [min - pad, max + pad];
}

/** Percentile fan chart (P5-P95 shaded, P25-P75 darker, median line). */
export function fanChart(
  el: SVGSVGElement,
  steps: number[],
  bands: { p5: number[]; p25: number[]; p50: number[]; p75: number[]; p95: number[] },
  opts: { history?: Pt[]; spot?: number; height?: number } = {},
) {
  const W = el.clientWidth || 600;
  const H = opts.height ?? Math.max(180, el.clientHeight || 220);
  el.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const M = { l: 44, r: 10, t: 10, b: 18 };
  const all = [...bands.p5, ...bands.p95, opts.spot ?? 0];
  const [y0, y1] = niceExtent(Math.min(...all), Math.max(...all));
  const xMax = Math.max(steps[steps.length - 1] ?? 1, 1);
  const x = (d: number) => M.l + (d / xMax) * (W - M.l - M.r);
  const y = (v: number) => M.t + (1 - (v - y0) / (y1 - y0)) * (H - M.t - M.b);
  const line = (vals: number[]) => steps.map((s, i) => `${x(s).toFixed(1)},${y(vals[i]).toFixed(1)}`).join(" ");

  let html = "";
  // grid
  for (let g = 0; g <= 4; g++) {
    const gy = M.t + (g / 4) * (H - M.t - M.b);
    const val = y1 - (g / 4) * (y1 - y0);
    html += `<line x1="${M.l}" x2="${W - M.r}" y1="${gy}" y2="${gy}" stroke="${GRID}"/>`;
    html += `<text x="${M.l - 5}" y="${gy + 3}" text-anchor="end" font-size="9" fill="#5c667a">${fmtAxis(val)}</text>`;
  }
  // percentile bands
  html += `<polygon points="${line(bands.p5)} ${steps.map((s, i) => `${x(steps[steps.length - 1 - i]).toFixed(1)},${y(bands.p95[steps.length - 1 - i]).toFixed(1)}`).join(" ")}" fill="#35d6e6" opacity="0.10"/>`;
  html += `<polygon points="${line(bands.p25)} ${steps.map((s, i) => `${x(steps[steps.length - 1 - i]).toFixed(1)},${y(bands.p75[steps.length - 1 - i]).toFixed(1)}`).join(" ")}" fill="#35d6e6" opacity="0.16"/>`;
  html += `<polyline points="${line(bands.p5)}" fill="none" stroke="#35d6e6" stroke-width="0.7" stroke-dasharray="3 2" opacity="0.7"/>`;
  html += `<polyline points="${line(bands.p95)}" fill="none" stroke="#35d6e6" stroke-width="0.7" stroke-dasharray="3 2" opacity="0.7"/>`;
  // median
  html += `<polyline points="${line(bands.p50)}" fill="none" stroke="#ffb300" stroke-width="1.6"/>`;
  // history tail
  if (opts.history && opts.history.length > 1) {
    const hist = opts.history.slice(-60);
    const hp = hist.map((p, i) => `${(M.l + (i / (hist.length - 1)) * (W - M.l - M.r) * 0.28).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
    html += `<polyline points="${hp}" fill="none" stroke="#9aa3b2" stroke-width="1"/>`;
    html += `<line x1="${M.l + (W - M.l - M.r) * 0.28}" x2="${M.l + (W - M.l - M.r) * 0.28}" y1="${M.t}" y2="${H - M.b}" stroke="${AXIS}" stroke-dasharray="2 3"/>`;
    html += `<text x="${M.l + (W - M.l - M.r) * 0.28 + 4}" y="${M.t + 10}" font-size="8" fill="#5c667a">HIST</text>`;
  }
  // spot line
  if (opts.spot != null) {
    html += `<line x1="${M.l}" x2="${W - M.r}" y1="${y(opts.spot)}" y2="${y(opts.spot)}" stroke="#00d26a" stroke-width="0.8" stroke-dasharray="4 3" opacity="0.8"/>`;
    html += `<text x="${W - M.r - 2}" y="${y(opts.spot) - 4}" text-anchor="end" font-size="9" fill="#00d26a">SPOT</text>`;
  }
  // x labels
  for (const frac of [0, 0.5, 1]) {
    const d = Math.round(xMax * frac);
    html += `<text x="${x(d)}" y="${H - 4}" text-anchor="${frac === 0 ? "start" : frac === 1 ? "end" : "middle"}" font-size="9" fill="#5c667a">+${d}d</text>`;
  }
  el.innerHTML = html;
}

/** Vertical histogram with an optional loss-marker line. */
export function histogram(
  el: SVGSVGElement,
  edges: number[],
  counts: number[],
  opts: { marker?: number; color?: string; height?: number; xlabel?: string } = {},
) {
  const W = el.clientWidth || 600;
  const H = opts.height ?? Math.max(140, el.clientHeight || 160);
  el.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const M = { l: 34, r: 10, t: 8, b: 20 };
  const maxC = Math.max(...counts, 1);
  const [x0, x1] = niceExtent(Math.min(...edges), Math.max(...edges));
  const bw = (W - M.l - M.r) / Math.max(edges.length - 1, 1);
  const y = (c: number) => M.t + (1 - c / maxC) * (H - M.t - M.b);
  const x = (v: number) => M.l + ((v - x0) / (x1 - x0)) * (W - M.l - M.r);
  const color = opts.color ?? "#35d6e6";

  let html = "";
  for (let g = 0; g <= 3; g++) {
    const gy = M.t + (g / 3) * (H - M.t - M.b);
    html += `<line x1="${M.l}" x2="${W - M.r}" y1="${gy}" y2="${gy}" stroke="${GRID}"/>`;
    html += `<text x="${M.l - 4}" y="${gy + 3}" text-anchor="end" font-size="8" fill="#5c667a">${Math.round((maxC * (3 - g)) / 3)}</text>`;
  }
  counts.forEach((c, i) => {
    const bx = x(edges[i]);
    const w2 = Math.max(x(edges[i + 1]) - bx - 1, 1);
    html += `<rect x="${bx.toFixed(1)}" y="${y(c).toFixed(1)}" width="${w2.toFixed(1)}" height="${(H - M.b - y(c)).toFixed(1)}" fill="${color}" opacity="0.55"/>`;
  });
  if (opts.marker != null && isFinite(opts.marker)) {
    html += `<line x1="${x(opts.marker)}" x2="${x(opts.marker)}" y1="${M.t}" y2="${H - M.b}" stroke="#ff3b30" stroke-width="1.2"/>`;
    html += `<text x="${x(opts.marker) + 3}" y="${M.t + 10}" font-size="9" fill="#ff3b30">VaR95</text>`;
  }
  for (const frac of [0, 0.5, 1]) {
    const v = x0 + (x1 - x0) * frac;
    html += `<text x="${x(v)}" y="${H - 6}" text-anchor="${frac === 0 ? "start" : frac === 1 ? "end" : "middle"}" font-size="8" fill="#5c667a">${fmtAxis(v)}</text>`;
  }
  if (opts.xlabel) html += `<text x="${W - M.r}" y="${M.t + 10}" text-anchor="end" font-size="8" fill="#5c667a">${opts.xlabel}</text>`;
  el.innerHTML = html;
}

/** Multi-series line chart (rolling vs EWMA vol). */
export function multiLine(
  el: SVGSVGElement,
  series: { pts: Pt[]; color: string; label: string; dashed?: boolean }[],
  opts: { height?: number } = {},
) {
  const W = el.clientWidth || 600;
  const H = opts.height ?? Math.max(150, el.clientHeight || 180);
  el.setAttribute("viewBox", `0 0 ${W} ${H}`);
  const M = { l: 40, r: 10, t: 10, b: 18 };
  const vals = series.flatMap((s) => s.pts.map((p) => p.v)).filter(isFinite);
  const [y0, y1] = niceExtent(Math.min(...vals), Math.max(...vals));
  const tVals = series.flatMap((s) => s.pts.map((p) => p.t));
  const [t0, t1] = [Math.min(...tVals), Math.max(...tVals)];
  const x = (t: number) => M.l + ((t - t0) / Math.max(t1 - t0, 1)) * (W - M.l - M.r);
  const y = (v: number) => M.t + (1 - (v - y0) / Math.max(y1 - y0, 1e-9)) * (H - M.t - M.b);

  let html = "";
  for (let g = 0; g <= 4; g++) {
    const gy = M.t + (g / 4) * (H - M.t - M.b);
    const val = y1 - (g / 4) * (y1 - y0);
    html += `<line x1="${M.l}" x2="${W - M.r}" y1="${gy}" y2="${gy}" stroke="${GRID}"/>`;
    html += `<text x="${M.l - 5}" y="${gy + 3}" text-anchor="end" font-size="9" fill="#5c667a">${fmtAxis(val)}</text>`;
  }
  for (const s of series) {
    const pts = s.pts.filter((p) => isFinite(p.v));
    if (pts.length < 2) continue;
    const d = pts.map((p) => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
    html += `<polyline points="${d}" fill="none" stroke="${s.color}" stroke-width="1.4"${s.dashed ? ' stroke-dasharray="4 3"' : ""}/>`;
  }
  // legend
  let lx = M.l + 4;
  for (const s of series) {
    html += `<rect x="${lx}" y="${M.t}" width="10" height="3" fill="${s.color}"/><text x="${lx + 14}" y="${M.t + 5}" font-size="9" fill="#9aa3b2">${s.label}</text>`;
    lx += 14 + s.label.length * 6 + 14;
  }
  el.innerHTML = html;
}

/** Correlation heatmap cell color (cyan positive, amber negative). */
export function corrColor(v: number | null): string {
  if (v == null) return "transparent";
  const a = Math.min(Math.abs(v), 1);
  if (v >= 0) return `rgba(53, 214, 230, ${(0.08 + a * 0.5).toFixed(2)})`;
  return `rgba(255, 179, 0, ${(0.08 + a * 0.5).toFixed(2)})`;
}

function fmtAxis(v: number): string {
  const a = Math.abs(v);
  if (a >= 10000) return (v / 1000).toFixed(0) + "k";
  if (a >= 1000) return (v / 1000).toFixed(1) + "k";
  if (a >= 10) return v.toFixed(0);
  if (a >= 1) return v.toFixed(1);
  return v.toFixed(2);
}

/** Pseudo-3D isometric volatility surface, drawn on canvas. */
export function surface3d(
  canvas: HTMLCanvasElement,
  moneyness: number[],
  rows: { expiry: string; t_years: number; iv: (number | null)[] }[],
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const W = canvas.clientWidth || 520;
  const H = canvas.clientHeight || 300;
  canvas.width = W * 2; // retina
  canvas.height = H * 2;
  ctx.scale(2, 2);
  ctx.clearRect(0, 0, W, H);

  const nR = rows.length;
  const nC = moneyness.length;
  if (!nR || !nC) return;

  // project: iso axes
  const ox = W * 0.10, oy = H * 0.78;
  const axX = { x: W * 0.74, y: -H * 0.18 };   // moneyness -> right+up
  const axY = { x: -W * 0.16, y: -H * 0.52 };  // expiry -> left+up (depth)
  const zScale = H * 0.34;
  const ivs = rows.flatMap((r) => r.iv.filter((v) => v != null && isFinite(v))) as number[];
  if (!ivs.length) return;
  const z0 = Math.min(...ivs), z1 = Math.max(...ivs);

  const P = (i: number, j: number, v: number) => ({
    x: ox + (j / (nC - 1)) * axX.x + ((i / (nR - 1)) * axY.x),
    y: oy + (j / (nC - 1)) * axX.y + ((i / (nR - 1)) * axY.y) - ((v - z0) / Math.max(z1 - z0, 1e-9)) * zScale,
  });

  // fill quads colored by relative IV (viridis-ish cyan -> amber)
  for (let i = 0; i < nR - 1; i++) {
    for (let j = 0; j < nC - 1; j++) {
      const v00 = rows[i].iv[j], v10 = rows[i + 1].iv[j], v01 = rows[i].iv[j + 1], v11 = rows[i + 1].iv[j + 1];
      if (v00 == null || v10 == null || v01 == null || v11 == null) continue;
      const avg = (v00 + v10 + v01 + v11) / 4;
      const f = (avg - z0) / Math.max(z1 - z0, 1e-9);
      const rC = Math.round(53 + f * 202);
      const gC = Math.round(214 - f * 35);
      const bC = Math.round(230 - f * 214);
      const a = P(i, j, v00), b = P(i, j + 1, v01), c = P(i + 1, j + 1, v11), d = P(i + 1, j, v10);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
      ctx.closePath();
      ctx.fillStyle = `rgba(${rC},${gC},${bC},0.55)`;
      ctx.fill();
      ctx.strokeStyle = "rgba(232,234,240,0.28)";
      ctx.stroke();
    }
  }
  // wireframe lines for structure
  ctx.strokeStyle = "rgba(53,214,230,0.5)";
  for (let i = 0; i < nR; i++) {
    const pts = rows[i].iv.map((v, j) => (v == null ? null : P(i, j, v))).filter(Boolean) as { x: number; y: number }[];
    if (pts.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }

  // axis labels
  ctx.fillStyle = "#5c667a";
  ctx.font = "9px ui-monospace, monospace";
  ctx.fillText(`moneyness ${moneyness[0].toFixed(2)} -> ${moneyness[moneyness.length - 1].toFixed(2)}`, ox, oy + 14);
  ctx.fillText(`expiry ${rows[0]?.expiry ?? ""} -> ${rows[nR - 1]?.expiry ?? ""}`, ox - 6, oy + 26);
  ctx.fillText(`IV ${z0.toFixed(2)} - ${z1.toFixed(2)}`, W - 110, 14);
}
