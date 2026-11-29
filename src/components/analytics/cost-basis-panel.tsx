"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { AreaSeries, ColorType, createChart, LineStyle, TickMarkType, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import type { CohortsResponse } from "@/lib/hooks/use-orderflow";
import { fmtPrice } from "@/components/bias/bias-module";
import { usdShort } from "@/lib/pulse/pulse";
import { use1hCandles } from "./key-levels-panel";
import { cn } from "@/lib/utils";

// Trader cost basis — where tracked Hyperliquid wallets entered, shown as an entry
// profile on the price axis next to the last 7 days of price, so you can see
// whether price is sitting on, above or below the crowded zones. Leads with
// clusters (where entries actually pile up), not a notional-weighted average,
// because scattered entries make the average land in empty space.

const CARD = "rounded-lg border border-border bg-[#0C0C0F]";
const PRICE_C = "#7C9CD6";
const LONG_C = "#1FB880";
const SHORT_C = "#EF4444";
const FONT = "Inter, -apple-system, BlinkMacSystemFont, sans-serif";
const ROWS = 40;

/** 3 significant figures (68,205.3 → 68,200). */
const round3 = (x: number) => { const m = 10 ** (Math.floor(Math.log10(Math.abs(x))) - 2); return Math.round(x / m) * m; };
const rng = (lo: number, hi: number) => `${fmtPrice(round3(lo))}–${fmtPrice(round3(hi))}`;

type Bin = { lo: number; hi: number; long: number; short: number; nLong: number; nShort: number; sharpLong: number; sharpShort: number };
type Side = {
  n: number; usd: number; underShare: number | null; topShare: number | null;
  cluster: { lo: number; hi: number; usd: number; n: number; share: number; sharpShare: number } | null;
};

function build(entries: [number, number, number][], px: number) {
  // Fit the profile to where the middle 90% of notional was entered, keeping price inside.
  const byPx = entries.map(([e, u]) => ({ e, u: Math.abs(u) })).sort((a, b) => a.e - b.e);
  const total = byPx.reduce((s, x) => s + x.u, 0);
  let acc = 0, qLo = byPx[0].e, qHi = byPx[byPx.length - 1].e, gotLo = false;
  for (const x of byPx) {
    acc += x.u;
    if (!gotLo && acc >= total * 0.05) { qLo = x.e; gotLo = true; }
    if (acc >= total * 0.95) { qHi = x.e; break; }
  }
  // Capped at ±15% of price (same window as Key levels) so the 7d price isn't squashed;
  // what was entered beyond is summarised at the profile's edges instead.
  let lo = Math.min(qLo, px * 0.97), hi = Math.max(qHi, px * 1.03);
  const pad = (hi - lo) * 0.03; lo = Math.max(lo - pad, px * 0.85); hi = Math.min(hi + pad, px * 1.15);
  const step = (hi - lo) / ROWS;
  const bins: Bin[] = Array.from({ length: ROWS }, (_, i) => ({ lo: lo + i * step, hi: lo + (i + 1) * step, long: 0, short: 0, nLong: 0, nShort: 0, sharpLong: 0, sharpShort: 0 }));
  let outside = 0;
  const beyond = { above: { long: 0, short: 0 }, below: { long: 0, short: 0 } };
  for (const [e, u, cohort] of entries) {
    const i = Math.floor((e - lo) / step);
    if (i < 0 || i >= ROWS) {
      outside += Math.abs(u);
      const b = i < 0 ? beyond.below : beyond.above;
      if (u > 0) b.long += u; else b.short += -u;
      continue;
    }
    const b = bins[i];
    if (u > 0) { b.long += u; b.nLong++; if (cohort === 0) b.sharpLong += u; }
    else { b.short += -u; b.nShort++; if (cohort === 0) b.sharpShort += -u; }
  }
  const side = (long: boolean): Side => {
    const es = entries.filter(([, u]) => (long ? u > 0 : u < 0));
    const usd = es.reduce((s, [, u]) => s + Math.abs(u), 0);
    const under = es.filter(([e]) => (long ? e > px : e < px)).reduce((s, [, u]) => s + Math.abs(u), 0);
    const top = es.reduce((m, [, u]) => Math.max(m, Math.abs(u)), 0);
    const best = bins.reduce<Bin | null>((m, b) => ((long ? b.long : b.short) > (m ? (long ? m.long : m.short) : 0) ? b : m), null);
    const bUsd = best ? (long ? best.long : best.short) : 0;
    return {
      n: es.length, usd,
      underShare: usd > 0 ? under / usd : null,
      topShare: usd > 0 ? top / usd : null,
      cluster: best && bUsd > 0 ? {
        lo: best.lo, hi: best.hi, usd: bUsd, n: long ? best.nLong : best.nShort, share: bUsd / usd,
        sharpShare: (long ? best.sharpLong : best.sharpShort) / bUsd,
      } : null,
    };
  };
  return { bins, lo, hi, outside, beyond, longs: side(true), shorts: side(false) };
}

