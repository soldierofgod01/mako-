"use client";
import { useEffect, useMemo, useState } from "react";
import { fmtPrice } from "@/lib/bias/format";
import type { CohortsResponse } from "@/lib/hooks/use-orderflow";
import type { VolState } from "@/lib/vol/use-vol";
import { GROUPS, usdShort, type PulseMetric } from "@/lib/pulse/pulse";
import { usePulse } from "@/lib/pulse/use-pulse";
import { cn } from "@/lib/utils";
import { EntryMap, Gauge } from "@/components/analytics/mini-chart";
import { TimeChart, type SeriesSpec } from "@/components/analytics/charts";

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
  ivrv: OV.violet,                                   // Volatility IV
};
/** Oscillators read best as lines; levels as areas; per-day totals as bars. */
const KIND: Record<string, SeriesSpec["kind"]> = { oi: "area", volume: "histogram", cvd: "histogram" };

// Market pulse — same anatomy as Overview: centred title, a real chart with axes,
// the coin's normal range (p20–p80) as two faint dashed lines, and one quiet line
// underneath saying where the reading sits and what it means.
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
  return (
    <div className="px-3 pt-3">
      <div className="grid gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
        {order.map((m) => <PulseCard key={m.id} m={m} coin={coin} />)}
      </div>
      <p className="px-1 pt-4 pb-6 text-[11.5px] text-txt-muted max-w-[900px] leading-[1.55]">
        Dashed lines mark this coin&rsquo;s normal range (20th–80th percentile of its own history); p-numbers say where today sits in it.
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

/** Charts need strictly ascending, unique times (to the second); sparkline series didn't. */
function clean(xs: { t: number; v: number }[]) {
  const by = new Map<number, { t: number; v: number }>();
  for (const x of xs) if (Number.isFinite(x.v) && Number.isFinite(x.t)) by.set(Math.floor(x.t / 1000) * 1000, { t: Math.floor(x.t / 1000) * 1000, v: x.v });
  return [...by.values()].sort((a, b) => a.t - b.t);
}

const RANGE_LINE = { color: "rgba(237,237,239,0.28)", width: 1 as const, dashed: true, labelBg: "#1C1C21", labelText: "#8A8A91" };

function PulseCard({ m, coin }: { m: PulseMetric; coin: string }) {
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
    <section className="rounded-lg border border-border bg-[#0C0C0F] flex flex-col min-w-0">
      <h3 className="pt-3.5 text-center text-[13.5px] font-semibold text-txt-primary tracking-[-0.01em]">{coin} {m.label}</h3>
      <div className="h-[230px] px-2 pt-2">
        {hasChart ? (
          <TimeChart series={series} format={fmtFor(m.id)} zeroLine={m.id === "funding" || m.id === "ivrv"} />
        ) : (
          <div className="h-full flex flex-col justify-center px-6">
            <div className="text-center ds-num text-[30px] font-semibold text-txt-primary">{m.display}</div>
            {gauge}
          </div>
        )}
      </div>
      <p className="min-h-[34px] px-4 pb-3 pt-1 text-center text-[12.5px] text-txt-secondary leading-[1.45]">
        {m.pct != null && <span className="ds-num text-txt-primary font-medium">p{Math.round(m.pct)} </span>}
        {m.pct != null && m.window && <span className="text-txt-muted">{m.window} · </span>}
        {m.read}
      </p>
    </section>
  );
}

// ─── Trader cost basis ──────────────────────────────────────────

/** Round a price label to 3 significant figures (68,205.3 → 68,200). */
const roundTo = (x: number) => { const m = 10 ** (Math.floor(Math.log10(Math.abs(x))) - 2); return Math.round(x / m) * m; };

