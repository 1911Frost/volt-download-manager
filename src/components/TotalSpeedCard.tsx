import React, { useEffect, useRef, useState } from "react";
import { Gauge } from "@phosphor-icons/react";
import { ThemePalette } from "../themes";
import { formatSpeed } from "../utils/format";

interface TotalSpeedCardProps {
  title: string;
  speed: number;
  peakSpeed: number;
  speedLimitMbps: number;
  theme: ThemePalette;
}

function splitSpeedValue(bytesPerSec: number): { value: string; unit: string } {
  if (!bytesPerSec || bytesPerSec <= 0.5) return { value: "0", unit: "B/s" };
  if (bytesPerSec < 1024) return { value: `${Math.round(bytesPerSec)}`, unit: "B/s" };
  if (bytesPerSec < 1024 * 1024) {
    return { value: (bytesPerSec / 1024).toFixed(0), unit: "KB/s" };
  }
  return { value: (bytesPerSec / (1024 * 1024)).toFixed(1), unit: "MB/s" };
}

/** Converts points into a silky Catmull-Rom -> Cubic Bézier SVG path */
function buildSmoothPath(coords: Array<[number, number]>): string {
  if (coords.length < 2) return "";
  let d = `M${coords[0][0].toFixed(2)},${coords[0][1].toFixed(2)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${cp1x.toFixed(2)},${cp1y.toFixed(2)} ${cp2x.toFixed(2)},${cp2y.toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`;
  }
  return d;
}

const SAMPLE_COUNT = 72; // 72 smooth points for 60fps ribbon

export const TotalSpeedCard: React.FC<TotalSpeedCardProps> = ({
  title,
  speed,
  peakSpeed,
  speedLimitMbps,
  theme,
}) => {
  const targetSpeedRef = useRef(speed);
  targetSpeedRef.current = speed;

  const smoothedRef = useRef(0);
  const scaleRef = useRef(1024 * 1024);
  const samplesRef = useRef<number[]>(Array(SAMPLE_COUNT).fill(0));
  const linePathRef = useRef<SVGPathElement>(null);
  const areaPathRef = useRef<SVGPathElement>(null);
  const [displaySpeed, setDisplaySpeed] = useState(0);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let sampleAccum = 0;
    let textAccum = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      // Exponential smoothing toward live target speed at 60fps
      const alpha = 1 - Math.exp(-dt * 8.5);
      smoothedRef.current += (targetSpeedRef.current - smoothedRef.current) * alpha;
      if (smoothedRef.current < 1 && targetSpeedRef.current === 0) {
        smoothedRef.current = 0;
      }

      // Push a new point every ~45ms for fluid horizontal scrolling
      sampleAccum += dt;
      if (sampleAccum >= 0.045) {
        sampleAccum = 0;
        const arr = samplesRef.current;
        arr.shift();
        arr.push(smoothedRef.current);
      }

      // Smoothly adapt Y-axis ceiling so peaks never jump abruptly
      const arr = samplesRef.current;
      let maxSample = 1024 * 1024;
      for (let i = 0; i < arr.length; i++) {
        if (arr[i] > maxSample) maxSample = arr[i];
      }
      const targetScale = maxSample * 1.15;
      scaleRef.current += (targetScale - scaleRef.current) * (1 - Math.exp(-dt * 5));

      // Update SVG paths directly via DOM ref (zero React re-renders at 60fps!)
      const w = 180;
      const h = 44;
      const padY = 4;
      const stepX = w / (arr.length - 1);
      const coords: Array<[number, number]> = new Array(arr.length);
      for (let i = 0; i < arr.length; i++) {
        const ratio = Math.min(1, arr[i] / Math.max(1, scaleRef.current));
        const y = h - padY - ratio * (h - padY * 2);
        coords[i] = [i * stepX, y];
      }

      const line = buildSmoothPath(coords);
      if (linePathRef.current) linePathRef.current.setAttribute("d", line);
      if (areaPathRef.current) {
        areaPathRef.current.setAttribute("d", `${line} L${w},${h} L0,${h} Z`);
      }

      // Update numeric readout ~12x/sec for readable numbers without React overhead
      textAccum += dt;
      if (textAccum >= 0.08) {
        textAccum = 0;
        setDisplaySpeed(smoothedRef.current);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const { value, unit } = splitSpeedValue(displaySpeed);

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

      {/* 60fps Smooth Bézier Sparkline */}
      <div className="w-full h-[44px] my-0.5">
        <svg viewBox="0 0 180 44" preserveAspectRatio="none" className="w-full h-full overflow-visible">
          <defs>
            <linearGradient id="voltSpeedGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={theme.accent} stopOpacity="0.32" />
              <stop offset="100%" stopColor={theme.accent} stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <path ref={areaPathRef} d="M0,40 L180,40 L180,44 L0,44 Z" fill="url(#voltSpeedGrad)" />
          <path
            ref={linePathRef}
            d="M0,40 L180,40"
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