function readFor(s: Side, long: boolean, px: number): string {
  const c = s.cluster;
  if (!c) return "";
  const mid = (c.lo + c.hi) / 2;
  const d = (mid / px - 1) * 100;
  const who = long ? "longs" : "shorts";
  let t: string;
  if (Math.abs(d) < 1 || (px >= c.lo && px <= c.hi)) {
    t = long
      ? `Price is sitting on the biggest long entry zone. A break lower puts ${usdShort(c.usd)} of longs underwater fast.`
      : `Price is sitting on the biggest short entry zone. A push higher puts ${usdShort(c.usd)} of shorts underwater — squeeze fuel.`;
  } else if (long) {
    t = d > 0
      ? `Biggest long zone is ${d.toFixed(1)}% above price — those longs are underwater; a rally there meets break-even selling.`
      : `Biggest long zone is ${Math.abs(d).toFixed(1)}% below price and in profit — a drop there tests whether they defend it.`;
  } else {
    t = d < 0
      ? `Biggest short zone is ${Math.abs(d).toFixed(1)}% below price — those shorts are underwater; more upside forces covering.`
      : `Biggest short zone is ${d.toFixed(1)}% above price and in profit — a rally into it is where they'd defend or add.`;
  }
  if (s.topShare != null && s.topShare >= 0.35) t += ` One wallet is ${Math.round(s.topShare * 100)}% of tracked ${who} — read with care.`;
  return t;
}

export function CostBasisPanel({ coin, px, cohorts }: { coin: string; px: number | null; cohorts: CohortsResponse | null | undefined }) {
  const entries = cohorts?.data?.entries ?? null;
  const tracked = cohorts ? cohorts.tracked.sharps + cohorts.tracked.donors : 0;
  const { data: candles } = use1hCandles(coin);
  const view = useMemo(() => (entries?.length && px ? build(entries, px) : null), [entries, px]);

  if (!cohorts) return <div className="m-3 h-[120px] skeleton rounded-lg" />;
  if (!view || !px) return <div className="px-4 py-3 text-[13px] text-txt-secondary">No tracked wallets hold this coin right now.</div>;

  return (
    <div className="p-3 flex flex-col gap-3 h-full">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 shrink-0">
        <SideCard label="Tracked longs" s={view.longs} long px={px} />
        <SideCard label="Tracked shorts" s={view.shorts} long={false} px={px} />
      </div>
      <section className={cn(CARD, "flex-1 min-h-[360px] flex flex-col min-w-0")}>
        <h3 className="pt-3.5 text-center text-[13.5px] font-semibold text-txt-primary tracking-[-0.01em]">{coin} Price &amp; Entry Profile</h3>
        <div className="flex-1 min-h-0 px-2 pt-2">
          {candles?.length ? <ProfileChart candles={candles} view={view} /> : <div className="h-full skeleton rounded-lg" />}
        </div>
        <div className="min-h-[34px] px-3 pb-2.5 pt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          <span className="flex items-center gap-1.5 text-[11.5px] text-txt-secondary"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: LONG_C }} />Long entries</span>
          <span className="flex items-center gap-1.5 text-[11.5px] text-txt-secondary"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: SHORT_C }} />Short entries</span>
          <span className="text-[11px] text-txt-muted">
            Last 7 days, 1h · {tracked} tracked wallets, entries within ±15% of price · hover a bar for wallets
          </span>
        </div>
      </section>
    </div>
  );
}

