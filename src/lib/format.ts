export const fmtNum = (v: number | null | undefined, dp = 2): string =>
  v == null || !isFinite(v)
    ? "—"
    : v.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });

export const fmtCompact = (v: number | null | undefined): string => {
  if (v == null || !isFinite(v)) return "—";
  const abs = Math.abs(v);
  if (abs >= 1e12) return (v / 1e12).toFixed(2) + "T";
  if (abs >= 1e9) return (v / 1e9).toFixed(2) + "B";
  if (abs >= 1e6) return (v / 1e6).toFixed(2) + "M";
  if (abs >= 1e3) return (v / 1e3).toFixed(1) + "K";
  return v.toFixed(2);
};

export const fmtPct = (v: number | null | undefined, dp = 2): string =>
  v == null || !isFinite(v) ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(dp)}%`;

export const chgClass = (v: number | null | undefined): string =>
  v == null || v === 0 ? "text-ink-mid" : v > 0 ? "text-up" : "text-down";

export const fmtDate = (tsSec: number): string =>
  new Date(tsSec * 1000).toISOString().slice(0, 10);

export const fmtHhmm = (tsSec: number): string =>
  new Date(tsSec * 1000).toLocaleTimeString("en-GB", { hour12: false });
