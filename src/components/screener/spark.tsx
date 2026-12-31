import { memo } from "react";
import { DN_HEX, UP_HEX } from "./format";

/** 24h price line with a soft fill. `fluid` stretches to the container's width. */
export const Spark = memo(function Spark({ pts, w = 104, h = 30, fluid }: { pts: number[]; w?: number; h?: number; fluid?: boolean }) {
  if (pts.length < 3) return <span className="text-txt-muted text-[12px]">building…</span>;
  const pad = 2;
  const lo = Math.min(...pts), hi = Math.max(...pts);
  const span = hi - lo || hi * 0.001 || 1;
  const x = (i: number) => (i / (pts.length - 1)) * w;
  const y = (v: number) => pad + (1 - (v - lo) / span) * (h - pad * 2);
  const line = pts.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const up = pts[pts.length - 1] >= pts[0];
  const c = up ? UP_HEX : DN_HEX;
  const id = `g${up ? "u" : "d"}`;
  return (
    <svg width={fluid ? "100%" : w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio={fluid ? "none" : undefined} className="inline-block align-middle">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={c} stopOpacity="0.22" />
          <stop offset="100%" stopColor={c} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line}L${w},${h}L0,${h}Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={c} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
});
