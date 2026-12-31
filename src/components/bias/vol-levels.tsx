"use client";
import { CARD_TITLE } from "@/components/analytics/charts";
import { useId, useState } from "react";
import { niceScale, useSize } from "@/components/analytics/mini-chart";
import { fmtPx, steady, useTween } from "@/components/bias/vol-cone";
import { Segmented } from "@/components/ui/segmented";
import { WALL_SCOPES, type StrikeGamma, type WallScope } from "@/lib/vol/options";
import { fmtExpiry, fmtPct, levelsView, pctFrom, type LevelsView } from "@/lib/vol/levels";
import type { VolState } from "@/lib/vol/use-vol";
import { cn } from "@/lib/utils";

// ════════════════════════════════════════════════════════════════
// Options tab (Analytics, Pro).
//   Levels card: calls up and puts down at each strike, price as one line, and the
//   ranges options priced (today, this week, 30 days) underneath on the same price
//   scale. Same walls and ranges as the Terminal chart's "Options levels" indicator
//   (lib/vol/levels.ts).
//   Open interest card: calls up and puts down at each expiry, with its size and max pain underneath.
// Walls say where open interest sits, never which way dealers hedge.
// ════════════════════════════════════════════════════════════════

const CALL_C = "#2BD4D9";
const PUT_C = "#F0643C";
const BAND = "#E4E4E7";
const NUM = "var(--font-mono, ui-monospace)";
const EASE = "cubic-bezier(.22,.8,.3,1)";

/** $28.3M, $860M, $4.7B: enough digits to compare, no more. */
export function usdShort(x: number): string {
  const [v, u] = x >= 1e9 ? [x / 1e9, "B"] : x >= 1e6 ? [x / 1e6, "M"] : x >= 1e3 ? [x / 1e3, "K"] : [x, ""];
  return `$${v >= 100 || !u ? v.toFixed(0) : v.toFixed(1)}${u}`;
}

const Swatch = ({ color, o = 1, children }: { color: string; o?: number; children: React.ReactNode }) => (
  <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: color, opacity: o }} />{children}</span>
);

// ─── Levels ─────────────────────────────────────────────────────

export function OptionsLevelsCard({ vol, spot }: { vol: VolState; spot: number | null }) {
  const [scope, setScope] = useState<WallScope>("30d");
  const v = levelsView(vol, spot, scope);
  if (!v || !vol.surface || (!v.moves.length && !v.ranges.length)) return null;
  const { head, sub } = levelsRead(v, vol.coin);
  const short: Record<WallScope, string> = { near: "Next expiry", "30d": "30 days", all: "All" };
  const m30 = v.moves.find((m) => m.key === "1m");
  const ranges: PricedRange[] = [
    ...v.ranges.map((r) => ({ name: r.label, lo: r.lo, hi: r.hi })),
    ...(m30 ? [{ name: "30 days", lo: m30.lo, hi: m30.hi }] : []),
  ];
  return (
    <section data-pop="" className="xl:col-span-6 relative rounded-lg border border-border bg-tile flex flex-col min-w-0 p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className={CARD_TITLE}>{vol.coin} Options Levels</h3>
          <p className="mt-1 ds-num text-[24px] leading-[1.1] font-semibold tracking-[-0.02em] text-txt-primary">{head}</p>
          <p className="mt-1.5 ds-num text-[13px] leading-[1.45] text-txt-secondary">{sub}</p>
        </div>
        <Segmented size="sm" label="Which expiries" value={scope} onChange={setScope}
          options={(["near", "30d", "all"] as const).map((m) => ({ v: m, label: short[m], tip: WALL_SCOPES.find((o) => o.v === m)!.sub }))} />
      </div>
      <div className="mt-4" style={{ height: 356 + ranges.length * 30 }}>
        <Skyline v={v} strikes={vol.surface.strikes[scope]} ranges={ranges} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-txt-secondary">
        <Swatch color={CALL_C}>Calls</Swatch>
        <Swatch color={PUT_C}>Puts</Swatch>
        <Swatch color={BAND} o={0.6}>Range options priced (1σ, about 68%)</Swatch>
        <span className="text-txt-muted">{v.wallsWhy ? `${v.wallsWhy}.` : "Walls show where open interest sits, not which way dealers hedge."}</span>
      </div>
    </section>
  );
}