function SideCard({ label, s, long, px }: { label: string; s: Side; long: boolean; px: number }) {
  const c = s.cluster;
  const d = c ? (((c.lo + c.hi) / 2) / px - 1) * 100 : 0;
  return (
    <div className={cn(CARD, "px-4 py-3")}>
      <div className="flex items-baseline justify-between">
        <span className={cn("text-[13px] font-medium", long ? "text-positive" : "text-negative")}>{label}</span>
        <span className="ds-num text-[12px] text-txt-secondary">{s.n} wallets · {usdShort(s.usd)}</span>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-3">
        <Stat label="Biggest cluster" value={c ? rng(c.lo, c.hi) : "—"}
          sub={c ? `${usdShort(c.usd)} · ${c.n} wallet${c.n === 1 ? "" : "s"} · ${Math.abs(d) < 1 ? "at price" : `${d > 0 ? "+" : ""}${d.toFixed(1)}%`}` : ""} />
        <Stat label="Underwater" value={s.underShare != null ? `${Math.round(s.underShare * 100)}%` : "—"} sub={`of ${long ? "long" : "short"} notional`} />
        <Stat label="Largest wallet" value={s.topShare != null ? `${Math.round(s.topShare * 100)}%` : "—"} sub={`of ${long ? "long" : "short"} notional`} />
      </div>
      <p className="text-[13px] text-[#C2C2C8] leading-[1.45] mt-2">{readFor(s, long, px)}</p>
    </div>
  );
}

const Stat = ({ label, value, sub }: { label: string; value: string; sub: string }) => (
  <div className="min-w-0">
    <div className="text-[12px] text-txt-muted">{label}</div>
    <div className="ds-num text-[16px] font-semibold text-txt-primary mt-0.5 truncate">{value}</div>
    <div className="ds-num text-[12px] text-txt-muted truncate">{sub}</div>
  </div>
);

type Candle = { t: number; c: number };

/** Dates on day ticks, hours in between — avoids "Nov 23 · Nov 23". */
const tickFmt = (t: number, type: TickMarkType) => {
  const d = new Date(t * 1000);
  return type <= TickMarkType.DayOfMonth
    ? d.toLocaleDateString([], { day: "numeric", month: "short" })
    : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
};

const edgeText = (b: { long: number; short: number }) =>
  [b.long > 0 && `${usdShort(b.long)} longs`, b.short > 0 && `${usdShort(b.short)} shorts`].filter(Boolean).join(" · ");
type BarBox = { y: number; h: number; w: number; long: boolean; tip: string };

