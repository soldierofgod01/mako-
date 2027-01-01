"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ChartCursor } from "@/components/ui/chart-cursor";
import { AreaSeries, ColorType, createChart, LineStyle, TickMarkType, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import type { CohortsResponse } from "@/lib/hooks/use-orderflow";
import { fmtPrice } from "@/components/bias/bias-module";
import { usdShort } from "@/lib/pulse/pulse";
import { use1hCandles } from "./key-levels-panel";
import { CARD_HEAD, CARD_READ, CARD_TITLE, CARD_VALUE, plotOf } from "./charts";
import { cn } from "@/lib/utils";

// Trader cost basis — where tracked Hyperliquid wallets entered, shown as an entry
// profile on the price axis next to the last 7 days of price, so you can see
// whether price is sitting on, above or below the crowded zones. Leads with
// clusters (where entries actually pile up), not a notional-weighted average,
// because scattered entries make the average land in empty space.

const CARD = "mako-card border bg-tile";
const PRICE_C = "#E4E4E7"; // silver, so the green and red entries carry the colour
const LONG_C = "#1FB880";
const SHORT_C = "#EF4444";
const FONT = "Inter, -apple-system, BlinkMacSystemFont, sans-serif";
const ROWS = 40;

/** 3 significant figures (68,205.3 → 68,200). */
const round3 = (x: number) => { const m = 10 ** (Math.floor(Math.log10(Math.abs(x))) - 2); return Math.round(x / m) * m; };
const rng = (lo: number, hi: number) => `${fmtPrice(round3(lo))}–${fmtPrice(round3(hi))}`;

type Bin = { lo: number; hi: number; long: number; short: number; nLong: number; nShort: number };
type Cluster = { lo: number; hi: number; usd: number; n: number; share: number; offChart: boolean };
type Side = { n: number; usd: number; underShare: number | null; anyLossShare: number | null; topShare: number | null; cluster: Cluster | null };

/** Biggest cluster per side, measured on ALL entries (1%-of-price zones), not the chart window. */
function biggestCluster(entries: [number, number, number][], long: boolean, px: number) {
  const w = px * 0.01;
  const zones = new Map<number, { usd: number; n: number }>();
  for (const [e, u] of entries) {
    if (long ? u <= 0 : u >= 0) continue;
    const k = Math.floor(e / w);
    const z = zones.get(k) ?? { usd: 0, n: 0 };
    z.usd += Math.abs(u); z.n++;
    zones.set(k, z);
  }
  let best: { k: number; usd: number; n: number } | null = null;
  for (const [k, z] of zones) if (!best || z.usd > best.usd) best = { k, ...z };
  return best ? { lo: best.k * w, hi: (best.k + 1) * w, usd: best.usd, n: best.n } : null;
}

function build(entries: [number, number, number][], px: number, priceLo: number, priceHi: number) {
  const cl = { long: biggestCluster(entries, true, px), short: biggestCluster(entries, false, px) };
  // Axis = this week's price, extended to take in each side's biggest cluster when it's
  // within ±15% (beyond that it would squash the price again); the rest is summarised.
  let lo = Math.min(priceLo, px), hi = Math.max(priceHi, px);
  for (const c of [cl.long, cl.short]) {
    if (!c) continue;
    if (c.lo >= px * 0.85) lo = Math.min(lo, c.lo);
    if (c.hi <= px * 1.15) hi = Math.max(hi, c.hi);
  }
  const pad = (hi - lo) * 0.04; lo -= pad; hi += pad;
  const step = (hi - lo) / ROWS;
  const bins: Bin[] = Array.from({ length: ROWS }, (_, i) => ({ lo: lo + i * step, hi: lo + (i + 1) * step, long: 0, short: 0, nLong: 0, nShort: 0 }));
  const beyond = { above: { long: 0, short: 0 }, below: { long: 0, short: 0 } };
  for (const [e, u] of entries) {
    const i = Math.floor((e - lo) / step);
    if (i < 0 || i >= ROWS) {
      const b = i < 0 ? beyond.below : beyond.above;
      if (u > 0) b.long += u; else b.short += -u;
      continue;
    }
    if (u > 0) { bins[i].long += u; bins[i].nLong++; } else { bins[i].short += -u; bins[i].nShort++; }
  }
  const side = (long: boolean): Side => {
    const es = entries.filter(([, u]) => (long ? u > 0 : u < 0));
    const usd = es.reduce((acc, [, u]) => acc + Math.abs(u), 0);
    // "Underwater" = more than 1% in loss. A plain entry-vs-price test flips a whole
    // cluster sitting at price on a few-dollar move (59% → 91% on 150 pts) and overstates pain.
    const sumWhere = (f: (e: number) => boolean) => es.filter(([e]) => f(e)).reduce((acc, [, u]) => acc + Math.abs(u), 0);
    const under = sumWhere((e) => (long ? px < e * 0.99 : px > e * 1.01));
    const anyLoss = sumWhere((e) => (long ? e > px : e < px));
    const top = es.reduce((m, [, u]) => Math.max(m, Math.abs(u)), 0);
    const c = long ? cl.long : cl.short;
    return {
      n: es.length, usd,
      underShare: usd > 0 ? under / usd : null,
      anyLossShare: usd > 0 ? anyLoss / usd : null,
      topShare: usd > 0 ? top / usd : null,
      cluster: c && usd > 0 ? { ...c, share: c.usd / usd, offChart: c.hi < lo || c.lo > hi } : null,
    };
  };
  return { bins, lo, hi, beyond, longs: side(true), shorts: side(false) };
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

/** The main card's answer: which side is under more pressure. */
function headFor(l: Side, s: Side): string {
  const a = l.underShare != null ? Math.round(l.underShare * 100) : null, b = s.underShare != null ? Math.round(s.underShare * 100) : null;
  if (a == null && b == null) return "No tracked positions right now";
  if (b == null) return `${a}% of tracked longs are underwater`;
  if (a == null) return `${b}% of tracked shorts are underwater`;
  return a >= b ? `${a}% of longs are underwater, ${b}% of shorts` : `${b}% of shorts are underwater, ${a}% of longs`;
}

export function CostBasisPanel({ coin, px, cohorts }: { coin: string; px: number | null; cohorts: CohortsResponse | null | undefined }) {
  const entries = cohorts?.entries ?? cohorts?.data?.entries ?? null;
  const tracked = cohorts ? cohorts.tracked.sharps + cohorts.tracked.donors : 0;
  const from10k = cohorts?.entriesFrom ?? null;
  const { data: candles } = use1hCandles(coin);
  const week = useMemo(() => (candles ?? []).slice(-24 * 7), [candles]);
  const view = useMemo(() => {
    if (!entries?.length || !px || week.length < 2) return null;
    return build(entries, px, Math.min(...week.map((k) => k.l)), Math.max(...week.map((k) => k.h)));
  }, [entries, px, week]);

  if (!cohorts) return <div className="m-3 h-[120px] skeleton rounded-lg" />;
  if (!entries?.length) return <div className="px-4 py-3 text-[13px] text-txt-secondary">No tracked wallets hold this coin right now.</div>;
  if (!view || !px) return <div className="m-3 h-[120px] skeleton rounded-lg" />;

  return (
    <div className="p-3 flex flex-col gap-3 h-full">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 shrink-0">
        <SideCard label="Tracked Longs" s={view.longs} long px={px} rise={0} />
        <SideCard label="Tracked Shorts" s={view.shorts} long={false} px={px} rise={1} />
      </div>
      <section className={cn(CARD, "flex-1 min-h-[360px] flex flex-col min-w-0 mako-rise")} style={{ animationDelay: "120ms" }}>
        <div className="px-4 pt-4">
          <h3 className={CARD_TITLE}>{coin} Price and Entries</h3>
          <p className={CARD_HEAD}>{headFor(view.longs, view.shorts)}</p>
          <p className={cn("mt-1.5", CARD_READ)}>By size, counting only positions more than 1% in loss. Bars show how much was entered at each price.</p>
        </div>
        <div className="flex-1 min-h-0 px-2 pt-2">
          <ProfileChart candles={week} view={view} />
        </div>
        <div className="min-h-[34px] px-4 pb-2.5 pt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="flex items-center gap-1.5 text-[12px] text-txt-secondary"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: LONG_C }} />Long entries</span>
          <span className="flex items-center gap-1.5 text-[12px] text-txt-secondary"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: SHORT_C }} />Short entries</span>
          <span className="text-[11px] text-txt-muted">
            Last 7 days, 1h · {from10k ? `${from10k.positions.toLocaleString("en-US")} positions from Mako's ~10k tracked wallets` : `${tracked} tracked wallets`} · hover for wallets
          </span>
          {(edgeText(view.beyond.above) || edgeText(view.beyond.below)) && (
            <span className="text-[11px] text-txt-secondary">
              Off chart:
              {edgeText(view.beyond.above) && ` ▲ ${edgeText(view.beyond.above)} above ${fmtPrice(round3(view.hi))}`}
              {edgeText(view.beyond.above) && edgeText(view.beyond.below) && " ·"}
              {edgeText(view.beyond.below) && ` ▼ ${edgeText(view.beyond.below)} below ${fmtPrice(round3(view.lo))}`}
            </span>
          )}
        </div>
      </section>
    </div>
  );
}