/** Headline = the two walls price sits between (price against today's range when there aren't two); under it, the day's move against what options priced. */
export function levelsRead(v: LevelsView, coin: string): { head: string; sub: string } {
  const d = v.ranges.find((r) => r.key === "1d"), w = v.ranges.find((r) => r.key === "1w");
  const parts: string[] = [];
  let range = "", day = "";
  if (d) {
    const below = v.spot < d.lo, above = v.spot > d.hi;
    const both = w && ((below && v.spot < w.lo) || (above && v.spot > w.hi));
    const which = both ? "today's and this week's range" : "today's range";
    range = below ? `fell out of ${which}` : above ? `broke above ${which}` : `is inside ${which}`;
    const mv = pctFrom(v.spot, d.anchor), times = Math.abs(Math.log(v.spot / d.anchor)) / (d.pct / 100);
    const dir = Math.abs(mv) < 0.05 ? "flat" : `${mv > 0 ? "up" : "down"} ${Math.abs(mv).toFixed(1)}%`;
    day = below || above ? `${dir} since 08:00 UTC, about ${times.toFixed(1)}× the move options priced` : `${dir} since 08:00 UTC, options priced ±${d.pct.toFixed(1)}%`;
  }
  const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
  if (v.call && v.put) {
    if (d) parts.push(`Price ${range}: ${day}.`);
    return { head: `${coin} sits between ${fmtPx(v.put.strike)} and ${fmtPx(v.call.strike)}`, sub: parts.join(" ") };
  }
  if (d) parts.push(`${cap(day)}.`);
  if (v.call) parts.push(`Call wall ${pctFrom(v.call.strike, v.spot).toFixed(1)}% above, no put wall below.`);
  else if (v.put) parts.push(`Put wall ${(-pctFrom(v.put.strike, v.spot)).toFixed(1)}% below, no call wall above.`);
  return { head: range ? `${coin} ${range}` : `${coin} at ${steady(v.spot)}`, sub: parts.join(" ") };
}

interface PricedRange { name: string; lo: number; hi: number }

