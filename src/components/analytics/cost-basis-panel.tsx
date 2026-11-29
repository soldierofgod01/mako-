"use client";
import { useMemo, useState } from "react";
import type { CohortsResponse } from "@/lib/hooks/use-orderflow";
import { fmtPrice } from "@/components/bias/bias-module";
import { usdShort } from "@/lib/pulse/pulse";
import { useSize } from "./mini-chart";
import { cn } from "@/lib/utils";

// Trader cost basis — where tracked Hyperliquid wallets entered, shown as an entry
// profile on the price axis next to the last 7 days of price, so you can see
// whether price is sitting on, above or below the crowded zones. Leads with
// clusters (where entries actually pile up), not a notional-weighted average,
// because scattered entries make the average land in empty space.

const CARD = "rounded-lg border border-border bg-[#0C0C0F]";
const LONG_C = "#1FB880";
const SHORT_C = "#EF4444";
const ROWS = 32;

/** 3 significant figures (68,205.3 → 68,200). */
const round3 = (x: number) => { const m = 10 ** (Math.floor(Math.log10(Math.abs(x))) - 2); return Math.round(x / m) * m; };
const rng = (lo: number, hi: number) => `${fmtPrice(round3(lo))}–${fmtPrice(round3(hi))}`;

type Bin = { lo: number; hi: number; long: number; short: number; nLong: number; nShort: number };
type Cluster = { lo: number; hi: number; usd: number; n: number; share: number; offChart: boolean };
type Side = { n: number; usd: number; underShare: number | null; anyLossShare: number | null; topShare: number | null; cluster: Cluster | null };

/**
 * Biggest cluster per side, measured on ALL entries (including off-chart ones) on the
 * SAME zone grid as the chart (anchored at lo, width step) — so the card's cluster is
 * always a bar you can hover when it's in range.
 */
function biggestCluster(entries: [number, number, number][], long: boolean, lo: number, step: number) {
  const zones = new Map<number, { usd: number; n: number }>();
  for (const [e, u] of entries) {
    if (long ? u <= 0 : u >= 0) continue;
    const k = Math.floor((e - lo) / step);
    const z = zones.get(k) ?? { usd: 0, n: 0 };
    z.usd += Math.abs(u); z.n++;
    zones.set(k, z);
  }
  let best: { k: number; usd: number; n: number } | null = null;
  for (const [k, z] of zones) if (!best || z.usd > best.usd) best = { k, ...z };
  return best ? { lo: lo + best.k * step, hi: lo + (best.k + 1) * step, usd: best.usd, n: best.n } : null;
}

