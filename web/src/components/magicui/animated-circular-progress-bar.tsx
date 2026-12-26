// Adapted from Magic UI Animated Circular Progress Bar. See public/ui-licenses.txt.
import { cn } from "../../lib/utils";

interface AnimatedCircularProgressBarProps {
  label: string;
  value: number;
  max: number;
  className?: string;
  precision?: number;
}

export function AnimatedCircularProgressBar({
  label,
  value,
  max,
  className,
  precision = 0,
}: AnimatedCircularProgressBarProps) {
  if (!(max > 0) || !Number.isFinite(value)) return null;
  const percent = Math.max(0, Math.min(100, (value / max) * 100));
  const circumference = 2 * Math.PI * 45;
  const filled = (percent / 100) * circumference;
  const color = percent >= 100 ? "var(--ok-text)" : "var(--brand-ink)";

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Number(percent.toFixed(precision))}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn(
        "relative grid size-24 shrink-0 place-items-center text-base font-semibold tabular-nums",
        className
      )}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        fill="none"
        strokeWidth={8}
        className="absolute inset-0 size-full -rotate-90"
      >
        <circle cx="50" cy="50" r="45" stroke="var(--bg-track)" />
        <circle
          cx="50"
          cy="50"
          r="45"
          stroke={color}
          strokeLinecap={filled === 0 ? "butt" : "round"}
          strokeDasharray={circumference}
          strokeDashoffset={circumference - filled}
          className="motion-safe:transition-[stroke-dashoffset,stroke] motion-safe:duration-200"
        />
      </svg>
      <span style={{ color }}>{percent.toFixed(precision)}%</span>
    </div>
  );
}