/** Calls up, puts down at each strike; price is one line; priced ranges sit under the strikes on the same scale. */
function Skyline({ v, strikes, ranges }: { v: LevelsView; strikes: StrikeGamma[]; ranges: PricedRange[] }) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const [cur, setCur] = useState<number | null>(null);
  const gid = useId().replace(/:/g, "");

  // Window: every range, plus levels that aren't too far away to be worth the space.
  const near = [v.call?.strike, v.put?.strike, v.pain?.strike].filter((k): k is number => k != null && Math.abs(pctFrom(k, v.spot)) <= 20);
  const marks = [v.spot, ...ranges.flatMap((r) => [r.lo, r.hi]), ...near];
  const [lo, hi] = useTween([Math.min(...marks), Math.max(...marks)]);
  const L = 80, R = w < 700 ? 104 : 128;
  const X = (p: number) => L + ((p - lo) / (hi - lo || 1)) * Math.max(1, w - L - R);
  const inside = (p: number) => X(p) > 12 && X(p) < w - 12;

  // Rows, top to bottom: price tag, call wall name, bars, put wall name, strikes, ranges.
  const RANGE_Y = h - ranges.length * 30 + 12, AXIS_Y = RANGE_Y - 42, top = 56, bottom = AXIS_Y - 40;
  const rows = strikes.filter((s) => s.call + s.put > 0 && inside(s.strike));
  const maxC = Math.max(0, ...rows.map((r) => r.call)), maxP = Math.max(0, ...rows.map((r) => r.put));
  const k = (bottom - top) / (maxC + maxP || 1);
  const base = top + maxC * k;
  const gap = rows.reduce((m, r, i) => (i ? Math.min(m, X(r.strike) - X(rows[i - 1].strike)) : m), 60);
  const barW = Math.max(2, Math.min(26, gap * 0.62));
  const hot = cur != null ? rows.find((r) => r.strike === cur) ?? null : null;

  // Strike labels: the levels and the hovered strike first, then round prices.
  const labels: { p: number; strong: boolean }[] = [];
  const put = (p: number, strong: boolean, room: number) => { if (inside(p) && !labels.some((q) => Math.abs(X(q.p) - X(p)) < room)) labels.push({ p, strong }); };
  for (const p of [hot?.strike, v.call?.strike, v.put?.strike, v.pain?.strike]) if (p != null) put(p, true, 34);
  if (w > 0) for (const p of niceScale(lo, hi, Math.max(2, Math.floor((w - L - R) / 70))).ticks) put(p, false, 46);

  const spotX = X(v.spot);
  /** Centre for a label `half` px wide each way at price p, moved off the price line onto p's own side. */
  const clear = (p: number, half: number) => (p <= v.spot ? Math.min(X(p), spotX - half - 6) : Math.max(X(p), spotX + half + 6));
  const painMerged = v.pain && (v.pain.strike === v.put?.strike || v.pain.strike === v.call?.strike);
  const wallTag = (side: "call" | "put") => {
    const wall = v[side];
    if (!wall) return null;
    const name = side === "call" ? "Call wall" : "Put wall";
    const up = side === "call";
    if (!inside(wall.strike)) return (
      <text key={side} x={up ? w - 2 : 2} y={up ? top - 14 : bottom + 20} textAnchor={up ? "end" : "start"} fontSize={13} fontFamily={NUM} className="fill-txt-secondary">{up ? `${name} ${fmtPx(wall.strike)} →` : `← ${name} ${fmtPx(wall.strike)}`}</text>
    );
    const r = rows.find((q) => q.strike === wall.strike);
    const note = `${wall.share.toFixed(0)}% of ${side} gamma${v.pain?.strike === wall.strike ? ", also max pain" : ""}`;
    // Reads away from price, over the shorter bars; turns round when it would run off the card.
    const len = (name.length + fmtPx(wall.strike).length + 1) * 7.6 + 8 + note.length * 6.8;
    const x = up ? Math.max(X(wall.strike) - barW / 2, spotX + 8) : Math.min(X(wall.strike) + barW / 2, spotX - 8);
    const fits = up ? x + len < w : x - len > 0;
    const y = up ? base - (r?.call ?? 0) * k - 10 : base + (r?.put ?? 0) * k + 20;
    return (
      <text key={side} textAnchor={up === fits ? "start" : "end"} fontSize={13} fontFamily={NUM} opacity={hot && hot.strike !== wall.strike ? 0.5 : 1} stroke="#0D0D10" strokeWidth={5} strokeLinejoin="round" paintOrder="stroke"
        style={{ transform: `translate(${fits ? x : up ? w - 2 : 2}px,${y}px)`, transition: `transform 320ms ${EASE}, opacity 140ms` }}>
        <tspan fontWeight={600} className="fill-txt-primary">{name} {fmtPx(wall.strike)}</tspan>
        <tspan dx={8} className="fill-txt-secondary">{note}</tspan>
      </text>
    );
  };

  return (
    <div ref={ref} className="relative h-full select-none cursor-crosshair" onPointerLeave={() => setCur(null)}
      onPointerMove={(e) => {
        if (!rows.length) return;
        const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
        setCur(rows.reduce((m, q) => (Math.abs(X(q.strike) - x) < Math.abs(X(m.strike) - x) ? q : m), rows[0]).strike);
      }}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} className="block absolute inset-0" style={{ fontVariantNumeric: "tabular-nums" }}>
          <defs>
            <linearGradient id={`${gid}-c`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={CALL_C} /><stop offset="1" stopColor={CALL_C} stopOpacity={0.25} /></linearGradient>
            <linearGradient id={`${gid}-p`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={PUT_C} stopOpacity={0.25} /><stop offset="1" stopColor={PUT_C} /></linearGradient>
          </defs>

          <rect x={-(barW + 12) / 2} y={top - 6} width={barW + 12} height={AXIS_Y - top + 12} rx={6} fill="#fff" opacity={hot ? 0.05 : 0} pointerEvents="none"
            style={{ transform: `translateX(${X(hot?.strike ?? v.spot)}px)`, transition: `transform 140ms ease-out, opacity 140ms` }} />
          {!rows.length && <text x={w / 2} y={(top + bottom) / 2} textAnchor="middle" fontSize={12} className="fill-txt-muted">No gamma at these strikes for this choice.</text>}
          {rows.map((r, i) => {
            const x = X(r.strike) - barW / 2, cH = r.call * k, pH = r.put * k;
            const o = (side: "call" | "put") => (hot ? (hot.strike === r.strike ? 1 : 0.35) : v[side]?.strike === r.strike ? 1 : 0.6);
            const t = `opacity 140ms ease-out, y 320ms ${EASE}, height 320ms ${EASE}`;
            return (
              <g key={r.strike}>
                <g className="mako-grow" style={{ animationDelay: `${i * 14}ms` }}>
                  <rect x={x} width={barW} rx={Math.min(4, barW / 3)} fill={`url(#${gid}-c)`} style={{ y: base - 1 - cH, height: cH, opacity: o("call"), transition: t } as React.CSSProperties} />
                </g>
                <g className="mako-grow" style={{ transformOrigin: "50% 0", animationDelay: `${i * 14}ms` }}>
                  <rect x={x} width={barW} rx={Math.min(4, barW / 3)} fill={`url(#${gid}-p)`} style={{ y: base + 1, height: pH, opacity: o("put"), transition: t } as React.CSSProperties} />
                </g>
              </g>
            );
          })}

          {ranges.map((r, i) => {
            const y = RANGE_Y + i * 30, out = v.spot > r.hi ? "price is above" : v.spot < r.lo ? "price is below" : null;
            const val = `${steady(r.lo)} – ${steady(r.hi)}`, len = (val.length + (out ? out.length + 1 : 0)) * 6.8;
            // After the bar, or past the price line when it would run through the text.
            const after = X(r.hi) + 12, x2 = after < spotX + 10 && after + len > spotX - 6 ? spotX + 10 : after;
            return (
              <g key={r.name} fontSize={12} fontFamily={NUM} className="mako-fade" style={{ animationDelay: `${200 + i * 80}ms` }}>
                <rect x={X(r.lo)} y={y - 4} width={Math.max(2, X(r.hi) - X(r.lo))} height={8} rx={4} fill={BAND} fillOpacity={[0.9, 0.5, 0.28][i + 3 - ranges.length] ?? 0.5} />
                <text x={0} y={y + 4} fontWeight={500} className="fill-txt-secondary">{r.name}</text>
                <text x={x2} y={y + 4}>
                  <tspan fontWeight={600} className="fill-txt-primary">{val}</tspan>
                  {out && x2 + len < w && <tspan dx={8} className="fill-txt-secondary">{out}</tspan>}
                </text>
              </g>
            );
          })}

          <line x1={spotX} x2={spotX} y1={22} y2={h - 6} stroke="#F4F4F5" strokeWidth={1.5} />
          {labels.map(({ p, strong }) => (
            <text key={p} x={clear(p, fmtPx(p).length * 3.6)} y={AXIS_Y + 4} textAnchor="middle" fontSize={12} fontFamily={NUM} fontWeight={strong ? 600 : 400} stroke="#0D0D10" strokeWidth={5} strokeLinejoin="round" paintOrder="stroke" className={strong ? "fill-txt-primary" : "fill-txt-muted"}>{fmtPx(p)}</text>
          ))}
          {v.pain && !painMerged && inside(v.pain.strike) && (
            <text x={clear(v.pain.strike, 41)} y={AXIS_Y + 19} textAnchor="middle" fontSize={11} fontFamily={NUM} stroke="#0D0D10" strokeWidth={5} strokeLinejoin="round" paintOrder="stroke" className="fill-txt-secondary">Max pain, {fmtExpiry(v.pain.expiry)}</text>
          )}
          {wallTag("call")}
          {wallTag("put")}

          <rect x={spotX - 28} y={0} width={56} height={22} rx={6} fill="#F4F4F5" />
          <text x={spotX} y={15} textAnchor="middle" fontSize={12} fontWeight={600} fontFamily={NUM} fill="#0D0D10">{steady(v.spot)}</text>
          <text x={w - 2} y={15} textAnchor="end" fontSize={12} fontFamily={NUM} className={hot ? "fill-txt-primary" : "fill-txt-muted"}>
            {hot ? `${fmtPx(hot.strike)} (${fmtPct(pctFrom(hot.strike, v.spot))}): calls ${usdShort(hot.call)}, puts ${usdShort(hot.put)}` : "Gamma, $ per 1% move"}
          </text>
        </svg>
      )}
    </div>
  );
}