/** 7d price with the entry profile drawn on the right, sharing the price axis. */
function ProfileChart({ candles, view }: { candles: Candle[]; view: ReturnType<typeof build> }) {
  const el = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<{ bars: BarBox[]; x0: number; half: number } | null>(null);

  useEffect(() => {
    if (!el.current) return;
    const data = candles.slice(-24 * 7).map((k) => ({ time: Math.floor(k.t / 1000) as UTCTimestamp, value: k.c }));
    if (data.length < 2) return;
    const chart: IChartApi = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#8A8A91", fontFamily: FONT, fontSize: 10.5, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.04, bottom: 0.04 } },
      timeScale: { borderVisible: false, timeVisible: false, tickMarkFormatter: tickFmt },
      localization: {
        priceFormatter: (v: number) => fmtPrice(v),
        timeFormatter: (t: number) => new Date(t * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }),
      },
      crosshair: {
        vertLine: { color: "rgba(237,237,239,0.3)", style: LineStyle.Dashed, labelBackgroundColor: "#26262B" },
        horzLine: { color: "rgba(237,237,239,0.3)", style: LineStyle.Dashed, labelBackgroundColor: "#26262B" },
      },
      handleScroll: false,
      handleScale: false,
    });
    const series: ISeriesApi<"Area"> = chart.addSeries(AreaSeries, {
      lineColor: PRICE_C, lineWidth: 2, topColor: PRICE_C + "33", bottomColor: PRICE_C + "00",
      priceLineVisible: false, lastValueVisible: true,
      // Keep the whole profile on the axis, not just the 7d price range.
      autoscaleInfoProvider: (orig: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
        const r = orig();
        if (!r) return r;
        return { ...r, priceRange: { minValue: Math.min(r.priceRange.minValue, view.lo), maxValue: Math.max(r.priceRange.maxValue, view.hi) } };
      },
    });
    series.setData(data);
    // Leave the right ~35% of the plot for the profile.
    const offset = Math.round(data.length * 0.55);
    chart.timeScale().setVisibleLogicalRange({ from: 0, to: data.length - 1 + offset });

    const maxUsd = Math.max(1, ...view.bins.map((b) => Math.max(b.long, b.short)));
    const layout = () => {
      const plotW = chart.timeScale().width();
      if (!plotW) return;
      const region = plotW * 0.34, x0 = plotW - region / 2 - 6, half = region / 2 - 6;
      const bars: BarBox[] = [];
      for (const b of view.bins) {
        const yTop = series.priceToCoordinate(b.hi), yBot = series.priceToCoordinate(b.lo);
        if (yTop == null || yBot == null) continue;
        const y = Math.min(yTop, yBot) + 0.5, h = Math.max(1, Math.abs(yBot - yTop) - 1);
        const r = rng(b.lo, b.hi);
        if (b.long > 0) bars.push({ y, h, w: Math.max(2, (b.long / maxUsd) * half), long: true, tip: `${r} · longs ${usdShort(b.long)} · ${b.nLong} wallet${b.nLong === 1 ? "" : "s"}` });
        if (b.short > 0) bars.push({ y, h, w: Math.max(2, (b.short / maxUsd) * half), long: false, tip: `${r} · shorts ${usdShort(b.short)} · ${b.nShort} wallet${b.nShort === 1 ? "" : "s"}` });
      }
      setBoxes({ bars, x0, half });
    };
    const raf = requestAnimationFrame(layout);
    chart.timeScale().subscribeSizeChange(layout);
    return () => { cancelAnimationFrame(raf); chart.timeScale().unsubscribeSizeChange(layout); chart.remove(); };
  }, [candles, view]);

  return (
    <div className="relative w-full h-full">
      <div ref={el} className="absolute inset-0" />
      {boxes && (
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-0 bottom-6 w-px bg-white/[0.10]" style={{ left: boxes.x0 }} />
          <span className="absolute top-0 text-[10.5px] text-txt-muted" style={{ left: boxes.x0 - boxes.half, width: boxes.half - 6, textAlign: "right" }}>shorts</span>
          <span className="absolute top-0 text-[10.5px] text-txt-muted" style={{ left: boxes.x0 + 6 }}>longs</span>
          {edgeText(view.beyond.above) && (
            <span className="absolute top-4 text-[11px] text-txt-muted whitespace-nowrap" style={{ left: boxes.x0 - boxes.half, width: boxes.half * 2, textAlign: "center" }}>
              ▲ {edgeText(view.beyond.above)} above {fmtPrice(round3(view.hi))}
            </span>
          )}
          {edgeText(view.beyond.below) && (
            <span className="absolute bottom-7 text-[11px] text-txt-muted whitespace-nowrap" style={{ left: boxes.x0 - boxes.half, width: boxes.half * 2, textAlign: "center" }}>
              ▼ {edgeText(view.beyond.below)} below {fmtPrice(round3(view.lo))}
            </span>
          )}
          {boxes.bars.map((b, i) => (
            <div
              key={i}
              title={b.tip}
              className="absolute pointer-events-auto rounded-[2px] hover:brightness-125"
              style={{
                top: b.y, height: b.h, width: b.w,
                left: b.long ? boxes.x0 + 1 : boxes.x0 - 1 - b.w,
                background: (b.long ? LONG_C : SHORT_C) + "B3",
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