function build(entries: [number, number, number][], px: number) {
  // Range = where the middle 90% of notional was entered, capped at ±15% of price (Key
  // levels window) and always keeping ±3% around price; the rest is summarised.
  const byPx = entries.map(([e, u]) => ({ e, u: Math.abs(u) })).sort((a, b) => a.e - b.e);
  const total = byPx.reduce((acc, x) => acc + x.u, 0);
  let acc = 0, qLo = byPx[0].e, qHi = byPx[byPx.length - 1].e, gotLo = false;
  for (const x of byPx) {
    acc += x.u;
    if (!gotLo && acc >= total * 0.05) { qLo = x.e; gotLo = true; }
    if (acc >= total * 0.95) { qHi = x.e; break; }
  }
  const lo = Math.max(px * 0.85, Math.min(qLo, px * 0.97)), hi = Math.min(px * 1.15, Math.max(qHi, px * 1.03));
  const step = (hi - lo) / ROWS;
  const cl = { long: biggestCluster(entries, true, lo, step), short: biggestCluster(entries, false, lo, step) };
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

export function CostBasisPanel({ coin, px, cohorts }: { coin: string; px: number | null; cohorts: CohortsResponse | null | undefined }) {
  const entries = cohorts?.data?.entries ?? null;
  const tracked = cohorts ? cohorts.tracked.sharps + cohorts.tracked.donors : 0;
  const view = useMemo(() => (entries?.length && px ? build(entries, px) : null), [entries, px]);

  if (!cohorts) return <div className="m-3 h-[120px] skeleton rounded-lg" />;
  if (!entries?.length) return <div className="px-4 py-3 text-[13px] text-txt-secondary">No tracked wallets hold this coin right now.</div>;
  if (!view || !px) return <div className="m-3 h-[120px] skeleton rounded-lg" />;

  return (
    <div className="p-3 flex flex-col gap-3 h-full">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 shrink-0">
        <SideCard label="Tracked longs" s={view.longs} long px={px} />
        <SideCard label="Tracked shorts" s={view.shorts} long={false} px={px} />
      </div>
      <section className={cn(CARD, "flex-1 min-h-[360px] flex flex-col min-w-0")}>
        <h3 className="pt-3.5 text-center text-[13.5px] font-semibold text-txt-primary tracking-[-0.01em]">{coin} Entry Profile</h3>
        <div className="flex-1 min-h-0 px-2 pt-2">
          <EntryBars view={view} px={px} />
        </div>
        <div className="min-h-[34px] px-3 pb-2.5 pt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          <span className="flex items-center gap-1.5 text-[11.5px] text-txt-secondary"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: LONG_C }} />Long entries</span>
          <span className="flex items-center gap-1.5 text-[11.5px] text-txt-secondary"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: SHORT_C }} />Short entries</span>
          <span className="text-[11px] text-txt-muted">
            {tracked} tracked wallets · $ entered per price zone, within ±15% of price · hover for wallets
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
          sub={c ? `${usdShort(c.usd)} · ${c.n} wallet${c.n === 1 ? "" : "s"} · ${Math.abs(d) < 1 ? "at price" : `${d > 0 ? "+" : ""}${d.toFixed(1)}%`}${c.offChart ? " · off chart" : ""}` : ""} />
        <Stat label="Underwater >1%" value={s.underShare != null ? `${Math.round(s.underShare * 100)}%` : "—"}
          sub={`of ${long ? "long" : "short"} notional${s.anyLossShare != null ? ` · ${Math.round(s.anyLossShare * 100)}% at any loss` : ""}`} />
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

const edgeText = (b: { long: number; short: number }) =>
  [b.long > 0 && `${usdShort(b.long)} longs`, b.short > 0 && `${usdShort(b.short)} shorts`].filter(Boolean).join(" · ");

/**
 * Entry profile as stacked vertical bars per price zone — shorts (red) under longs
 * (green), same axis style as Volatility's Gamma by strike. Price marked dashed.
 */
function EntryBars({ view, px }: { view: ReturnType<typeof build>; px: number }) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const [hi, setHi] = useState<number | null>(null);
  const rows = view.bins;
  const L = 8, R = 52, T = 10, B = 22;
  const pw = Math.max(1, w - L - R), ph = Math.max(1, h - T - B);
  const maxRaw = Math.max(1, ...rows.map((r) => r.long + r.short));
  const max = maxRaw * 1.08;
  const band = pw / rows.length, bw = Math.max(2, band * 0.68);
  const X = (i: number) => L + band * i + (band - bw) / 2;
  const Y = (v: number) => T + ph - (v / max) * ph;
  const pxX = L + ((px - view.lo) / (view.hi - view.lo)) * pw;
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => maxRaw * f);
  const every = Math.max(1, Math.ceil(rows.length / 7));
  const hov = hi != null ? rows[hi] : null;

  return (
    <div ref={ref} className="relative h-full" onMouseLeave={() => setHi(null)}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const i = Math.floor((e.clientX - r.left - L) / band);
        setHi(i >= 0 && i < rows.length ? i : null);
      }}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} className="block absolute inset-0">
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={L} x2={L + pw} y1={Y(v)} y2={Y(v)} stroke="rgba(255,255,255,0.05)" />
              <text x={L + pw + 6} y={Y(v) + 4} className="fill-[#8A8A91]" fontSize={11} fontFamily="var(--font-mono, ui-monospace)">{usdShort(v)}</text>
            </g>
          ))}
          {rows.map((r, i) => (
            <g key={i} opacity={hi == null || hi === i ? 1 : 0.55}>
              {r.short > 0 && <rect x={X(i)} y={Y(r.short)} width={bw} height={Math.max(0, T + ph - Y(r.short))} fill={SHORT_C} fillOpacity={0.8} rx={1.5} />}
              {r.long > 0 && <rect x={X(i)} y={Y(r.short + r.long)} width={bw} height={Math.max(0, Y(r.short) - Y(r.short + r.long))} fill={LONG_C} fillOpacity={0.8} rx={1.5} />}
              {i % every === 0 && (
                <text x={X(i) + bw / 2} y={h - 6} textAnchor="middle" className="fill-[#8A8A91]" fontSize={11} fontFamily="var(--font-mono, ui-monospace)">{fmtPrice(round3((r.lo + r.hi) / 2))}</text>
              )}
            </g>
          ))}
          <line x1={pxX} x2={pxX} y1={T} y2={T + ph} stroke="rgba(255,255,255,0.35)" strokeDasharray="3 3" />
          <text x={pxX + 4} y={T + 10} className="fill-[#D4D4D8]" fontSize={11}>price</text>
        </svg>
      )}
      {hov && (
        <div className="pointer-events-none absolute top-1 left-3 ds-num text-[11.5px] bg-elevated-2 rounded px-2 py-1 leading-[1.5]">
          <div className="text-txt-secondary">{rng(hov.lo, hov.hi)}</div>
          <div style={{ color: LONG_C }}>Longs {usdShort(hov.long)} · {hov.nLong} wallet{hov.nLong === 1 ? "" : "s"}</div>
          <div style={{ color: SHORT_C }}>Shorts {usdShort(hov.short)} · {hov.nShort} wallet{hov.nShort === 1 ? "" : "s"}</div>
        </div>
      )}
    </div>
  );
}
