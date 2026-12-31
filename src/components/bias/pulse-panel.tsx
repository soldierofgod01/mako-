"use client";
import { useEffect, useState } from "react";
import type { VolState } from "@/lib/vol/use-vol";
import { GROUPS, usdShort, type PulseMetric } from "@/lib/pulse/pulse";
import { usePulse } from "@/lib/pulse/use-pulse";
import { Gauge } from "@/components/analytics/mini-chart";
import { CARD_READ, CARD_TITLE, CARD_VALUE, TimeChart, type SeriesSpec } from "@/components/analytics/charts";

// ════════════════════════════════════════════════════════════════
// Market Pulse tab — Glassnode Market Pulse format for one HL coin.
// Trader cost basis tab — where tracked HL wallets entered, who's underwater.
// ════════════════════════════════════════════════════════════════

/**
 * Bid + ask notional within ±1% of mid. HL sends 20 levels a side, which at full
 * precision spans only a few hundredths of a percent on BTC — so ask for an
 * aggregated book (3, then 2 sig figs) until 20 levels actually reach ±1%.
 * Aggregated levels straddling the 1% line count only if their price is inside it.
 */
function useDepth(coin: string) {
  const [d, setD] = useState<number | null>(null);
  useEffect(() => {
    let dead = false;
    setD(null);
    const load = async () => {
      for (const nSigFigs of [3, 2]) {
        try {
          const r = await fetch("https://api.hyperliquid.xyz/info", {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ type: "l2Book", coin, nSigFigs }),
          });
          if (!r.ok) return;
          const j = (await r.json()) as { levels: { px: string; sz: string }[][] };
          const [bids, asks] = j.levels.map((side) => side.map((l) => ({ px: +l.px, sz: +l.sz })));
          if (!bids?.length || !asks?.length) return;
          const mid = (bids[0].px + asks[0].px) / 2;
          const reaches = bids[bids.length - 1].px <= mid * 0.99 && asks[asks.length - 1].px >= mid * 1.01;
          if (!reaches && nSigFigs === 3) continue;
          let sum = 0;
          for (const l of bids) if (l.px >= mid * 0.99) sum += l.px * l.sz;
          for (const l of asks) if (l.px <= mid * 1.01) sum += l.px * l.sz;
          if (!dead) setD(sum);
          return;
        } catch { return; }
      }
    };
    load();
    const id = setInterval(load, 15_000);
    return () => { dead = true; clearInterval(id); };
  }, [coin]);
  return d;
}

/** Each reading uses the colour its counterpart has in Overview / Volatility. */
const OV = { blue: "#4C8DFF", violet: "#B26BFF", amber: "#F5B83D", cyan: "#2BD4D9", orange: "#F0643C", pos: "#1FB880", neg: "#EF4444" };
const METRIC_C: Record<string, string> = {
  momentum: OV.blue, volume: OV.blue, rv7: OV.blue, // Overview price/volume, Volatility RV
  oi: OV.violet, funding: OV.amber,                  // Overview OI / funding
  ivrv: "#E4E4E7",                                   // Volatility IV
};
/** Oscillators read best as lines; levels as areas; per-day totals as bars. */
const KIND: Record<string, SeriesSpec["kind"]> = { oi: "area", volume: "histogram", cvd: "histogram", funding: "baseline", ivrv: "baseline" };

// Market pulse: the reading, where it sits in the coin's own history, one line on what
// it means, then a chart with the normal range (p20–p80) as two faint dashed lines.
export function PulsePanel({ vol, coin, oiUsd }: { vol: VolState; coin: string; oiUsd: number | null }) {
  const depth = useDepth(coin);
  const p = usePulse(coin, vol, oiUsd, depth);
  if (p.loading && !p.metrics.length) {
    return (
      <div className="p-3 grid gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 9 }).map((_, i) => <div key={i} className="h-[300px] rounded-lg border border-border skeleton" />)}
      </div>
    );
  }
  if (!p.metrics.length) return <div className="p-4 text-[13px] text-txt-secondary">Couldn&rsquo;t load history for {coin}.</div>;
  const order = GROUPS.flatMap((g) => p.metrics.filter((m) => m.group === g.id));
  // Readings without a history chart (skew, book depth) stack into one grid cell as compact
  // cards, so the last row isn't left half empty.
  const charted = order.filter((m) => m.series && m.series.length > 2);
  const compact = order.filter((m) => !(m.series && m.series.length > 2));
  return (
    <div className="px-3 pt-3">
      <div className="grid gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
        {charted.map((m, i) => <PulseCard key={m.id} m={m} coin={coin} rise={i} />)}
        {compact.length > 0 && (charted.length % 3 === 0 ? (
          // Chart rows are full: compact readings share one full-width row.
          <div className="xl:col-span-3 md:col-span-2 grid gap-3 grid-cols-1 md:grid-cols-2">
            {compact.map((m, i) => <PulseCard key={m.id} m={m} coin={coin} rise={charted.length + i} compact />)}
          </div>
        ) : charted.length % 3 === 1 ? (
          // Two cells left in the last row: one reading per cell (extras stack in the last).
          compact.map((m, i) => <PulseCard key={m.id} m={m} coin={coin} rise={charted.length + i} />)
        ) : (
          // One cell left: stack them in it.
          <div className="flex flex-col gap-3 min-w-0">
            {compact.map((m, i) => <PulseCard key={m.id} m={m} coin={coin} rise={charted.length + i} compact />)}
          </div>
        ))}
      </div>
      <p className="px-1 pt-4 pb-6 text-[12px] text-txt-muted max-w-[900px] leading-[1.55]">
        Dashed lines mark this coin&rsquo;s normal range (20th–80th percentile of its own history); the percentile says where today sits in it.
        Open interest and perp CVD histories are still building, and their windows are labelled. Book depth uses Hyperliquid&rsquo;s
        aggregated book so it really spans ±1%, refreshed every 15s. Descriptive, not a trade call.
      </p>
    </div>
  );
}

