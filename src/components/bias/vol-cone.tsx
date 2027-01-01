"use client";
import { CARD_HEAD, CARD_TITLE } from "@/components/analytics/charts";
import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ChartCursor } from "@/components/ui/chart-cursor";
import { niceScale, useSize } from "@/components/analytics/mini-chart";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";

// ════════════════════════════════════════════════════════════════
// Expected range: recent price, then a band opening out from now showing
// the ±1σ (and fainter ±2σ) range priced by each expiry.
//   options coins → ATM IV per listed expiry (total variance interpolated);
//   everyone else → 30-day realised vol at fixed horizons (labelled as such).
// Log-normal: spot · e^(±σ√T), so the up and down moves differ and are shown
// separately. 1σ ≈ 68% odds of finishing inside, 2σ ≈ 95%; not a target.
// Past and future share one time scale, so slopes can be compared.
// ════════════════════════════════════════════════════════════════

export interface ConeNode { days: number; expiry: number; sigma: number /* annual, decimal */; label: string }

const DAY = 86_400_000;
const H4 = DAY / 6;
/** Neutral silver: price is the bright line, the range sits behind it, and neither is near the call and put colours. */
const BAND = "#E4E4E7";
const fmtDate = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
/** Same as fmtPx but keeps its decimals, so numbers don't change width while you move along the chart. */
export const steady = (v: number) => (v >= 10000 ? `${(v / 1000).toFixed(1)}k` : v >= 1 && v < 100 ? v.toFixed(2) : fmtPx(v));

export function fmtPx(v: number): string {
  if (v >= 10000) return `${+(v / 1000).toFixed(1)}k`;
  if (v >= 100) return v.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (v >= 1) return v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return String(+v.toPrecision(3));
}

/** ±1σ half-width (as a log move) at `days` from now: total variance interpolated between nodes. */
export function coneSigma(nodes: ConeNode[], days: number): number {
  if (days <= 0 || !nodes.length) return 0;
  const tv = (n: ConeNode) => n.sigma * n.sigma * (n.days / 365);
  const first = nodes[0];
  if (days <= first.days) return Math.sqrt(tv(first) * (days / first.days));
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1], b = nodes[i];
    if (days <= b.days) {
      const w = (days - a.days) / (b.days - a.days);
      return Math.sqrt(tv(a) * (1 - w) + tv(b) * w);
    }
  }
  const last = nodes[nodes.length - 1];
  return last.sigma * Math.sqrt(days / 365);
}

/** The switch: how far ahead to look, and how many past days sit beside it. */
const HORIZONS = [{ v: "7D", days: 7, past: 5 }, { v: "30D", days: 30, past: 18 }, { v: "90D", days: 90, past: 30 }] as const;
type Horizon = (typeof HORIZONS)[number]["v"];

/** Each horizon ends at the expiry nearest to it; one that would repeat a shorter one is dropped. */
export function coneHorizons(nodes: ConeNode[]): { v: Horizon; past: number; node: ConeNode }[] {
  const out: { v: Horizon; past: number; node: ConeNode }[] = [];
  for (const h of HORIZONS) {
    const node = nodes.reduce((b, n) => (Math.abs(n.days - h.days) < Math.abs(b.days - h.days) ? n : b), nodes[0]);
    if (node && !out.some((o) => o.node === node)) out.push({ v: h.v, past: h.past, node });
  }
  return out;
}

/** Up to `max` dates for the strip: drops the ones closest to the date before them, never a horizon's end. */
export function coneDates(nodes: ConeNode[], keep: ConeNode[], max = 6): ConeNode[] {
  const rows = nodes.slice();
  while (rows.length > max) {
    let at = -1, best = Infinity;
    for (let i = 1; i < rows.length; i++) {
      if (keep.includes(rows[i])) continue;
      const r = rows[i].days / rows[i - 1].days;
      if (r < best) { best = r; at = i; }
    }
    if (at < 0) break;
    rows.splice(at, 1);
  }
  return rows;
}