export function CostBasisPanel({ px, cohorts }: { px: number | null; cohorts: CohortsResponse | null | undefined }) {
  const entries = cohorts?.data?.entries ?? null;
  const tracked = cohorts ? cohorts.tracked.sharps + cohorts.tracked.donors : 0;

  const view = useMemo(() => {
    if (!entries?.length || !px) return null;
    const side = (long: boolean) => {
      const es = entries.filter(([, usd]) => (long ? usd > 0 : usd < 0));
      const usd = es.reduce((s, [, u]) => s + Math.abs(u), 0);
      const avg = usd > 0 ? es.reduce((s, [e, u]) => s + e * Math.abs(u), 0) / usd : null;
      const under = es.filter(([e]) => (long ? e > px : e < px)).reduce((s, [, u]) => s + Math.abs(u), 0);
      return { n: es.length, usd, avg, underShare: usd > 0 ? under / usd : null };
    };
    // Entry distribution: fit the price range to where the middle 90% of tracked notional
    // was entered (5th–95th pct by $), always keeping current price inside, so no side is empty.
    const byPx = entries.map(([e, u]) => ({ e, u: Math.abs(u) })).sort((a, b) => a.e - b.e);
    const total = byPx.reduce((s, x) => s + x.u, 0);
    let acc = 0, qLo = byPx[0].e, qHi = byPx[byPx.length - 1].e, gotLo = false;
    for (const x of byPx) {
      acc += x.u;
      if (!gotLo && acc >= total * 0.05) { qLo = x.e; gotLo = true; }
      if (acc >= total * 0.95) { qHi = x.e; break; }
    }
    let lo = Math.min(qLo, px * 0.97), hi = Math.max(qHi, px * 1.03);
    const padR = (hi - lo) * 0.04; lo -= padR; hi += padR;
    lo = Math.max(lo, px * 0.6); hi = Math.min(hi, px * 1.4);
    const span = Math.max(px - lo, hi - px) / px;
    const rows = 48, step = (hi - lo) / rows;
    const bins = Array.from({ length: rows }, (_, i) => ({ lo: lo + i * step, hi: lo + (i + 1) * step, long: 0, short: 0 }));
    let outside = 0;
    for (const [e, u] of entries) {
      const i = Math.floor((e - lo) / step);
      if (i < 0 || i >= rows) { outside += Math.abs(u); continue; }
      if (u > 0) bins[i].long += u; else bins[i].short += -u;
    }
    return { longs: side(true), shorts: side(false), bins: bins.reverse(), outside, span };
  }, [entries, px]);

  if (!cohorts) return <div className="m-4 h-[120px] skeleton" />;
  if (!view || !px) return <div className="px-4 py-3 text-[13px] text-txt-secondary">No tracked wallets hold this coin right now.</div>;

  const SideCard = ({ label, s, long }: { label: string; s: typeof view.longs; long: boolean }) => (
    <div className="rounded-lg border border-border bg-[#0C0C0F] px-3 py-2.5">
      <div className="flex items-baseline justify-between">
        <span className={cn("text-[13px] font-medium", long ? "text-positive" : "text-negative")}>{label}</span>
        <span className="ds-num text-[12px] text-txt-secondary">{s.n} positions · {usdShort(s.usd)}</span>
      </div>
      <div className="mt-1.5 grid grid-cols-2 gap-2">
        <div>
          <div className="text-[12px] text-txt-secondary">Break-even (avg entry)</div>
          <div className="ds-num text-[17px] font-semibold text-txt-primary">{s.avg ? fmtPrice(s.avg) : "—"}</div>
          {s.avg && <div className="ds-num text-[12px] text-txt-muted">{((s.avg / px - 1) * 100).toFixed(1)}% from price</div>}
        </div>
        <div>
          <div className="text-[12px] text-txt-secondary">Underwater</div>
          <div className={cn("ds-num text-[17px] font-semibold", "text-txt-primary")}>
            {s.underShare != null ? `${Math.round(s.underShare * 100)}%` : "—"}
          </div>
          <div className="text-[12px] text-txt-muted">of {long ? "long" : "short"} notional</div>
        </div>
      </div>
      <p className="text-[13px] text-[#C2C2C8] leading-[1.45] mt-1.5">
        {s.underShare == null ? "" : s.underShare > 0.6
          ? long
            ? `Most longs are trapped above price. A move back to ${s.avg ? fmtPrice(s.avg) : "their entries"} meets break-even selling.`
            : `Most shorts are trapped below price. Further upside forces covering (squeeze fuel); ${s.avg ? fmtPrice(s.avg) : "their entries"} is where they get out flat.`
          : s.underShare < 0.3
            ? `Most ${long ? "longs" : "shorts"} are in profit — less forced activity, but profit-taking can cap the move.`
            : `Split between profit and loss — no strong trapped side.`}
      </p>
    </div>
  );

  return (
    <div className="p-3 flex flex-col gap-3 h-full">
      <div className="flex flex-col gap-2 shrink-0">
        <div className="grid grid-cols-2 gap-3">
          <SideCard label="Tracked longs" s={view.longs} long />
          <SideCard label="Tracked shorts" s={view.shorts} long={false} />
        </div>
        <p className="text-[12px] text-txt-muted leading-[1.5]">
          Entry prices of positions held by {tracked} tracked Hyperliquid wallets (top profitable + biggest losers), refreshed every few minutes.
          A sample of the market, not all of it: Hyperliquid positions are public, so this is real entries, not an estimate.
        </p>
      </div>
      <div className="flex-1 min-h-[300px] rounded-lg border border-border bg-[#0C0C0F] px-3 pt-2.5 pb-2 flex flex-col">
        <div className="flex items-baseline justify-between shrink-0">
          <span className="text-[13px] font-semibold text-txt-primary">Entry map</span>
          <span className="text-[12px] text-txt-muted">
            Where tracked positions were opened · middle 90% of notional
            {view.outside > 0 && ` · ${usdShort(view.outside)} entered further away`}
          </span>
        </div>
        <div className="mt-2 flex-1 min-h-0 relative">
          <EntryMap bins={[...view.bins].reverse()} px={px} longAvg={view.longs.avg} shortAvg={view.shorts.avg} fmt={(v) => fmtPrice(roundTo(v))} />
        </div>
      </div>
    </div>
  );
}
