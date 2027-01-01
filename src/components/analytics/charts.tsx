"use client";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ChartCursor } from "@/components/ui/chart-cursor";
import { niceScale, useSize } from "./mini-chart";
import {
  AreaSeries,
  BaselineSeries,
  createChart,
  ColorType,
  HistogramSeries,
  LineSeries,
  LineStyle,
  TickMarkType,
  type IChartApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { cn } from "@/lib/utils";
import { Roll } from "@/components/ui/roll";

// Shared Velo-style chart pieces: a panel shell, a time-series chart and a
// bar chart. One idea per panel, axis on the right, legend underneath.

const FONT = "Inter, -apple-system, BlinkMacSystemFont, sans-serif";

// ─── Card anatomy, the same on every Analytics tab ──────────────
// Title, then what it says right now, then the chart, then the legend. All left-aligned.
//   CARD_TITLE  the card's name, whatever the card holds
//   CARD_HEAD   the one-line answer on a tab's main card
//   CARD_VALUE  the number on a stat tile or reading
//   CARD_READ   the plain-English line under any of them
// Weights step 500 / 600 / 400 (700 was too heavy), so the title never competes with the answer under it.
export const CARD_TITLE = "text-[15px] leading-5 font-medium tracking-[-0.01em] text-txt-primary";
export const CARD_HEAD = "mt-1 ds-num text-[24px] leading-[1.1] font-semibold tracking-[-0.02em] text-txt-primary";
export const CARD_VALUE = "ds-num text-[20px] leading-7 font-semibold tracking-[-0.01em] whitespace-nowrap";
export const CARD_READ = "text-[13px] leading-[1.45] text-txt-secondary";

export function Panel({ title, note, legend, children, height = 230, action, className, read, rise, flat }: {
  title: string; note?: string; legend?: { label: string; color: string }[]; children: React.ReactNode;
  /** One plain-English line on what the chart says right now. */
  read?: string | null;
  /** Stagger index: the card rises in, delayed by this × 60ms. */
  rise?: number;
  /** Chart body height in px (default 230). */
  height?: number;
  /** Small control pinned top-right (e.g. a view toggle). */
  action?: React.ReactNode;
  className?: string;
  /** Doesn't pop up on hover, for charts you drag. */
  flat?: boolean;
}) {
  return (
    <section {...(flat ? { "data-pop-rest": "" } : { "data-pop": "" })} className={`relative rounded-lg border border-border bg-tile flex flex-col min-w-0 ${rise != null ? "mako-rise" : ""} ${className ?? ""}`}
      style={rise != null ? { animationDelay: `${rise * 60}ms` } : undefined}>
      {/* Takes the slack, so charts in a row line up when their reads wrap differently. */}
      <div className="px-4 pt-4 flex-1">
        <h3 className={CARD_TITLE}>{title}</h3>
        {read && <p className={`mt-1 ${CARD_READ}`}>{read}</p>}
      </div>
      {action && <div className="absolute right-4 top-3.5">{action}</div>}
      <div className="px-2 pt-2" style={{ height }}>{children}</div>
      <div className="min-h-[34px] px-4 pb-2.5 pt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
        {legend?.map((l) => (
          <span key={l.label} className="flex items-center gap-1.5 text-[12px] text-txt-secondary">
            <span className="w-3 h-[2px] rounded" style={{ background: l.color }} />
            {l.label}
          </span>
        ))}
        {note && <span className="text-[11px] text-txt-muted">{note}</span>}
      </div>
    </section>
  );
}

export interface SeriesSpec {
  /** baseline = line + fill split at 0: `color` above, `negColor` below (funding, divergence). */
  kind: "area" | "line" | "histogram" | "baseline";
  negColor?: string;
  data: { t: number; v: number; color?: string }[];
  color: string;
  scaleId?: string;
  /** Horizontal lines with a price tag on the axis (e.g. key levels). Included in auto-scaling. */
  priceLines?: { price: number; color: string; width?: 1 | 2 | 3; dashed?: boolean; title?: string; labelBg?: string; labelText?: string; axisLabel?: boolean }[];
  /** Area only: line width and fill alphas (hex, appended to color). Defaults 2 / "55" / "05". */
  lineWidth?: 1 | 2;
  fill?: [string, string];
  /** Value tag on the price axis (default true). Off when the legend carries the value. */
  lastValue?: boolean;
}

/** The plot itself, without the price and date axes: where the cursor line belongs. */
export const plotOf = (c: IChartApi | null) => (c ? { w: c.timeScale().width(), h: c.paneSize().height } : null);

export function TimeChart({ series, format, zeroLine, empty }: { series: SeriesSpec[]; format: (v: number) => string; zeroLine?: boolean; empty?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const hasData = series.some((s) => s.data.length > 1);

  useEffect(() => {
    if (!el.current || !hasData) return;
    const c = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#8E8E96", fontFamily: FONT, fontSize: 11, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      rightPriceScale: { borderVisible: false },
      timeScale: {
        borderVisible: false, timeVisible: true, // needed for hour ticks; dates still on day ticks
        // Dates on day ticks only; intraday ticks blank (avoids "Nov 23 · Nov 23").
        tickMarkFormatter: (t: number, type: TickMarkType) => type <= TickMarkType.DayOfMonth
          ? new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" })
          : "",
      },
      localization: {
        priceFormatter: format,
        timeFormatter: (t: number) => new Date(t * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }),
      },
      crosshair: {
        // Same cursor as Expected Range: a solid line with the date, a faint one out to the value.
        // The line is ChartCursor's: the library's own snaps to the nearest bar, so it lags and jumps.
        vertLine: { visible: false, labelBackgroundColor: "#2A2A30" },
        horzLine: { color: "rgba(255,255,255,0.16)", style: LineStyle.Dotted, labelBackgroundColor: "#2A2A30" },
      },
      handleScroll: false,
      handleScale: false,
    });
    for (const s of series) {
      const data = s.data.map((d) => ({ time: Math.floor(d.t / 1000) as UTCTimestamp, value: d.v, ...(d.color ? { color: d.color } : {}) }));
      const common = { priceLineVisible: false, lastValueVisible: s.lastValue ?? true, priceScaleId: s.scaleId ?? "right" };
      const lines = s.priceLines ?? [];
      // Keep every level line in view, not just the data range.
      const keepLines = lines.length ? {
        autoscaleInfoProvider: (orig: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
          const r = orig();
          if (!r) return r;
          const ps = lines.map((l) => l.price);
          return { ...r, priceRange: { minValue: Math.min(r.priceRange.minValue, ...ps), maxValue: Math.max(r.priceRange.maxValue, ...ps) } };
        },
      } : {};
      let ser;
      if (s.kind === "area") {
        ser = c.addSeries(AreaSeries, {
          ...common, ...keepLines, lineColor: s.color, lineWidth: s.lineWidth ?? 2, topColor: s.color + (s.fill?.[0] ?? "55"), bottomColor: s.color + (s.fill?.[1] ?? "05"),
        });
      } else if (s.kind === "baseline") {
        const neg = s.negColor ?? "#EF4444";
        ser = c.addSeries(BaselineSeries, {
          ...common, ...keepLines, baseValue: { type: "price", price: 0 }, lineWidth: 2,
          topLineColor: s.color, topFillColor1: s.color + "55", topFillColor2: s.color + "08",
          bottomLineColor: neg, bottomFillColor1: neg + "08", bottomFillColor2: neg + "55",
        });
      } else if (s.kind === "line") {
        ser = c.addSeries(LineSeries, { ...common, ...keepLines, color: s.color, lineWidth: 2, crosshairMarkerRadius: 3 });
        if (zeroLine) ser.createPriceLine({ price: 0, color: "rgba(237,237,239,0.18)", lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: false, title: "" });
      } else {
        ser = c.addSeries(HistogramSeries, { ...common, ...keepLines, color: s.color });
      }
      ser.setData(data);
      for (const l of lines) {
        ser.createPriceLine({ price: l.price, color: l.color, lineWidth: l.width ?? 1, lineStyle: l.dashed ? LineStyle.Dashed : LineStyle.Solid, axisLabelVisible: l.axisLabel ?? true, title: l.title ?? "", ...(l.labelBg ? { axisLabelColor: l.labelBg } : {}), ...(l.labelText ? { axisLabelTextColor: l.labelText } : {}) });
      }
    }
    c.timeScale().fitContent();
    chartRef.current = c;
    return () => { c.remove(); chartRef.current = null; };
  }, [series, format, zeroLine, hasData]);

  if (!hasData) return <div className="h-full flex items-center justify-center text-[12px] text-txt-muted text-center px-6">{empty ?? "No data yet"}</div>;
  // Draw-in once per mount (paused while the loading screen is up; see globals.css).
  return (
    <div className="relative w-full h-full">
      <div ref={el} className="w-full h-full mako-reveal" />
      <ChartCursor plot={() => plotOf(chartRef.current)} />
    </div>
  );
}