// ─── Open interest by expiry ────────────────────────────────────

export interface ExpiryOi { expiry: number; days: number; call: number; put: number; pain: number | null }

const daysLeft = (d: number) => (d < 1 ? `${Math.max(1, Math.round(d * 24))} hours` : `${Math.round(d)} ${Math.round(d) === 1 ? "day" : "days"}`);

/** Headline = the dates that hold most of it; under it, how much, how soon, and which side it leans to. */
export function oiExpiryRead(rows: ExpiryOi[], spot: number): { head: string; sub: string } {
  const size = (r: ExpiryOi) => r.call + r.put;
  const tot = rows.reduce((a, r) => a + size(r), 0);
  if (!(tot > 0)) return { head: "", sub: "" };
  const top = rows.slice().sort((a, b) => size(b) - size(a));
  const share = (r: ExpiryOi) => (size(r) / tot) * 100;
  const lean = (r: ExpiryOi) => { const c = (r.call / size(r)) * 100; return c >= 55 ? "leans to calls" : c <= 45 ? "leans to puts" : "is split evenly"; };
  const pick = share(top[0]) > 50 || !top[1] ? [top[0]] : share(top[0]) + share(top[1]) > 50 ? [top[0], top[1]].sort((p, q) => p.expiry - q.expiry) : [top[0]];
  const both = pick.reduce((a, r) => a + share(r), 0);
  const names = pick.map((r) => fmtExpiry(r.expiry)).join(" and ");
  const head = both > 50 ? `Over half expires on ${names}` : `Biggest expiry is ${names}, ${both.toFixed(0)}% of it`;
  const each = pick.map((r) => `${usdShort(size(r) * spot)} in ${daysLeft(r.days)}`);
  const sub = pick.length === 1 ? `${each[0]}; it ${lean(pick[0])}.`
    : lean(pick[0]) === lean(pick[1]) ? `${each.join(" and ")}. Each ${lean(pick[0])}.`
    : `${pick.map((r, i) => `${each[i]} ${lean(r).replace("leans", "leaning").replace("is split", "split")}`).join(", ")}.`;
  return { head, sub };
}

