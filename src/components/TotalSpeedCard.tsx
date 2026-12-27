import React, { useMemo } from "react";
import { Gauge } from "@phosphor-icons/react";
import { ThemePalette } from "../themes";
import { formatSpeed } from "../utils/format";

interface TotalSpeedCardProps {
  title: string;
  speed: number;
  peakSpeed: number;
  history: number[];
  speedLimitMbps: number;
  theme: ThemePalette;
}

function splitSpeedValue(bytesPerSec: number): { value: string; unit: string } {
  if (!bytesPerSec || bytesPerSec <= 0) return { value: "0", unit: "B/s" };
  if (bytesPerSec < 1024) return { value: `${Math.round(bytesPerSec)}`, unit: "B/s" };
  if (bytesPerSec < 1024 * 1024) {
    return { value: (bytesPerSec / 1024).toFixed(0), unit: "KB/s" };
  }
  return { value: (bytesPerSec / (1024 * 1024)).toFixed(1), unit: "MB/s" };
}

export const TotalSpeedCard: React.FC<TotalSpeedCardProps> = ({
  title,
  speed,
  peakSpeed,
  history,
  speedLimitMbps,
  theme,
}) => {
  const { value, unit } = splitSpeedValue(speed);

  const { linePath, areaPath } = useMemo(() => {
    const w = 180;
    const h = 42;
    const padY = 4;
    const pts = history.length >= 2 ? history : [0, 0];
    const maxVal = Math.max(...pts, 1024 * 1024); // min 1 MB/s scale so idle stays flat at bottom
    const stepX = w / (pts.length - 1);

    const coords = pts.map((v, i) => {
      const x = i * stepX;
      const ratio = Math.min(1, v / maxVal);
      const y = h - padY - ratio * (h - padY * 2);
      return [x, y] as const;
    });

    const line = coords
      .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`)
      .join(" ");
    const area = `${line} L${w},${h} L0,${h} Z`;
    return { linePath: line, areaPath: area };
  }, [history]);

  return (
    <div
      style={{ backgroundColor: theme.cardBg, borderColor: theme.border }}
      className="p-3 rounded-xl border mt-2 flex flex-col gap-1.5"
    >
      <div
        style={{ color: theme.textMuted }}
        className="text-[10px] font-semibold uppercase tracking-wider"
      >
        {title}
      </div>

      <div className="flex items-baseline gap-1 font-mono leading-none">
        <span className="text-2xl font-bold tracking-tight">{value}</span>
        <span style={{ color: theme.textSecondary }} className="text-xs font-medium">
          {unit}
        </span>
      </div>

      {/* Live Sparkline Graph */}
      <div className="w-full h-[42px] my-0.5">
        <svg viewBox="0 0 180 42" preserveAspectRatio="none" className="w-full h-full overflow-visible">
          <defs>
            <linearGradient id="voltSpeedGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={theme.accent} stopOpacity="0.32" />
              <stop offset="100%" stopColor={theme.accent} stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <path d={areaPath} fill="url(#voltSpeedGrad)" />
          <path
            d={linePath}
            fill="none"
            stroke={theme.accent}
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      {/* Bottom Limit + Peak Row */}
      <div
        style={{ color: theme.textMuted }}
        className="flex items-center justify-between text-[10.5px] pt-0.5"
      >
        <span className="flex items-center gap-1 truncate">
          <Gauge size={12} weight="duotone" />
          <span>Limite</span>
          <strong style={{ color: theme.textPrimary }} className="font-semibold">
            {speedLimitMbps > 0 ? `${speedLimitMbps} MB/s` : "Desligado"}
          </strong>
        </span>
        <span className="font-mono shrink-0">
          Pico{" "}
          <strong style={{ color: theme.textPrimary }} className="font-semibold">
            {peakSpeed > 0 ? formatSpeed(peakSpeed) : "0 B/s"}
          </strong>
        </span>
      </div>
    </div>
  );
};