/**
 * Signed bar chart in real pixels (the old viewBox + preserveAspectRatio="none" stretched the text):
 * green above zero, red below, round axis numbers, rounded bar ends, bars grow from zero once
 * on mount, hover readout.
 */
export function BarChart({ data, format, highlight, xEvery = 1 }: { data: { label: string; value: number }[]; format: (v: number) => string; highlight?: number; xEvery?: number }) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const [hi, setHi] = useState<number | null>(null);
  const L = 6, R = 56, T = 10, B = 22;
  const pw = Math.max(1, w - L - R), ph = Math.max(1, h - T - B);
  const m = Math.max(...data.map((d) => Math.abs(d.value)), 1e-9);
  const ns = niceScale(-m, m, 4);
  const top = Math.max(Math.abs(ns.lo), Math.abs(ns.hi));
  const Y = (v: number) => T + ph / 2 - (v / top) * (ph / 2);
  const ticks = ns.ticks.filter((v) => Math.abs(v) <= top + 1e-12);
  const band = pw / data.length, bw = Math.max(2, Math.min(band * 0.62, 46));
  const zeroY = Y(0);
  const hov = hi != null ? data[hi] : null;
  return (
    <div ref={ref} className="relative h-full" onMouseLeave={() => setHi(null)}
      onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const i = Math.floor((e.clientX - r.left - L) / band); flushSync(() => setHi(i >= 0 && i < data.length ? i : null)); }}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} className="block absolute inset-0">
          {ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={L + pw} y1={Y(v)} y2={Y(v)} stroke={v === 0 ? "rgba(237,237,239,0.2)" : "rgba(255,255,255,0.05)"} />
              <text x={L + pw + 6} y={Y(v) + 4} fontSize={11} fill="#8A8A91" fontFamily="var(--font-mono, ui-monospace)">{format(v)}</text>
            </g>
          ))}
          {highlight != null && highlight >= 0 && highlight < data.length && (
            <rect x={L + highlight * band + 1} y={T} width={band - 2} height={ph} rx={4} fill="rgba(255,255,255,0.045)" />
          )}
          {data.map((d, i) => {
            const x = L + i * band + (band - bw) / 2;
            const y1 = Y(d.value), hgt = Math.max(1.5, Math.abs(y1 - zeroY));
            const pos = d.value >= 0;
            const r = Math.min(4, bw / 2, hgt);
            // rounded at the bar's far end only
            const path = pos
              ? `M${x},${zeroY}V${zeroY - hgt + r}Q${x},${zeroY - hgt} ${x + r},${zeroY - hgt}H${x + bw - r}Q${x + bw},${zeroY - hgt} ${x + bw},${zeroY - hgt + r}V${zeroY}Z`
              : `M${x},${zeroY}V${zeroY + hgt - r}Q${x},${zeroY + hgt} ${x + r},${zeroY + hgt}H${x + bw - r}Q${x + bw},${zeroY + hgt} ${x + bw},${zeroY + hgt - r}V${zeroY}Z`;
            return (
              <g key={d.label} className="mako-grow" style={{ transformOrigin: `0 ${zeroY}px`, transformBox: "view-box", animationDelay: `${i * 18}ms` }}>
                <path d={path} fill={pos ? "#1FB880" : "#EF4444"} opacity={hi == null || hi === i ? 0.92 : 0.5} />
              </g>
            );
          })}
          {data.map((d, i) => i % xEvery === 0 && (
            <text key={`l${i}`} x={L + i * band + band / 2} y={h - 6} textAnchor="middle" fontSize={11} fill={i === highlight ? "#D4D4D8" : "#8A8A91"} fontFamily="var(--font-mono, ui-monospace)">{d.label}</text>
          ))}
        </svg>
      )}
      {hov && (
        <div className="pointer-events-none absolute top-1 ds-num text-[12px] bg-elevated-2 rounded px-2 py-1 leading-[1.5] shadow-lg whitespace-nowrap"
          style={{ left: Math.max(4, Math.min(L + (hi! + 1) * band + 6, w - 120)) }}>
          <div className="text-txt-secondary">{hov.label}</div>
          <div style={{ color: hov.value >= 0 ? "#1FB880" : "#EF4444" }}>{format(hov.value)}</div>
        </div>
      )}
    </div>
  );
}

export const Stat = ({ label, value, tone, id }: { label: string; value: string; tone?: "pos" | "neg"; id?: string }) => (
  <div className="flex flex-col items-center">
    <span className="text-[11px] uppercase tracking-[0.05em] text-txt-muted">{label}</span>
    <span className={cn("ds-num text-[15px] font-semibold", tone === "pos" ? "text-positive" : tone === "neg" ? "text-negative" : "text-txt-primary")}><Roll text={value} id={id} /></span>
  </div>
);