export function OiExpiryCard({ coin, rows: all, spot, thin, className }: { coin: string; rows: ExpiryOi[]; spot: number; thin?: boolean; className?: string }) {
  const tot = all.reduce((a, r) => a + r.call + r.put, 0);
  // Expiries under 1% would only be empty columns; they're counted in a note instead.
  const rows = all.filter((r) => r.call + r.put >= tot * 0.01);
  if (!(tot > 0) || !rows.length) return null;
  const small = all.filter((r) => r.call + r.put > 0).length - rows.length;
  const { head, sub } = oiExpiryRead(rows, spot);
  return (
    <section data-pop="" className={cn("relative rounded-lg border border-border bg-tile flex flex-col min-w-0 p-4", className)}>
      <h3 className={CARD_TITLE}>{coin} Open Interest by Expiry</h3>
      <p className="mt-1 ds-num text-[24px] leading-[1.1] font-semibold tracking-[-0.02em] text-txt-primary">{head}</p>
      <p className="mt-1.5 ds-num text-[13px] leading-[1.45] text-txt-secondary">{sub}</p>
      <div className="mt-4" style={{ height: thin ? 320 : 346 }}><ExpirySkyline rows={rows} tot={tot} spot={spot} pain={!thin} /></div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-txt-secondary">
        <Swatch color={CALL_C}>Calls</Swatch>
        <Swatch color={PUT_C}>Puts</Swatch>
        <span className="text-txt-muted">{thin ? "" : "Max pain: the strike where that expiry's options pay holders the least."}{small > 0 ? ` ${small} ${small === 1 ? "expiry" : "expiries"} under 1% not shown.` : ""}</span>
      </div>
    </section>
  );
}

