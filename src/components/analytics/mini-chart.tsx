"use client";
import { useCallback, useEffect, useId, useState } from "react";
import { flushSync } from "react-dom";
import { ChartCursor } from "@/components/ui/chart-cursor";
import { cn } from "@/lib/utils";

// ════════════════════════════════════════════════════════════════
// Small SVG charts for the Analytics "Now" tabs.
// • Sparkline — a metric's history with its normal range (20th–80th pct) shaded,
//   Glassnode Market Pulse style, and the current value marked.
// • XYChart — numeric x (expiry days, strike), for term structure and smile.
// Measured width (no viewBox stretching), so strokes and dots stay crisp.
// ════════════════════════════════════════════════════════════════

/** Size of an element, re-measured on resize. Callback ref, so it works even when the element mounts after the first render. */
export function useSize<T extends HTMLElement>() {
  const [node, setNode] = useState<T | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const ref = useCallback((el: T | null) => {
    setNode(el);
    if (el) { const r = el.getBoundingClientRect(); setSize({ w: Math.floor(r.width), h: Math.floor(r.height) }); }
  }, []);
  useEffect(() => {
    if (!node) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    ro.observe(node);
    return () => ro.disconnect();
  }, [node]);
  return [ref, size.w, size.h] as const;
}
export function useWidth<T extends HTMLElement>() {
  const [ref, w] = useSize<T>();
  return [ref, w] as const;
}

const fmtDate = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

// ─── Sparkline ──────────────────────────────────────────────────

