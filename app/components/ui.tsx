import type { ReactNode } from "react";

export type Tone = "neutral" | "amber" | "green" | "red" | "gray";

export function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`chip chip-${tone}`}>{children}</span>;
}

export function LiveDot({ tone = "amber" }: { tone?: Tone }) {
  return <span className={`live-dot live-dot-${tone}`} aria-hidden="true" />;
}

export function Bar({
  value,
  max,
  stop,
}: {
  value: number;
  max: number;
  stop: number;
}) {
  const safeMax = max > 0 ? max : 1;
  const width = Math.max(0, Math.min(100, (value / safeMax) * 100));
  const stopPosition = Math.max(0, Math.min(100, (stop / safeMax) * 100));
  const hot = value >= stop;
  return (
    <div className="bar" aria-hidden="true">
      <div className={`bar-fill ${hot ? "bar-fill-hot" : ""}`} style={{ width: `${width}%` }} />
      <div className="bar-stop" style={{ left: `${stopPosition}%` }} />
    </div>
  );
}

export function Sparkline({ values, hot }: { values: number[]; hot: boolean }) {
  if (values.length < 2) {
    return null;
  }
  const width = 320;
  const height = 44;
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const range = maximum - minimum || 1;
  const points = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * width;
      const y = height - ((value - minimum) / range) * height;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg
      className="spark"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="WIF price over recent samples"
    >
      <polyline className={`spark-line ${hot ? "spark-line-hot" : ""}`} points={points} />
    </svg>
  );
}