/** Eases a set of numbers to their new values, so switching horizon zooms instead of jumping. */
export function useTween(target: number[], ms = 420): number[] {
  const [v, setV] = useState(target);
  const cur = useRef(target);
  const key = target.join("|");
  useEffect(() => {
    const from = cur.current, to = key.split("|").map(Number);
    if (from.every((x, i) => x === to[i])) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = still ? 1 : Math.min(1, Math.max(0, (t - t0) / ms));
      const e = 1 - Math.pow(1 - p, 3);
      cur.current = p === 1 ? to : to.map((x, i) => from[i] + (x - from[i]) * e);
      setV(cur.current);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [key, ms]);
  return v;
}

const signed = (m: number) => `${m >= 0 ? "+" : "−"}${Math.abs((Math.exp(m) - 1) * 100).toFixed(1)}%`;

/** Where the reader is: days from now (negative = past). `glide` = picked from the strip, so the marker slides there. */
interface Cursor { d: number; glide?: boolean }

export function ExpectedRangeCard({ coin, price, spot, nodes, now, source = "options", className }: {
  coin: string; price: { t: number; c: number }[]; spot: number; nodes: ConeNode[]; now: number; source?: "options" | "realised"; className?: string;
}) {
  const horizons = coneHorizons(nodes);
  const [pick, setPick] = useState<Horizon>("30D");
  const [cur, setCur] = useState<Cursor | null>(null);
  if (!horizons.length || price.length < 2) return null;
  const hz = horizons.find((h) => h.v === pick) ?? horizons[horizons.length - 1];
  const end = hz.node;
  // The headline follows the cursor into the future, any date; between expiries the range is interpolated.
  const d = cur && cur.d > 0 && cur.d <= end.days ? cur.d : end.days;
  const at = nodes.find((n) => n.days === d) ?? null;
  const s = coneSigma(nodes, d);
  const n = Math.max(1, Math.round(d));
  const when = source === "options" ? `by ${at ? at.label : fmtDate(now + d * DAY)}` : `over ${n} day${n === 1 ? "" : "s"}`;
  const dates = coneDates(nodes, horizons.map((h) => h.node));
  return (
    <section data-pop="" className={cn("relative rounded-lg border border-border bg-tile flex flex-col min-w-0 p-4", className)}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className={CARD_TITLE}>{coin} Expected Range</h3>
          <p className={CARD_HEAD}>{steady(spot * Math.exp(-s))} to {steady(spot * Math.exp(s))} {when}</p>
          <p className="mt-1.5 ds-num text-[13px] leading-[1.45] text-txt-secondary">
            {source === "options"
              ? `Options price about a 68% chance of finishing inside: ${signed(s)} or ${signed(-s)} from ${steady(spot)}.`
              : `If ${coin} keeps moving at its 30-day pace, about 68% of outcomes land inside. It has no options, so this is past movement, not a market price.`}
          </p>
        </div>
        {horizons.length > 1 && <Segmented size="sm" label="How far ahead" value={hz.v} onChange={(v) => { setPick(v); setCur(null); }} options={horizons.map((h) => ({ v: h.v, label: h.v }))} />}
      </div>
      <div className="mt-4 h-[320px]">
        <Cone price={price} spot={spot} nodes={nodes} now={now} end={end} past={hz.past} cur={cur && cur.d <= end.days ? cur : null} setCur={setCur} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-txt-secondary">
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: BAND, opacity: 0.5 }} />1σ, about 68%</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: BAND, opacity: 0.18 }} />2σ, about 95%</span>
        <span className="text-txt-muted">{source === "options" ? "From each expiry's at-the-money implied vol" : "From 30-day realised vol"}</span>
      </div>
      <div className="mt-3 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-[repeat(var(--n),minmax(0,1fr))] gap-2" style={{ "--n": dates.length } as React.CSSProperties}>
        {dates.map((k) => {
          const m = coneSigma(nodes, k.days), on = k === at;
          const home = horizons.find((h) => h.node.days >= k.days) ?? horizons[horizons.length - 1];
          return (
            <button key={k.expiry} type="button" aria-pressed={on}
              onMouseEnter={() => setCur({ d: k.days, glide: true })} onMouseLeave={() => setCur(null)} onFocus={() => setCur({ d: k.days, glide: true })} onBlur={() => setCur(null)}
              onClick={() => { setPick(home.v); setCur({ d: k.days, glide: true }); }}
              className={cn("rounded-lg px-3 py-2.5 text-left min-w-0 transition-colors duration-200", on ? "bg-white/[0.09]" : "bg-white/[0.03] hover:bg-white/[0.06]")}>
              <span className="block text-[12px] leading-4 font-medium text-txt-secondary">{k.label}</span>
              <span className="mt-1 block ds-num text-[15px] leading-5 font-semibold text-txt-primary whitespace-nowrap">{steady(spot * Math.exp(-m))} – {steady(spot * Math.exp(m))}</span>
              <span className="mt-0.5 block ds-num text-[12px] leading-4 text-txt-muted whitespace-nowrap">{signed(m)} / {signed(-m)}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Cone({ price, spot, nodes, now, end, past, cur, setCur }: {
  price: { t: number; c: number }[]; spot: number; nodes: ConeNode[]; now: number; end: ConeNode; past: number; cur: Cursor | null; setCur: (c: Cursor | null) => void;
}) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const gid = useId().replace(/:/g, "");
  // Price path in days from now: each 4h close at the moment it closed, ending at the live price.
  const pts = [...price.map((p) => ({ d: (p.t + H4 - now) / DAY, c: p.c })).filter((p) => p.d < 0), { d: 0, c: spot }];
  const back = Math.min(past, -pts[0].d);
  const endS = coneSigma(nodes, end.days);
  const seen = pts.filter((p) => p.d >= -back).map((p) => p.c);
  const ys = niceScale(Math.min(...seen, spot * Math.exp(-2 * endS)), Math.max(...seen, spot * Math.exp(2 * endS)));
  const [vBack, vFwd, yLo, yHi] = useTween([back, end.days, ys.lo, ys.hi]);
  const zooming = vFwd !== end.days || vBack !== back;

  const L = 46, R = 124, T = 8, B = 24;
  const pw = Math.max(1, w - L - R), ph = Math.max(1, h - T - B);
  const perDay = pw / (vBack + vFwd); // one scale for past and future
  const nowX = L + vBack * perDay;
  const X = (d: number) => nowX + d * perDay;
  const Y = (v: number) => T + ph - ((v - yLo) / (yHi - yLo)) * ph;

  // Band edges, dense near now so the opening curve is smooth.
  const edge = (k: number) => Array.from({ length: 91 }, (_, i) => {
    const d = vFwd * Math.pow(i / 90, 2);
    return `${X(d).toFixed(1)},${Y(spot * Math.exp(k * coneSigma(nodes, d))).toFixed(1)}`;
  });
  const band = (k: number) => `M${edge(k).join("L")}L${edge(-k).reverse().join("L")}Z`;
  const line = `M${pts.filter((p) => p.d >= -vBack).map((p) => `${X(p.d).toFixed(1)},${Y(p.c).toFixed(1)}`).join("L")}`;
  const shown = nodes.filter((n) => n.days <= vFwd + 0.01);

  // Dates: now first, then expiries from the far end in, then the past; none may touch.
  const xl: { x: number; label: string; strong?: boolean }[] = [{ x: nowX, label: "now", strong: true }];
  const push = (d: number, label: string) => { const x = X(d); if (x > L + 14 && !xl.some((q) => Math.abs(q.x - x) < 54)) xl.push({ x, label }); };
  for (const n of shown.slice().reverse()) push(n.days, n.label);
  const every = past <= 5 ? 1 : past <= 18 ? 4 : 7;
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - (every - 1));
  for (; (day.getTime() - now) / DAY >= -vBack; day.setDate(day.getDate() - every)) push((day.getTime() - now) / DAY, fmtDate(day.getTime()));

  // Values at the right edge, kept at least 20px apart (a tag's height) on quiet coins.
  const ends = [2, 1, 0, -1, -2].map((k) => ({ k, v: spot * Math.exp(k * endS), y: Y(spot * Math.exp(k * endS)) }));
  for (let i = 1; i >= 0; i--) ends[i].y = Math.min(ends[i].y, ends[i + 1].y - 20);
  for (let i = 3; i < 5; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 20);
  const tagW = 12 + 7 * Math.max(...ends.map((e) => steady(e.v).length));

  // Marker. Past: a dot riding the price line. Future: two dots riding the ±1σ edges.
  const d = cur?.d ?? end.days;
  const inPast = cur != null && d <= 0;
  const i1 = inPast ? Math.max(1, pts.findIndex((p) => p.d >= d)) : 1;
  const a = pts[i1 - 1], b = pts[i1];
  const onLine = inPast ? a.c + (b.c - a.c) * Math.min(1, Math.max(0, (d - a.d) / (b.d - a.d || 1))) : spot;
  const s = coneSigma(nodes, Math.max(0, d));
  const cx = X(d);
  const ms = now + d * DAY;
  const node = nodes.find((n) => n.days === d);
  const tag = !cur ? "" : node ? node.label : inPast ? new Date(Math.round(ms / 3_600_000) * 3_600_000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }) : fmtDate(ms);
  const chipW = 14 + tag.length * 6.2;
  const chipX = Math.min(Math.max(cx, L + chipW / 2), L + pw - chipW / 2);
  // Under the cursor it moves with the mouse; picked from the strip or let go, it slides.
  const slide = !zooming && (!cur || cur.glide) ? "transform 220ms cubic-bezier(.22,.8,.3,1)" : "none";
  const to = (x: number, y: number): React.CSSProperties => ({ transform: `translate(${x}px, ${y}px)`, transition: slide });
  const flip = cx > (inPast ? nowX : L + pw) - 64;
  const away = cur != null && d > 0 && d !== end.days;
  const num = "var(--font-mono, ui-monospace)";
  // The price label sits above whatever the line does beside the dot, so it never covers it.
  const beside = pts.filter((p) => (flip ? X(p.d) > cx - 64 && X(p.d) <= cx : X(p.d) >= cx && X(p.d) < cx + 64));
  const lift = inPast ? Math.min(0, ...beside.map((p) => Y(p.c) - Y(onLine))) : 0;
  const value = (v: number, up: boolean) => (
    <text x={flip ? -10 : 10} y={up ? lift - 12 : 19} textAnchor={flip ? "end" : "start"} fontSize={13} fontWeight={600} fontFamily={num} className="fill-txt-primary" stroke="#0D0D10" strokeWidth={4} strokeLinejoin="round" paintOrder="stroke">{steady(v)}</text>
  );

  return (
    <div ref={ref} className="relative h-full select-none cursor-crosshair" onPointerLeave={() => setCur(null)}
      onPointerMove={(e) => {
        const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
        if (x < L - 6 || x > L + pw + 6 || zooming) { if (cur) setCur(null); return; }
        // A small catch around each expiry, so its exact numbers are easy to land on.
        const near = shown.find((n) => Math.abs(X(n.days) - x) < 2);
        flushSync(() => setCur({ d: near ? near.days : Math.min(end.days, Math.max(-vBack, (x - nowX) / perDay)) }));
      }}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} className="block absolute inset-0" style={{ fontVariantNumeric: "tabular-nums" }}>
          <defs>
            {([["b1", 0.2, 0.1], ["b2", 0.08, 0.035]] as const).map(([id, from, till]) => (
              <linearGradient key={id} id={`${gid}-${id}`} x1="0" x2="1" y1="0" y2="0">
                <stop offset="0%" stopColor={BAND} stopOpacity={from} /><stop offset="100%" stopColor={BAND} stopOpacity={till} />
              </linearGradient>
            ))}
            <clipPath id={`${gid}-clip`}><rect x={L} y={0} width={pw} height={T + ph} /></clipPath>
          </defs>
          {ys.ticks.map((v) => {
            const y = Y(v);
            return y < T - 1 || y > T + ph + 1 ? null : (
              <g key={v}>
                <line x1={L} x2={L + pw} y1={y} y2={y} stroke="rgba(255,255,255,0.05)" />
                <text x={0} y={y + 4} className="fill-txt-muted" fontSize={11} fontFamily={num}>{fmtPx(v)}</text>
              </g>
            );
          })}
          <g clipPath={`url(#${gid}-clip)`}>
            <g className="mako-reveal" style={{ animationDelay: "250ms" }}>
              <path d={band(2)} fill={`url(#${gid}-b2)`} />
              <path d={band(1)} fill={`url(#${gid}-b1)`} />
              <path d={`M${edge(1).join("L")}M${edge(-1).join("L")}`} fill="none" stroke={BAND} strokeOpacity={0.6} strokeWidth={1.25} />
              <line x1={nowX} x2={L + pw} y1={Y(spot)} y2={Y(spot)} stroke="rgba(255,255,255,0.22)" strokeDasharray="3 4" />
            </g>
            <path className="mako-reveal" d={line} fill="none" stroke="#F4F4F5" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          </g>
          <circle cx={nowX} cy={Y(spot)} r={9} fill="#E4E4E7" opacity={0.16} />
          <circle cx={nowX} cy={Y(spot)} r={4} fill="#F4F4F5" stroke="#0D0D10" strokeWidth={2} />
          <g className="mako-fade" style={{ animationDelay: "700ms" }}>
            {ends.map((e) => (
              <g key={e.k} opacity={away ? 0.5 : 1} fontSize={12} fontFamily={num} style={{ transition: "opacity 200ms ease-out" }}>
                {Math.abs(e.k) === 1 && <rect x={L + pw + 9} y={e.y - 10} width={tagW} height={20} rx={6} fill={BAND} />}
                <text x={L + pw + 9 + tagW / 2} y={e.y + 4} textAnchor="middle" fill={Math.abs(e.k) === 1 ? "#0D0D10" : "#B4B4BA"} fontWeight={Math.abs(e.k) === 1 ? 600 : 400}>{steady(e.v)}</text>
                <text x={L + pw + 15 + tagW} y={e.y + 4} className="fill-txt-muted">{e.k ? signed(e.k * endS) : "now"}</text>
              </g>
            ))}
          </g>
          {xl.map((t) => (
            <text key={t.label} x={t.x} y={h - 5} textAnchor="middle" fontSize={11} fontFamily={num} opacity={cur && Math.abs(t.x - chipX) < chipW / 2 + 20 ? 0 : 1} style={{ transition: "opacity 120ms ease-out" }} className={t.strong ? "fill-txt-primary" : "fill-txt-muted"}>{t.label}</text>
          ))}
          <g pointerEvents="none">
            {cur && <line x1={0} x2={0} y1={T} y2={T + ph} stroke="rgba(255,255,255,0.35)" style={to(cx, 0)} />}
            {inPast ? (
              <g style={to(cx, Y(onLine))}>
                <circle r={10} fill="#F4F4F5" opacity={0.18} />
                <circle r={4.5} fill="#F4F4F5" stroke="#0D0D10" strokeWidth={2} />
                {value(onLine, true)}
              </g>
            ) : [1, -1].map((k) => (
              <g key={k} style={to(cx, Y(spot * Math.exp(k * s)))}>
                <circle r={4.5} fill={BAND} stroke="#0D0D10" strokeWidth={2} />
                {away && value(spot * Math.exp(k * s), k > 0)}
              </g>
            ))}
            {cur && (
              <g style={to(chipX, h - 10)}>
                <rect x={-chipW / 2} y={-10} width={chipW} height={20} rx={6} fill="#2A2A30" />
                <text y={4} textAnchor="middle" fontSize={11} fontWeight={500} fontFamily={num} className="fill-txt-primary">{tag}</text>
              </g>
            )}
          </g>
        </svg>
      )}
      <ChartCursor />
    </div>
  );
}