/** The strike chart's twin: one column per expiry, calls up and puts down, facts lined up underneath. */
function ExpirySkyline({ rows, tot, spot, pain }: { rows: ExpiryOi[]; tot: number; spot: number; pain: boolean }) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const [cur, setCur] = useState<number | null>(null);
  const gid = useId().replace(/:/g, "");
  const L = 88, step = Math.max(1, (w - L) / rows.length), X = (i: number) => L + step * (i + 0.5);
  const lines = pain ? 3 : 2, FACT = h - lines * 26 + 14, DATE = FACT - 26, top = 38, bottom = DATE - 46;
  const maxC = Math.max(...rows.map((r) => r.call)), maxP = Math.max(...rows.map((r) => r.put));
  const k = (bottom - top) / (maxC + maxP || 1), base = top + maxC * k;
  const barW = Math.min(44, step * 0.5);
  const hot = cur != null && cur < rows.length ? cur : null;
  const tight = step < 88;
  const text = (i: number, y: number, s: string, cls: string, weight = 400, size = 12) => (
    <text key={`${i}-${y}`} x={X(i)} y={y} textAnchor="middle" fontSize={size} fontWeight={weight} fontFamily={NUM} className={cls}>{s}</text>
  );
  return (
    <div ref={ref} className="relative h-full select-none cursor-crosshair" onPointerLeave={() => setCur(null)}
      onPointerMove={(e) => {
        const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
        setCur(Math.min(rows.length - 1, Math.max(0, Math.floor((x - L) / step))));
      }}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} className="block absolute inset-0" style={{ fontVariantNumeric: "tabular-nums" }}>
          <defs>
            <linearGradient id={`${gid}-c`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={CALL_C} /><stop offset="1" stopColor={CALL_C} stopOpacity={0.25} /></linearGradient>
            <linearGradient id={`${gid}-p`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={PUT_C} stopOpacity={0.25} /><stop offset="1" stopColor={PUT_C} /></linearGradient>
          </defs>
          <rect x={-(step - 8) / 2} y={18} width={Math.max(0, step - 8)} height={h - 18} rx={6} fill="#fff" opacity={hot != null ? 0.05 : 0} pointerEvents="none"
            style={{ transform: `translateX(${X(hot ?? 0)}px)`, transition: "transform 140ms ease-out, opacity 140ms" }} />
          {rows.map((r, i) => {
            const t = r.call + r.put, share = (t / tot) * 100, big = share >= 20, on = hot === i;
            const o = hot != null ? (on ? 1 : 0.35) : big ? 1 : 0.6, x = X(i) - barW / 2;
            const strong = on || (big && hot == null) ? "fill-txt-primary" : "fill-txt-secondary";
            const tip = on || share >= 8;
            return (
              <g key={r.expiry}>
                <g opacity={o} style={{ transition: "opacity 140ms ease-out" }}>
                  <g className="mako-grow" style={{ animationDelay: `${i * 30}ms` }}><rect x={x} y={base - 1 - r.call * k} width={barW} height={r.call * k} rx={4} fill={`url(#${gid}-c)`} /></g>
                  <g className="mako-grow" style={{ transformOrigin: "50% 0", animationDelay: `${i * 30}ms` }}><rect x={x} y={base + 1} width={barW} height={r.put * k} rx={4} fill={`url(#${gid}-p)`} /></g>
                </g>
                {tip && text(i, base - r.call * k - 9, usdShort(r.call * spot), strong, big || on ? 600 : 400)}
                {tip && text(i, base + r.put * k + 18, usdShort(r.put * spot), strong, big || on ? 600 : 400)}
                {text(i, DATE, fmtExpiry(r.expiry), strong, 600, 13)}
                {text(i, FACT, daysLeft(r.days), "fill-txt-secondary")}
                {text(i, FACT + 26, tight ? usdShort(t * spot) : `${usdShort(t * spot)} · ${share.toFixed(0)}%`, strong, big || on ? 600 : 400)}
                {pain && text(i, FACT + 52, r.pain == null ? "–" : tight ? fmtPx(r.pain) : `${fmtPx(r.pain)} (${fmtPct(pctFrom(r.pain, spot))})`, strong)}
              </g>
            );
          })}
          {["Time left", "Total", ...(pain ? ["Max pain"] : [])].map((n, i) => (
            <text key={n} x={0} y={FACT + i * 26} fontSize={12} fontWeight={500} className="fill-txt-secondary">{n}</text>
          ))}
        </svg>
      )}
    </div>
  );
}
