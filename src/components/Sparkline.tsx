const W = 110;
const H = 28;

/** Tiny dependency-free sparkline (WEI cards, risk cards). */
export default function Sparkline({
  values,
  color = "#35d6e6",
}: {
  values: number[];
  color?: string;
}) {
  if (!values || values.length < 2) {
    return <svg width={W} height={H} />;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * (W - 2) + 1;
      const y = H - 3 - ((v - min) / span) * (H - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const lastY = H - 3 - ((values[values.length - 1] - min) / span) * (H - 6);
  return (
    <svg width={W} height={H} className="overflow-visible">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.2" />
      <circle cx={W - 1} cy={lastY} r="1.6" fill={color} />
    </svg>
  );
}
