"use client";
import { CARD_HEAD, CARD_TITLE } from "@/components/analytics/charts";
import { useId, useState } from "react";
import { flushSync } from "react-dom";
import { ChartCursor } from "@/components/ui/chart-cursor";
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
//   Open interest card: what is still open after each expiry, calls up and puts down, stepping down over time.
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
          <p className={CARD_HEAD}>{head}</p>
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

/** Cursor position for a chart that lights up around it. `x` is where the cursor is right now, never eased,
 *  so nothing trails behind; only arriving and leaving fade (`on` runs 0 to 1). */
function useCursorLight() {
  const [x, setX] = useState<number | null>(null);
  const [last, setLast] = useState(0);
  const [on] = useTween([x == null ? 0 : 1], 180);
  return {
    x: x ?? last, on,
    move: (e: React.PointerEvent<HTMLDivElement>) => { const v = e.clientX - e.currentTarget.getBoundingClientRect().left; flushSync(() => { setX(v); setLast(v); }); }, // same frame as the mouse; React would otherwise draw it one later
    leave: () => setX(null),
  };
}
/** 1 under the cursor, easing to 0 at `reach` px away: neighbours hand over gradually instead of switching. */
const glow = (d: number, reach: number) => { const t = Math.min(1, Math.max(0, (1 - Math.abs(d) / reach) * 1.35)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

interface PricedRange { name: string; lo: number; hi: number }

/** Calls up, puts down at each strike; price is one line; priced ranges sit under the strikes on the same scale. */
function Skyline({ v, strikes, ranges }: { v: LevelsView; strikes: StrikeGamma[]; ranges: PricedRange[] }) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const { x: cx, on, move, leave } = useCursorLight();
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
  const hot = on > 0 && rows.length ? rows.reduce((m, r) => (Math.abs(X(r.strike) - cx) < Math.abs(X(m.strike) - cx) ? r : m), rows[0]) : null;
  const near01 = (p: number) => glow(X(p) - cx, Math.max(44, gap * 1.6));
  const lit = (p: number, rest: number) => mix(rest, mix(0.32, 1, near01(p)), on);
  const curX = Math.min(Math.max(cx, 24), w - 24), curP = lo + ((curX - L) / Math.max(1, w - L - R)) * (hi - lo);

  // Strike labels: the levels first, then round prices.
  const labels: { p: number; strong: boolean }[] = [];
  const put = (p: number, strong: boolean, room: number) => { if (inside(p) && !labels.some((q) => Math.abs(X(q.p) - X(p)) < room)) labels.push({ p, strong }); };
  for (const p of [v.call?.strike, v.put?.strike, v.pain?.strike]) if (p != null) put(p, true, 34);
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
      <text key={side} textAnchor={up === fits ? "start" : "end"} fontSize={13} fontFamily={NUM} opacity={mix(1, mix(0.55, 1, near01(wall.strike)), on)} stroke="#0D0D10" strokeWidth={5} strokeLinejoin="round" paintOrder="stroke"
        style={{ transform: `translate(${fits ? x : up ? w - 2 : 2}px,${y}px)`, transition: `transform 320ms ${EASE}` }}>
        <tspan fontWeight={600} className="fill-txt-primary">{name} {fmtPx(wall.strike)}</tspan>
        <tspan dx={8} className="fill-txt-secondary">{note}</tspan>
      </text>
    );
  };

  return (
    <div ref={ref} className="relative h-full select-none cursor-crosshair" onPointerLeave={leave} onPointerMove={move}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} className="block absolute inset-0" style={{ fontVariantNumeric: "tabular-nums" }}>
          <defs>
            <linearGradient id={`${gid}-c`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={CALL_C} /><stop offset="1" stopColor={CALL_C} stopOpacity={0.25} /></linearGradient>
            <linearGradient id={`${gid}-p`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={PUT_C} stopOpacity={0.25} /><stop offset="1" stopColor={PUT_C} /></linearGradient>
          </defs>

          {!rows.length && <text x={w / 2} y={(top + bottom) / 2} textAnchor="middle" fontSize={12} className="fill-txt-muted">No gamma at these strikes for this choice.</text>}
          {rows.map((r, i) => {
            const x = X(r.strike) - barW / 2, cH = r.call * k, pH = r.put * k;
            const o = (side: "call" | "put") => lit(r.strike, v[side]?.strike === r.strike ? 1 : 0.6);
            const t = `y 320ms ${EASE}, height 320ms ${EASE}`;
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
            <text key={p} opacity={1 - on * Math.min(1, 3 * glow(X(p) - curX, 64))} x={clear(p, fmtPx(p).length * 3.6)} y={AXIS_Y + 4} textAnchor="middle" fontSize={12} fontFamily={NUM} fontWeight={strong ? 600 : 400} stroke="#0D0D10" strokeWidth={5} strokeLinejoin="round" paintOrder="stroke" className={strong ? "fill-txt-primary" : "fill-txt-muted"}>{fmtPx(p)}</text>
          ))}
          {v.pain && !painMerged && inside(v.pain.strike) && (
            <text x={clear(v.pain.strike, 41)} y={AXIS_Y + 19} textAnchor="middle" fontSize={11} fontFamily={NUM} stroke="#0D0D10" strokeWidth={5} strokeLinejoin="round" paintOrder="stroke" className="fill-txt-secondary">Max pain, {fmtExpiry(v.pain.expiry)}</text>
          )}
          {on > 0 && (
            <g opacity={on} pointerEvents="none">
              <line x1={curX} x2={curX} y1={top - 8} y2={h - 6} stroke="rgba(255,255,255,0.35)" />
              <rect x={curX - 25} y={AXIS_Y - 10} width={50} height={20} rx={6} fill="#2A2A30" />
              <text x={curX} y={AXIS_Y + 4} textAnchor="middle" fontSize={12} fontWeight={600} fontFamily={NUM} className="fill-txt-primary">{steady(curP)}</text>
            </g>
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
      <ChartCursor />
    </div>
  );
}

// ─── Open interest by expiry ────────────────────────────────────

export interface ExpiryOi { expiry: number; days: number; call: number; put: number; pain: number | null }

const daysLeft = (d: number) => (d < 1 ? `${Math.max(1, Math.round(d * 24))} hours` : `${Math.round(d)} ${Math.round(d) === 1 ? "day" : "days"}`);

/** Headline = the next big date and what goes with it; under it, how that compares with the biggest one. */
export function oiExpiryRead(rows: ExpiryOi[], spot: number): { head: string; sub: string } {
  const size = (r: ExpiryOi) => r.call + r.put;
  const tot = rows.reduce((a, r) => a + size(r), 0);
  if (!(tot > 0)) return { head: "", sub: "" };
  const top = rows.reduce((m, r) => (size(r) > size(m) ? r : m), rows[0]);
  const next = rows.find((r) => size(r) / tot >= 0.2) ?? top;
  const usd = (r: ExpiryOi) => usdShort(size(r) * spot);
  const head = `${usd(next)} drops off on ${fmtExpiry(next.expiry)}`;
  const more = next === top ? `That's the biggest step: ${((size(top) / tot) * 100).toFixed(0)}% of everything open, in ${daysLeft(top.days)}.` : `The biggest step comes on ${fmtExpiry(top.expiry)}, when ${usd(top)} goes.`;
  return { head, sub: `${more} The shape is what's left after each expiry if nothing new is opened.` };
}

export function OiExpiryCard({ coin, rows: all, spot, thin, className }: { coin: string; rows: ExpiryOi[]; spot: number; thin?: boolean; className?: string }) {
  const open = all.filter((r) => r.call + r.put > 0);
  const tot = open.reduce((a, r) => a + r.call + r.put, 0);
  // A far-off expiry with under 1% would stretch the chart for nothing.
  let last = open.length - 1;
  while (last > 0 && open[last].call + open[last].put < tot * 0.01) last--;
  const rows = open.slice(0, last + 1), cut = open.length - rows.length;
  if (!rows.length) return null;
  const { head, sub } = oiExpiryRead(rows, spot);
  return (
    <section data-pop="" className={cn("relative rounded-lg border border-border bg-tile flex flex-col min-w-0 p-4", className)}>
      <h3 className={CARD_TITLE}>{coin} Open Interest by Expiry</h3>
      <p className={CARD_HEAD}>{head}</p>
      <p className="mt-1.5 ds-num text-[13px] leading-[1.45] text-txt-secondary">{sub}</p>
      <div className="mt-4" style={{ height: thin ? 390 : 412 }}><Runoff rows={rows} spot={spot} pain={!thin} /></div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-txt-secondary">
        <Swatch color={CALL_C}>Calls</Swatch>
        <Swatch color={PUT_C}>Puts</Swatch>
        <span className="text-txt-muted">Early dates are spread out so you can read them.{thin ? "" : " Max pain: the strike where that expiry's options pay holders the least."}{cut > 0 ? ` ${cut} later ${cut === 1 ? "expiry" : "expiries"} under 1% not shown.` : ""}</span>
      </div>
    </section>
  );
}

/** Open interest still standing over time: calls above the middle, puts below, one step down per expiry.
 *  The cursor is a moment in time: everything before it has expired and goes dark. */
function Runoff({ rows, spot, pain }: { rows: ExpiryOi[]; spot: number; pain: boolean }) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const { x: cx, on, move, leave } = useCursorLight();
  const gid = useId().replace(/:/g, "");
  const L = 72, R = 36, far = rows[rows.length - 1].days;
  // √time, so the crowded first weeks get room.
  const X = (d: number) => L + Math.max(1, w - L - R) * Math.sqrt(Math.max(0, d) / far);
  const lines = pain ? 3 : 2, FACT = h - lines * 21 + 12, top = 26, bottom = FACT - 34;
  const callTot = rows.reduce((a, r) => a + r.call, 0), putTot = rows.reduce((a, r) => a + r.put, 0), tot = callTot + putTot;
  const k = (bottom - top) / tot, base = top + callTot * k;

  const steps = rows.map((r, i) => {
    const gone = rows.slice(0, i);
    const call = callTot - gone.reduce((a, q) => a + q.call, 0), put = putTot - gone.reduce((a, q) => a + q.put, 0);
    return { r, x0: i ? X(rows[i - 1].days) : L, x1: X(r.days), call, put, share: ((r.call + r.put) / tot) * 100 };
  });
  const edge = (side: "call" | "put") => steps.map((s) => { const y = side === "call" ? base - 1 - s.call * k : base + 1 + s.put * k; return `${s.x0.toFixed(1)},${y.toFixed(1)}L${s.x1.toFixed(1)},${y.toFixed(1)}`; }).join("L");
  const area = (side: "call" | "put") => { const y = side === "call" ? base - 1 : base + 1; return `M${L},${y}L${edge(side)}L${steps[steps.length - 1].x1.toFixed(1)},${y}Z`; };
  const end = steps[steps.length - 1].x1;

  // Dates under the chart: biggest first, none closer than its text needs.
  const named: typeof steps = [];
  for (const s of steps.slice().sort((a, b) => b.share - a.share)) if (s.share >= 1 && !named.some((q) => Math.abs(q.x1 - s.x1) < 62)) named.push(s);

  // The cursor as a moment in time.
  const x = Math.min(Math.max(cx, L), end);
  const t = far * Math.pow((x - L) / Math.max(1, w - L - R), 2);
  const at = steps.find((s) => s.r.days > t) ?? steps[steps.length - 1];
  const nowMs = rows[0].expiry - rows[0].days * 86_400_000;
  const chip = fmtExpiry(nowMs + t * 86_400_000);
  const flip = x > w - 90;
  const shape = (
    <>
      <path d={area("call")} fill={`url(#${gid}-c)`} />
      <path d={area("put")} fill={`url(#${gid}-p)`} />
      <path d={`M${edge("call")}`} fill="none" stroke={CALL_C} strokeWidth={2} strokeLinejoin="round" />
      <path d={`M${edge("put")}`} fill="none" stroke={PUT_C} strokeWidth={2} strokeLinejoin="round" />
      {steps.filter((s) => s.share >= 20).map((s) => (
        <g key={s.r.expiry}>
          <rect x={s.x1 - 2} y={base - 1 - s.call * k - 1} width={4} height={s.r.call * k + 2} rx={2} fill={CALL_C} />
          <rect x={s.x1 - 2} y={base + 1 + (s.put - s.r.put) * k - 1} width={4} height={s.r.put * k + 2} rx={2} fill={PUT_C} />
        </g>
      ))}
    </>
  );
  const value = (y: number, s: string) => (
    <text x={x + (flip ? -10 : 10)} y={y} textAnchor={flip ? "end" : "start"} fontSize={13} fontWeight={600} fontFamily={NUM} className="fill-txt-primary" stroke="#0D0D10" strokeWidth={4} strokeLinejoin="round" paintOrder="stroke">{s}</text>
  );
  const fact = (s: (typeof steps)[number], i: number, txt: string, strong: boolean, bold = false) => (
    <text key={i} x={s.x1} y={FACT + i * 21} textAnchor="middle" fontSize={i ? 12 : 13} fontWeight={bold ? 600 : 400} fontFamily={NUM} className={strong ? "fill-txt-primary" : "fill-txt-secondary"}
      opacity={i ? 1 : 1 - on * Math.min(1, 3 * glow(s.x1 - x, 62))}>{txt}</text>
  );

  return (
    <div ref={ref} className="relative h-full select-none cursor-crosshair" onPointerLeave={leave} onPointerMove={move}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} className="block absolute inset-0" style={{ fontVariantNumeric: "tabular-nums" }}>
          <defs>
            <linearGradient id={`${gid}-c`} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={top} y2={base}><stop offset="0" stopColor={CALL_C} stopOpacity={0.62} /><stop offset="1" stopColor={CALL_C} stopOpacity={0.12} /></linearGradient>
            <linearGradient id={`${gid}-p`} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={base} y2={bottom}><stop offset="0" stopColor={PUT_C} stopOpacity={0.12} /><stop offset="1" stopColor={PUT_C} stopOpacity={0.62} /></linearGradient>
            <clipPath id={`${gid}-l`}><rect x={0} y={0} width={x} height={h} /></clipPath>
            <clipPath id={`${gid}-r`}><rect x={x} y={0} width={Math.max(0, w - x)} height={h} /></clipPath>
          </defs>
          <g className="mako-reveal">
            {on > 0 ? <><g clipPath={`url(#${gid}-l)`} opacity={mix(1, 0.28, on)}>{shape}</g><g clipPath={`url(#${gid}-r)`}>{shape}</g></> : shape}
          </g>
          {steps.filter((s) => s.share >= 20).map((s) => {
            // The last expiry has no room to its right: its label sits on top of the shape instead.
            const flush = s.x1 + 118 > w;
            const was = base - s.call * k, is = base - (s.call - s.r.call) * k;
            return <g key={s.r.expiry} opacity={1 - on * Math.min(1, 3 * glow(s.x1 + (flush ? -50 : 56) - x, 120))}><text x={flush ? s.x1 : s.x1 + 12} textAnchor={flush ? "end" : "start"} y={flush ? was - 10 : Math.min(was + 14, is - 8)} fontSize={13} fontWeight={600} fontFamily={NUM} className="mako-fade fill-txt-primary" style={{ animationDelay: "500ms" }}>{usdShort((s.r.call + s.r.put) * spot)} expires</text></g>;
          })}
          {["Expiry", "Size", ...(pain ? ["Max pain"] : [])].map((n, i) => <text key={n} x={0} y={FACT + i * 21} fontSize={12} fontWeight={500} className="fill-txt-secondary">{n}</text>)}
          {named.map((s) => {
            const big = s.share >= 20;
            return (
              <g key={s.r.expiry}>
                {fact(s, 0, fmtExpiry(s.r.expiry), big, true)}
                {fact(s, 1, usdShort((s.r.call + s.r.put) * spot), big, big)}
                {pain && fact(s, 2, s.r.pain == null ? "–" : fmtPx(s.r.pain), big)}
              </g>
            );
          })}
          {on > 0 && (
            <g opacity={on} pointerEvents="none">
              <line x1={x} x2={x} y1={top - 4} y2={FACT - 14} stroke="rgba(255,255,255,0.4)" />
              {[base - 1 - at.call * k, base + 1 + at.put * k].map((y, i) => <circle key={i} cx={x} cy={y} r={4.5} fill={i ? PUT_C : CALL_C} stroke="#0D0D10" strokeWidth={2} />)}
              {value(Math.max(top - 8, base - at.call * k - 10), usdShort(at.call * spot))}
              {value(base + at.put * k + 20, usdShort(at.put * spot))}
              <rect x={x - 28} y={FACT - 14} width={56} height={20} rx={6} fill="#2A2A30" />
              <text x={x} y={FACT} textAnchor="middle" fontSize={12} fontWeight={600} fontFamily={NUM} className="fill-txt-primary">{chip}</text>
              <text x={w - 2} y={11} textAnchor="end" fontSize={12} fontFamily={NUM} className="fill-txt-primary">{usdShort((at.call + at.put) * spot)} still open, {(((at.call + at.put) / tot) * 100).toFixed(0)}% of today&apos;s. Next off: {usdShort((at.r.call + at.r.put) * spot)} on {fmtExpiry(at.r.expiry)}</text>
            </g>
          )}
        </svg>
      )}
      <ChartCursor />
    </div>
  );
}