export function Sparkline({
  series, range, bars, format, height, fill, color = "#D4D4D8", signedBars,
}: {
  series: { t: number; v: number }[];
  range?: { lo: number; hi: number };
  bars?: boolean;
  format: (v: number) => string;
  height?: number;
  /** Grow to the parent's height (parent must be a flex column). */
  fill?: boolean;
  /** Line / bar colour (hex). The normal-range band always stays grey. */
  color?: string;
  /** Bars carry a side (e.g. CVD): green above zero, red below. */
  signedBars?: boolean;
}) {
  const [ref, w, mh] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const gid = useId().replace(/:/g, "");
  if (series.length < 2) return <div className="h-[52px]" />;

  const vs = series.map((p) => p.v);
  let lo = Math.min(...vs, range?.lo ?? Infinity, bars ? 0 : Infinity);
  let hi = Math.max(...vs, range?.hi ?? -Infinity, bars ? 0 : -Infinity);
  if (hi === lo) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.08;
  lo -= pad; hi += pad;
  const H = fill ? Math.max(44, mh) : height ?? 52, PADX = 2;
  const x = (i: number) => PADX + (i / (series.length - 1)) * Math.max(1, w - PADX * 2 - 4);
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  const last = series[series.length - 1];
  const inBand = range ? last.v >= range.lo && last.v <= range.hi : true;
  const lineCol = color;
  const dotCol = inBand ? color : "#FFFFFF";
  const barCol = (v: number, isLast: boolean) =>
    signedBars ? (v >= 0 ? "#1FB880" : "#EF4444") + (isLast ? "" : "B3") : isLast ? dotCol : color + "8C";
  const hv = hover != null ? series[hover] : null;

  return (
    <div
      ref={ref}
      className={cn("relative mt-2", fill && "flex-1 min-h-[44px]")}
      style={fill ? undefined : { height: H }}
      onMouseMove={(e) => {
        if (!w) return;
        const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
        const i = bars
          ? Math.floor(((e.clientX - r.left) / w) * series.length)
          : Math.round(((e.clientX - r.left - PADX) / Math.max(1, w - PADX * 2 - 4)) * (series.length - 1));
        setHover(Math.max(0, Math.min(series.length - 1, i)));
      }}
      onMouseLeave={() => setHover(null)}
    >
      {w > 0 && (
        <svg width={w} height={H} className="block overflow-visible">
          {range && (
            <rect x={0} width={w} y={y(range.hi)} height={Math.max(1, y(range.lo) - y(range.hi))} fill="rgba(255,255,255,0.055)" />
          )}
          {range && <line x1={0} x2={w} y1={y(range.hi)} y2={y(range.hi)} stroke="rgba(255,255,255,0.28)" strokeDasharray="2 3" />}
          {range && <line x1={0} x2={w} y1={y(range.lo)} y2={y(range.lo)} stroke="rgba(255,255,255,0.28)" strokeDasharray="2 3" />}
          {bars ? (
            series.map((p, i) => {
              // Each bar gets an equal slot across the width (works for 5 bars or 90).
              const slot = w / series.length;
              const bw = Math.max(1, Math.min(slot - 1.5, 28));
              const y0 = y(0), y1 = y(p.v);
              return (
                <rect key={p.t} x={i * slot + (slot - bw) / 2} width={bw} y={Math.min(y0, y1)} height={Math.max(1, Math.abs(y1 - y0))}
                  fill={barCol(p.v, i === series.length - 1)} />
              );
            })
          ) : (
            <>
              {/* Gradient fill under the line, fading to the bottom (Overview's area style). */}
              <defs>
                <linearGradient id={`g${gid}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={lineCol} stopOpacity={0.22} />
                  <stop offset="100%" stopColor={lineCol} stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <path d={`${series.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join("")}L${x(series.length - 1).toFixed(1)},${H}L${x(0).toFixed(1)},${H}Z`} fill={`url(#g${gid})`} />
              <path d={series.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join("")} fill="none" stroke={lineCol} strokeOpacity={0.9} strokeWidth={1.5} />
            </>
          )}
          {!bars && <circle cx={x(series.length - 1)} cy={y(last.v)} r={3} fill={dotCol} />}
          {hv && hover != null && !bars && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="rgba(255,255,255,0.25)" />}
        </svg>
      )}
      {hv && (
        <div className="pointer-events-none absolute -top-6 right-0 ds-num text-[12px] text-txt-primary bg-elevated-2 rounded px-1.5 py-0.5 whitespace-nowrap">
          {fmtDate(hv.t)} · {format(hv.v)}
        </div>
      )}
    </div>
  );
}

// ─── XY chart ───────────────────────────────────────────────────

export interface XYSeries { label: string; color: string; pts: { x: number; y: number }[]; dashed?: boolean; /** Gradient fill under the line. */ area?: boolean }

/** Round axis ticks (1 / 2 / 2.5 / 5 × 10ⁿ) covering [lo, hi]. */
export function niceScale(lo: number, hi: number, n = 4): { lo: number; hi: number; step: number; ticks: number[] } {
  const span = hi - lo || Math.abs(hi) || 1;
  const raw = span / n;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= raw) ?? raw;
  let a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
  if (b - a < step) b = a + step;
  // Breathing room: don't let the line sit on the frame.
  if (lo - a < step * 0.12) a -= step;
  if (b - hi < step * 0.12) b += step;
  const ticks: number[] = [];
  for (let v = a; v <= b + step * 1e-6; v += step) ticks.push(+v.toFixed(10));
  return { lo: a, hi: b, step, ticks };
}

export function XYChart({
  series, xFormat, yFormat, vlines = [], hlines = [], height: fixedH, className, xLabel, xScale = "linear", xTicks: xTickSpec, minYSpan = 0,
}: {
  series: XYSeries[];
  xFormat: (x: number) => string;
  yFormat: (y: number) => string;
  vlines?: { x: number; label: string }[];
  /** Horizontal reference lines (e.g. zero); included in the y range. */
  hlines?: { y: number; label?: string }[];
  /** Fixed height; omit to fill the parent (which needs a definite height). */
  height?: number;
  className?: string;
  xLabel?: string;
  /** "sqrt" spreads short expiries out (time axes). */
  xScale?: "linear" | "sqrt";
  /** Custom x labels (e.g. expiry dates); overlapping ones are skipped. */
  xTicks?: { x: number; label: string }[];
  /** Smallest y range shown, so small differences don't look like cliffs. */
  minYSpan?: number;
}) {
  const [ref, w, mh] = useSize<HTMLDivElement>();
  const height = fixedH ?? Math.max(160, mh);
  const [hx, setHx] = useState<number | null>(null);
  const gid = useId().replace(/:/g, "");
  const all = series.flatMap((s) => s.pts);
  if (all.length < 2) return <div className={cn("flex items-center justify-center text-[13px] text-txt-secondary", className)} style={{ height }}>Not enough data.</div>;

  const L = 8, R = 52, T = 10, B = 22;
  const f = (v: number) => (xScale === "sqrt" ? Math.sqrt(Math.max(0, v)) : v);
  const finv = (u: number) => (xScale === "sqrt" ? u * u : u);
  const x0 = Math.min(...all.map((p) => p.x));
  let x1 = Math.max(...all.map((p) => p.x));
  if (x1 === x0) x1 += 1;
  let dlo = Math.min(...all.map((p) => p.y), ...hlines.map((l) => l.y)), dhi = Math.max(...all.map((p) => p.y), ...hlines.map((l) => l.y));
  if (dhi - dlo < minYSpan) { const m = (dlo + dhi) / 2; dlo = m - minYSpan / 2; dhi = m + minYSpan / 2; }
  const ys = niceScale(dlo, dhi);
  const y0 = ys.lo, y1 = ys.hi;
  const pw = Math.max(1, w - L - R), ph = height - T - B;
  const X = (v: number) => L + ((f(v) - f(x0)) / (f(x1) - f(x0))) * pw;
  const Y = (v: number) => T + ph - ((v - y0) / (y1 - y0)) * ph;
  const yTicks = ys.ticks;
  // x labels: custom (skip overlaps, ~48px apart) or 5 evenly spaced on the drawn scale.
  const xLabels: { x: number; label: string }[] = [];
  const cand = xTickSpec ?? (xScale === "linear"
    ? niceScale(x0, x1, 5).ticks.filter((x) => x >= x0 && x <= x1).map((x) => ({ x, label: xFormat(x) })) // round values (1,200 / 1,400)
    : [0, 0.25, 0.5, 0.75, 1].map((t) => { const x = finv(f(x0) + (f(x1) - f(x0)) * t); return { x, label: xFormat(x) }; }));
  for (const t of cand) {
    if (t.x < x0 - 1e-9 || t.x > x1 + 1e-9) continue;
    if (xLabels.some((q) => Math.abs(X(q.x) - X(t.x)) < 48)) continue;
    xLabels.push(t);
  }
  const nearest = (s: XYSeries, xv: number) => s.pts.reduce((b, p) => (Math.abs(f(p.x) - f(xv)) < Math.abs(f(b.x) - f(xv)) ? p : b), s.pts[0]);

  return (
    <div className={cn("relative", fixedH == null && "h-full", className)}>
      <div
        ref={ref}
        style={fixedH != null ? { height: fixedH } : { position: "absolute", inset: 0 }}
        onMouseMove={(e) => {
          if (!w) return;
          const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
          const u = f(x0) + ((e.clientX - r.left - L) / pw) * (f(x1) - f(x0));
          flushSync(() => setHx(Math.max(x0, Math.min(x1, finv(u)))));
        }}
        onMouseLeave={() => setHx(null)}
      >
        {w > 0 && (
          <svg width={w} height={height} className="block">
            {yTicks.map((v) => (
              <g key={v}>
                <line x1={L} x2={L + pw} y1={Y(v)} y2={Y(v)} stroke="rgba(255,255,255,0.05)" />
                <text x={L + pw + 6} y={Y(v) + 4} className="fill-[#8A8A91]" fontSize={11} fontFamily="var(--font-mono, ui-monospace)">{yFormat(v)}</text>
              </g>
            ))}
            {xLabels.map((t, i) => {
              const xx = X(t.x);
              const anchor = xx - L < 20 ? "start" : L + pw - xx < 20 ? "end" : "middle";
              return <text key={i} x={xx} y={height - 6} textAnchor={anchor} className="fill-[#8A8A91]" fontSize={11} fontFamily="var(--font-mono, ui-monospace)">{t.label}</text>;
            })}
            {hlines.map((l) => (
              <g key={`h${l.y}`}>
                <line x1={L} x2={L + pw} y1={Y(l.y)} y2={Y(l.y)} stroke="rgba(255,255,255,0.3)" strokeDasharray="3 3" />
                {l.label && <text x={L + 4} y={Y(l.y) - 5} className="fill-[#A1A1AA]" fontSize={11}>{l.label}</text>}
              </g>
            ))}
            {vlines.filter((v) => v.x >= x0 && v.x <= x1).map((v) => (
              <g key={v.label}>
                <line x1={X(v.x)} x2={X(v.x)} y1={T} y2={T + ph} stroke="rgba(255,255,255,0.35)" strokeDasharray="3 3" />
                <text x={X(v.x) + 4} y={T + 10} className="fill-[#D4D4D8]" fontSize={11}>{v.label}</text>
              </g>
            ))}
            <defs>
              {series.map((s, i) => (
                <linearGradient key={i} id={`${gid}-a${i}`} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={s.color} stopOpacity={0.26} />
                  <stop offset="100%" stopColor={s.color} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            {series.map((s, i) => {
              const line = s.pts.map((p, j) => `${j ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join("");
              const base = T + ph;
              return (
                <g key={s.label} className="mako-reveal">
                  {s.area && s.pts.length > 1 && (
                    <path d={`${line}L${X(s.pts[s.pts.length - 1].x).toFixed(1)},${base}L${X(s.pts[0].x).toFixed(1)},${base}Z`} fill={`url(#${gid}-a${i})`} />
                  )}
                  <path d={line} fill="none" stroke={s.color} strokeWidth={1.9} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dashed ? "4 3" : undefined} />
                  {s.pts.length <= 24 && s.pts.map((p) => <circle key={p.x} cx={X(p.x)} cy={Y(p.y)} r={2.6} fill={s.color} />)}
                </g>
              );
            })}
            {hx != null && (
              <>
                <line x1={X(hx)} x2={X(hx)} y1={T} y2={T + ph} stroke="rgba(255,255,255,0.2)" />
                {series.map((s) => { const p = nearest(s, hx); return (
                  <g key={s.label}>
                    <circle cx={X(p.x)} cy={Y(p.y)} r={9} fill={s.color} opacity={0.18} />
                    <circle cx={X(p.x)} cy={Y(p.y)} r={4} fill={s.color} stroke="#0B0B0E" strokeWidth={2} />
                  </g>
                ); })}
              </>
            )}
          </svg>
        )}
        <ChartCursor />
      </div>
      {hx != null && (
        <div className="pointer-events-none absolute top-1 left-3 ds-num text-[12px] bg-elevated-2 rounded px-2 py-1 leading-[1.5]">
          <div className="text-txt-secondary">{xLabel ? `${xLabel} ` : ""}{xFormat(nearest(series[0], hx).x)}</div>
          {series.map((s) => { const p = nearest(s, hx); return <div key={s.label} style={{ color: s.color }}>{s.label} {yFormat(p.y)}</div>; })}
        </div>
      )}
    </div>
  );
}

// ─── Entry map (trader cost basis) ──────────────────────────────

/**
 * Mirror histogram on a price axis: tracked longs' entries above the axis,
 * shorts' below, current price and each side's break-even marked.
 */
export function EntryMap({
  bins, px, longAvg, shortAvg, fmt, height: fixedH,
}: {
  bins: { lo: number; hi: number; long: number; short: number }[]; // ascending by price
  px: number;
  longAvg: number | null;
  shortAvg: number | null;
  fmt: (v: number) => string;
  /** Fixed height; omit to fill the parent (which needs a definite height). */
  height?: number;
}) {
  const [ref, w, mh] = useSize<HTMLDivElement>();
  const height = fixedH ?? Math.max(200, mh);
  const [hi, setHi] = useState<number | null>(null);
  if (!bins.length) return null;
  const L = 8, R = 8, T = 16, B = 24;
  const lo = bins[0].lo, top = bins[bins.length - 1].hi;
  const pw = Math.max(1, w - L - R), ph = height - T - B, mid = T + ph / 2;
  const X = (v: number) => L + ((v - lo) / (top - lo)) * pw;
  const max = Math.max(...bins.map((b) => Math.max(b.long, b.short)), 1);
  const bw = pw / bins.length;
  const hb = hi != null ? bins[hi] : null;
  const usd = (v: number) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${(v / 1e3).toFixed(0)}K`);
  const marks = [
    { v: px, label: "price", col: "#FFFFFF", dash: undefined as string | undefined },
    ...(longAvg ? [{ v: longAvg, label: "long b/e", col: "#1FB880", dash: "4 3" }] : []),
    ...(shortAvg ? [{ v: shortAvg, label: "short b/e", col: "#EF4444", dash: "4 3" }] : []),
  ].filter((m) => m.v >= lo && m.v <= top);

  return (
    <div className={cn("relative", fixedH == null && "h-full")}>
      <div
        ref={ref}
        style={fixedH != null ? { height: fixedH } : { position: "absolute", inset: 0 }}
        onMouseMove={(e) => {
          if (!w) return;
          const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
          const i = Math.floor((e.clientX - r.left - L) / bw);
          setHi(i >= 0 && i < bins.length ? i : null);
        }}
        onMouseLeave={() => setHi(null)}
      >
        {w > 0 && (
          <svg width={w} height={height} className="block">
            <line x1={L} x2={L + pw} y1={mid} y2={mid} stroke="rgba(255,255,255,0.12)" />
            {bins.map((b, i) => {
              const hl = (b.long / max) * (ph / 2 - 4), hs = (b.short / max) * (ph / 2 - 4);
              return (
                <g key={i} opacity={hi == null || hi === i ? 1 : 0.55}>
                  {b.long > 0 && <rect x={L + i * bw + 0.5} width={Math.max(1, bw - 1)} y={mid - hl} height={hl} rx={1} fill="rgba(31,184,128,0.75)" />}
                  {b.short > 0 && <rect x={L + i * bw + 0.5} width={Math.max(1, bw - 1)} y={mid} height={hs} rx={1} fill="rgba(239,68,68,0.7)" />}
                </g>
              );
            })}
            {marks.map((m, i) => (
              <g key={m.label}>
                <line x1={X(m.v)} x2={X(m.v)} y1={T - 4} y2={T + ph} stroke={m.col} strokeOpacity={0.8} strokeDasharray={m.dash} />
                <text x={X(m.v) + 4} y={T + 6 + i * 13} fill={m.col} fontSize={11}>{m.label} {fmt(m.v)}</text>
              </g>
            ))}
            <text x={L} y={T + 6} fill="#8A8A91" fontSize={11} textAnchor="start" dx={pw - 4} style={{ textAnchor: "end" }}>longs ↑</text>
            <text x={L + pw - 4} y={T + ph - 2} fill="#8A8A91" fontSize={11} textAnchor="end">shorts ↓</text>
            {[0, 0.25, 0.5, 0.75, 1].map((f, i) => (
              <text key={f} x={L + pw * f} y={height - 6} fill="#8A8A91" fontSize={11} fontFamily="var(--font-mono, ui-monospace)" textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}>{fmt(lo + (top - lo) * f)}</text>
            ))}
          </svg>
        )}
      </div>
      {hb && (
        <div className="pointer-events-none absolute top-1 left-3 ds-num text-[12px] bg-elevated-2 rounded px-2 py-1 leading-[1.5]">
          <div className="text-txt-secondary">{fmt(hb.lo)} – {fmt(hb.hi)}</div>
          <div className="text-positive">Longs {usd(hb.long)}</div>
          <div className="text-negative">Shorts {usd(hb.short)}</div>
        </div>
      )}
    </div>
  );
}

// ─── Gauge (metrics without history) ────────────────────────────

/** Horizontal scale with a marker; `zones` shade the ends. For live-only readings. */
export function Gauge({ value, min, max, center, leftLabel, rightLabel, format, color = "#EDEDEF" }: {
  value: number; min: number; max: number; center?: number; leftLabel: string; rightLabel: string; format: (v: number) => string; color?: string;
}) {
  const pos = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const c = center != null ? (center - min) / (max - min) : null;
  return (
    <div className="mt-3 flex-1 flex flex-col justify-center">
      <div className="relative h-2 rounded-full bg-elevated">
        <div className="absolute inset-y-0 left-0 w-[20%] rounded-l-full bg-white/[0.06]" />
        <div className="absolute inset-y-0 right-0 w-[20%] rounded-r-full bg-white/[0.06]" />
        {c != null && <div className="absolute -inset-y-1 w-px bg-border-strong" style={{ left: `${c * 100}%` }} />}
        <div className="absolute -top-[4px] w-[3px] h-4 rounded-full" style={{ left: `calc(${pos * 100}% - 1.5px)`, background: color }} />
      </div>
      <div className="flex justify-between mt-1.5 text-[12px] text-txt-muted">
        <span>{leftLabel} · {format(min)}</span>
        <span>{format(max)} · {rightLabel}</span>
      </div>
    </div>
  );
}