/** Depth as % of OI, parsed from the reading's own text (pulse.ts computes it). */
const depthRatio = (m: PulseMetric) => { const x = /([\d.]+)% of open interest/.exec(m.read); return x ? +x[1] : null; };

const fmtFor = (id: string) => (v: number) =>
  id === "volume" || id === "oi" || id === "cvd" ? usdShort(v)
    : id === "funding" || id === "rv7" ? `${v.toFixed(1)}%`
    : id === "ivrv" || id === "skew" ? `${v > 0 ? "+" : ""}${v.toFixed(1)} pts`
    : v.toFixed(1);

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

/** Charts need strictly ascending, unique times (to the second); sparkline series didn't. */
function clean(xs: { t: number; v: number }[]) {
  const by = new Map<number, { t: number; v: number }>();
  for (const x of xs) if (Number.isFinite(x.v) && Number.isFinite(x.t)) by.set(Math.floor(x.t / 1000) * 1000, { t: Math.floor(x.t / 1000) * 1000, v: x.v });
  return [...by.values()].sort((a, b) => a.t - b.t);
}

// Range lines carry their p80/p20 title on the line only: axis tags for them piled onto the value tag.
const RANGE_LINE = { color: "rgba(237,237,239,0.28)", width: 1 as const, dashed: true, labelBg: "#1C1C21", labelText: "#8A8A91", axisLabel: false };

function PulseCard({ m, coin, rise, compact }: { m: PulseMetric; coin: string; rise?: number; compact?: boolean }) {
  const color = METRIC_C[m.id] ?? "#D4D4D8";
  const hasChart = !!m.series && m.series.length > 2;
  const kind = KIND[m.id] ?? "line";
  const series: SeriesSpec[] = hasChart ? [{
    kind,
    color,
    data: clean(m.series!).map((d) => ({
      t: d.t, v: d.v,
      ...(m.id === "cvd" ? { color: d.v >= 0 ? OV.pos : OV.neg } : {}),
    })),
    ...(kind === "area" ? { fill: ["40", "05"] as [string, string] } : {}),
    ...(kind === "baseline" ? { color: OV.pos, negColor: m.id === "ivrv" ? OV.orange : OV.neg } : {}),
    priceLines: m.range ? [
      { price: m.range.hi, title: "p80", ...RANGE_LINE },
      { price: m.range.lo, title: "p20", ...RANGE_LINE },
    ] : [],
  }] : [];
  const gauge = m.id === "skew" && m.value != null
    ? <Gauge color={m.value < 0 ? OV.orange : OV.cyan} value={m.value} min={-10} max={10} center={0} leftLabel="puts bid" rightLabel="calls bid" format={(v) => `${v > 0 ? "+" : ""}${v}`} />
    : m.id === "depth" && depthRatio(m) != null
      ? <Gauge value={depthRatio(m)!} min={0} max={15} leftLabel="thin" rightLabel="deep" format={(v) => `${v}% of OI`} />
      : null;

  return (
    <section data-pop="" className={`rounded-lg border border-border bg-tile flex flex-col min-w-0 ${compact ? "flex-1" : ""} ${rise != null ? "mako-rise" : ""}`}
      style={rise != null ? { animationDelay: `${rise * 60}ms` } : undefined}>
      <div className={`px-4 pt-4 ${compact ? "" : "flex-1"}`}>
        <h3 className={CARD_TITLE}>{coin} {m.label}</h3>
        <div className="mt-0.5 flex items-baseline gap-2 min-w-0">
          <span className={`${CARD_VALUE} text-txt-primary`}>{m.display}</span>
          {(m.pct != null || m.window) && (
            <span className="ds-num text-[12px] text-txt-muted truncate">{m.pct != null ? m.pct < 0.5 ? "lowest reading" : m.pct >= 99.5 ? "highest reading" : `${ordinal(Math.round(m.pct))} percentile` : ""}{m.pct != null && m.window ? " · " : ""}{m.window}</span>
          )}
        </div>
        <p className={`mt-1 ${CARD_READ}`}>{m.read}</p>
      </div>
      {hasChart
        ? <div className="h-[230px] px-2 pt-2 pb-2"><TimeChart series={series} format={fmtFor(m.id)} zeroLine={m.id === "funding" || m.id === "ivrv"} /></div>
        : <div className="flex-1 min-h-[64px] px-4 pb-4 flex flex-col justify-center">{gauge}</div>}
    </section>
  );
}