function SideCard({ label, s, long, px, rise }: { label: string; s: Side; long: boolean; px: number; rise?: number }) {
  const c = s.cluster;
  const d = c ? (((c.lo + c.hi) / 2) / px - 1) * 100 : 0;
  return (
    <div className={cn(CARD, "px-4 py-3", rise != null && "mako-rise")} style={rise != null ? { animationDelay: `${rise * 60}ms` } : undefined}>
      <div className="flex items-baseline justify-between">
        <h3 className={cn(CARD_TITLE, "flex items-center gap-2")}><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: long ? LONG_C : SHORT_C }} />{label}</h3>
        <span className="ds-num text-[12px] text-txt-secondary">{s.n} wallets · {usdShort(s.usd)}</span>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-3">
        <Stat label="Biggest cluster" value={c ? rng(c.lo, c.hi) : "—"}
          sub={c ? `${usdShort(c.usd)} · ${c.n} wallet${c.n === 1 ? "" : "s"} · ${Math.abs(d) < 1 ? "at price" : `${d > 0 ? "+" : ""}${d.toFixed(1)}%`}${c.offChart ? " · off chart" : ""}` : ""} />
        <Stat label="Underwater >1%" value={s.underShare != null ? `${Math.round(s.underShare * 100)}%` : "—"}
          sub={`of ${long ? "long" : "short"} notional${s.anyLossShare != null ? ` · ${Math.round(s.anyLossShare * 100)}% at any loss` : ""}`} />
        <Stat label="Largest wallet" value={s.topShare != null ? `${Math.round(s.topShare * 100)}%` : "—"} sub={`of ${long ? "long" : "short"} notional`} />
      </div>
      <p className={cn("mt-2", CARD_READ)}>{readFor(s, long, px)}</p>
    </div>
  );
}

const Stat = ({ label, value, sub }: { label: string; value: string; sub: string }) => (
  <div className="min-w-0">
    <div className="text-[12px] text-txt-muted">{label}</div>
    <div className={cn(CARD_VALUE, "text-txt-primary truncate")}>{value}</div>
    <div className="ds-num text-[12px] text-txt-muted leading-snug">{sub.split(" · ").map((x, i, a) => <span key={i}><span className="whitespace-nowrap">{x}{i < a.length - 1 ? " ·" : ""}</span>{i < a.length - 1 ? " " : ""}</span>)}</div>
  </div>
);

type Candle = { t: number; h: number; l: number; c: number };

/** Dates on day ticks only; intraday ticks stay blank (no repeated dates, no odd local hours). Needs timeVisible. */
const tickFmt = (t: number, type: TickMarkType) =>
  type <= TickMarkType.DayOfMonth ? new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "";

const edgeText = (b: { long: number; short: number }) =>
  [b.long > 0 && `${usdShort(b.long)} longs`, b.short > 0 && `${usdShort(b.short)} shorts`].filter(Boolean).join(" · ");

type Row = { y: number; h: number; wLong: number; wShort: number; bin: Bin };

/** 7d price with the entry profile behind it, anchored to the right edge (TradingView-style). */
function ProfileChart({ candles, view }: { candles: Candle[]; view: ReturnType<typeof build> }) {
  const el = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState<{ rows: Row[]; plotW: number } | null>(null);
  const [hover, setHover] = useState<Row | null>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    if (!el.current) return;
    const data = candles.map((k) => ({ time: Math.floor(k.t / 1000) as UTCTimestamp, value: k.c }));
    if (data.length < 2) return;
    const chart: IChartApi = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#8E8E96", fontFamily: FONT, fontSize: 11, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.05, bottom: 0.06 } },
      timeScale: { borderVisible: false, timeVisible: true, tickMarkFormatter: tickFmt },
      localization: {
        priceFormatter: (v: number) => fmtPrice(v),
        timeFormatter: (t: number) => new Date(t * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }),
      },
      crosshair: {
        vertLine: { visible: false, labelBackgroundColor: "#2A2A30" },
        horzLine: { color: "rgba(255,255,255,0.16)", style: LineStyle.Dotted, labelBackgroundColor: "#2A2A30" },
      },
      handleScroll: false,
      handleScale: false,
    });
    chartRef.current = chart;
    const series: ISeriesApi<"Area"> = chart.addSeries(AreaSeries, {
      lineColor: PRICE_C, lineWidth: 2, topColor: PRICE_C + "12", bottomColor: PRICE_C + "00",
      priceLineVisible: false, lastValueVisible: true,
      autoscaleInfoProvider: () => ({ priceRange: { minValue: view.lo, maxValue: view.hi } }),
    });
    series.setData(data);
    chart.timeScale().fitContent();

    const maxUsd = Math.max(1, ...view.bins.map((b) => b.long + b.short));
    let laid: Row[] = [];
    const layout = () => {
      const plotW = chart.timeScale().width();
      if (!plotW) return;
      const maxW = plotW * 0.42;
      laid = [];
      for (const b of view.bins) {
        if (b.long + b.short <= 0) continue;
        const yTop = series.priceToCoordinate(b.hi), yBot = series.priceToCoordinate(b.lo);
        if (yTop == null || yBot == null) continue;
        laid.push({
          y: Math.min(yTop, yBot) + 0.5, h: Math.max(1, Math.abs(yBot - yTop) - 1),
          wLong: (b.long / maxUsd) * maxW, wShort: (b.short / maxUsd) * maxW, bin: b,
        });
      }
      setRows({ rows: laid, plotW });
    };
    const onMove = (p: { point?: { x: number; y: number } }) => {
      if (!p.point) { setHover(null); return; }
      const y = p.point.y;
      setHover(laid.find((r) => y >= r.y - 0.5 && y <= r.y + r.h + 0.5) ?? null);
    };
    const raf = requestAnimationFrame(layout);
    chart.timeScale().subscribeSizeChange(layout);
    chart.subscribeCrosshairMove(onMove);
    return () => {
      cancelAnimationFrame(raf);
      chart.timeScale().unsubscribeSizeChange(layout);
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
      chartRef.current = null;
    };
  }, [candles, view]);

  return (
    <div className="relative w-full h-full">
      {/* Profile first, so the (transparent) chart canvas and its price line sit on top. */}
      {rows && (
        <div className="absolute inset-0 pointer-events-none">
          {rows.rows.map((r, i) => (
            <div key={i} className="absolute flex mako-grow-x" style={{ top: r.y, height: r.h, left: rows.plotW - r.wLong - r.wShort, opacity: hover === r ? 0.75 : 0.42, animationDelay: `${350 + i * 14}ms` }}>
              {r.wShort > 0 && <div className="h-full rounded-l-[2px]" style={{ width: r.wShort, background: SHORT_C }} />}
              {r.wLong > 0 && <div className={cn("h-full", r.wShort > 0 ? "" : "rounded-l-[2px]")} style={{ width: r.wLong, background: LONG_C }} />}
            </div>
          ))}
        </div>
      )}
      <div ref={el} className="absolute inset-0 mako-reveal" />
      <ChartCursor plot={() => plotOf(chartRef.current)} />
      {rows && (
        <div className="absolute inset-0 pointer-events-none">
          {hover && (
            <div className="absolute rounded-md border border-border bg-elevated-2 px-2.5 py-1.5 text-[12px] leading-[1.5] whitespace-nowrap"
              style={{ top: Math.max(0, hover.y - 46), right: `calc(100% - ${rows.plotW - hover.wLong - hover.wShort - 8}px)` }}>
              <div className="text-txt-primary ds-num">{rng(hover.bin.lo, hover.bin.hi)}</div>
              {hover.bin.long > 0 && <div className="text-txt-secondary"><span style={{ color: LONG_C }}>Longs</span> {usdShort(hover.bin.long)} · {hover.bin.nLong} wallet{hover.bin.nLong === 1 ? "" : "s"}</div>}
              {hover.bin.short > 0 && <div className="text-txt-secondary"><span style={{ color: SHORT_C }}>Shorts</span> {usdShort(hover.bin.short)} · {hover.bin.nShort} wallet{hover.bin.nShort === 1 ? "" : "s"}</div>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
