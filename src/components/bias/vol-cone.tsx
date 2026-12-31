"use client";
import { useEffect, useId, useRef, useState } from "react";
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
/** Neutral silver: the candles carry the colour, and it stays clear of the call and put colours. */
const BAND = "#E4E4E7";
const UP = "#1FB880", DOWN = "#EF4444";
/** 4h candle, stamped at its open. */
export interface Candle { t: number; o: number; h: number; l: number; c: number }

/** Merges 4h candles into `n` × 4h ones on UTC boundaries, so they stay wide enough to read. */
export function mergeCandles(rows: Candle[], n: number): Candle[] {
  if (n <= 1) return rows;
  const out: Candle[] = [];
  for (const k of rows) {
    const t = Math.floor(k.t / (n * H4)) * n * H4, last = out[out.length - 1];
    if (last?.t === t) { last.h = Math.max(last.h, k.h); last.l = Math.min(last.l, k.l); last.c = k.c; }
    else out.push({ ...k, t });
  }
  return out;
}
const fmtDate = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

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
function useTween(target: number[], ms = 420): number[] {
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

export function ExpectedRangeCard({ coin, price, spot, nodes, now, source = "options", className }: {
  coin: string; price: Candle[]; spot: number; nodes: ConeNode[]; now: number; source?: "options" | "realised"; className?: string;
}) {
  const horizons = coneHorizons(nodes);
  const [pick, setPick] = useState<Horizon>("30D");
  const [hot, setHot] = useState<number | null>(null); // expiry under the cursor (chart or strip)
  if (!horizons.length || price.length < 2) return null;
  const hz = horizons.find((h) => h.v === pick) ?? horizons[horizons.length - 1];
  const shown = nodes.filter((n) => n.days <= hz.node.days);
  const at = shown.find((n) => n.expiry === hot) ?? hz.node;
  const s = coneSigma(nodes, at.days);
  const lo = fmtPx(spot * Math.exp(-s)), hi = fmtPx(spot * Math.exp(s));
  const when = source === "options" ? `by ${at.label}` : `over ${Math.round(at.days)} day${Math.round(at.days) === 1 ? "" : "s"}`;
  const dates = coneDates(nodes, horizons.map((h) => h.node));
  return (
    <section data-pop="" className={cn("relative rounded-lg border border-border bg-tile flex flex-col min-w-0 p-4", className)}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-[13px] leading-5 font-medium text-txt-secondary">{coin} Expected Range</h3>
          <p className="mt-1 ds-num text-[24px] leading-[1.1] font-semibold tracking-[-0.02em] text-txt-primary">{lo} to {hi} {when}</p>
          <p className="mt-1.5 ds-num text-[13px] leading-[1.45] text-txt-secondary">
            {source === "options"
              ? `Options price about a 68% chance of finishing inside: ${signed(s)} or ${signed(-s)} from ${fmtPx(spot)}.`
              : `If ${coin} keeps moving at its 30-day pace, about 68% of outcomes land inside. It has no options, so this is past movement, not a market price.`}
          </p>
        </div>
        {horizons.length > 1 && <Segmented size="sm" label="How far ahead" value={hz.v} onChange={(v) => { setPick(v); setHot(null); }} options={horizons.map((h) => ({ v: h.v, label: h.v }))} />}
      </div>
      <div className="mt-4 h-[320px]">
        <Cone price={price} spot={spot} nodes={nodes} now={now} end={hz.node} past={hz.past} hot={shown.some((n) => n.expiry === hot) ? hot : null} setHot={setHot} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] text-txt-secondary">
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: BAND, opacity: 0.5 }} />1σ, about 68%</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-[3px]" style={{ background: BAND, opacity: 0.18 }} />2σ, about 95%</span>
        <span className="text-txt-muted">{source === "options" ? "From each expiry's at-the-money implied vol" : "From 30-day realised vol"}</span>
      </div>
      <div className="mt-3 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-[repeat(var(--n),minmax(0,1fr))] gap-2" style={{ "--n": dates.length } as React.CSSProperties}>
        {dates.map((n) => {
          const m = coneSigma(nodes, n.days), on = n === at;
          const home = horizons.find((h) => h.node.days >= n.days) ?? horizons[horizons.length - 1];
          return (
            <button key={n.expiry} type="button" aria-pressed={on}
              onMouseEnter={() => setHot(n.expiry)} onMouseLeave={() => setHot(null)} onFocus={() => setHot(n.expiry)} onBlur={() => setHot(null)}
              onClick={() => { setPick(home.v); setHot(n.expiry); }}
              className={cn("rounded-lg px-3 py-2.5 text-left min-w-0 transition-colors duration-150", on ? "bg-white/[0.09]" : "bg-white/[0.03] hover:bg-white/[0.06]")}>
              <span className="block text-[12px] leading-4 font-medium text-txt-secondary">{n.label}</span>
              <span className="mt-1 block ds-num text-[15px] leading-5 font-semibold text-txt-primary whitespace-nowrap">{fmtPx(spot * Math.exp(-m))} – {fmtPx(spot * Math.exp(m))}</span>
              <span className="mt-0.5 block ds-num text-[12px] leading-4 text-txt-muted whitespace-nowrap">{signed(m)} / {signed(-m)}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Cone({ price, spot, nodes, now, end, past, hot, setHot }: {
  price: Candle[]; spot: number; nodes: ConeNode[]; now: number; end: ConeNode; past: number; hot: number | null; setHot: (e: number | null) => void;
}) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const [hx, setHx] = useState<number | null>(null); // cursor over the past side
  const gid = useId().replace(/:/g, "");
  const back = Math.min(past, (now - price[0].t) / DAY);
  const inView = (from: number) => price.filter((p) => p.t < now && p.t + H4 >= now - from * DAY).flatMap((p) => [p.h, p.l]);
  const endS = coneSigma(nodes, end.days);
  const seen = [...inView(back), spot];
  const ys = niceScale(Math.min(...seen, spot * Math.exp(-2 * endS)), Math.max(...seen, spot * Math.exp(2 * endS)));
  const [vBack, vFwd, yLo, yHi] = useTween([back, end.days, ys.lo, ys.hi]);

  const L = 46, R = 124, T = 8, B = 24;
  const pw = Math.max(1, w - L - R), ph = Math.max(1, h - T - B);
  const perDay = pw / (vBack + vFwd); // one scale for past and future
  const nowX = L + vBack * perDay;
  const X = (d: number) => nowX + d * perDay;
  const Y = (v: number) => T + ph - ((v - yLo) / (yHi - yLo)) * ph;
  const dayOf = (t: number) => (t - now) / DAY;

  // Band edges, dense near now so the opening curve is smooth.
  const edge = (k: number) => Array.from({ length: 91 }, (_, i) => {
    const d = vFwd * Math.pow(i / 90, 2);
    return `${X(d).toFixed(1)},${Y(spot * Math.exp(k * coneSigma(nodes, d))).toFixed(1)}`;
  });
  const band = (k: number) => `M${edge(k).join("L")}L${edge(-k).reverse().join("L")}Z`;
  // Candles: sized for the horizon being shown (not mid-zoom), the forming one closes at the live price.
  const slot = (pw / (back + end.days)) / 6;
  const group = [1, 2, 3, 6].find((n) => slot * n >= 4.5) ?? 6;
  const past4h = price.filter((p) => p.t < now);
  const live = past4h.map((p, i) => (i === past4h.length - 1 && p.t + H4 >= now ? { ...p, c: spot, h: Math.max(p.h, spot), l: Math.min(p.l, spot) } : p));
  const hist = mergeCandles(live, group).filter((p) => dayOf(p.t) >= -vBack);
  const midX = (p: Candle) => X((dayOf(p.t) + Math.min(0, dayOf(p.t + group * H4))) / 2);
  const cw = Math.max(1.5, (perDay * group / 6) * 0.68);
  const shown = nodes.filter((n) => n.days <= vFwd + 0.01);

  // Dates: now first, then expiries from the far end in, then the past; none may touch.
  const xl: { x: number; label: string; strong?: boolean }[] = [{ x: nowX, label: "now", strong: true }];
  const push = (d: number, label: string) => { const x = X(d); if (x > L + 14 && !xl.some((q) => Math.abs(q.x - x) < 54)) xl.push({ x, label }); };
  for (const n of shown.slice().reverse()) push(n.days, n.label);
  const every = past <= 5 ? 1 : past <= 18 ? 4 : 7;
  const midnight = Math.floor(now / DAY) * DAY;
  for (let t = midnight - (every - 1) * DAY; dayOf(t) >= -vBack; t -= every * DAY) push(dayOf(t), fmtDate(t));

  // Values at the right edge, kept at least 20px apart (a tag's height) on quiet coins.
  const ends = [2, 1, 0, -1, -2].map((k) => ({ k, v: spot * Math.exp(k * endS), y: Y(spot * Math.exp(k * endS)) }));
  for (let i = 1; i >= 0; i--) ends[i].y = Math.min(ends[i].y, ends[i + 1].y - 20);
  for (let i = 3; i < 5; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 20);

  const tagW = 12 + 7 * Math.max(...ends.map((e) => fmtPx(e.v).length));

  const at = shown.find((n) => n.expiry === hot) ?? null;
  const atS = at ? coneSigma(nodes, at.days) : 0;
  const px = hx != null && hist.length ? hist.reduce((b, p) => (Math.abs(midX(p) - hx) < Math.abs(midX(b) - hx) ? p : b), hist[0]) : null;
  const num = "var(--font-mono, ui-monospace)";
  const leave = () => { setHx(null); setHot(null); };

  return (
    <div ref={ref} className="relative h-full select-none" onMouseLeave={leave}
      onMouseMove={(e) => {
        const x = e.clientX - e.currentTarget.getBoundingClientRect().left;
        if (x <= nowX) { setHx(x >= L ? x : null); setHot(null); return; }
        setHx(null);
        setHot(shown.length ? shown.reduce((b, n) => (Math.abs(X(n.days) - x) < Math.abs(X(b.days) - x) ? n : b), shown[0]).expiry : null);
      }}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} className="block absolute inset-0" style={{ fontVariantNumeric: "tabular-nums" }}>
          <defs>
            {[["b1", 0.2, 0.1], ["b2", 0.08, 0.035]].map(([id, a, b]) => (
              <linearGradient key={id} id={`${gid}-${id}`} x1="0" x2="1" y1="0" y2="0">
                <stop offset="0%" stopColor={BAND} stopOpacity={a} /><stop offset="100%" stopColor={BAND} stopOpacity={b} />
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
              <path d={`M${edge(1).join("L")}M${edge(-1).join("L")}`} fill="none" stroke={BAND} strokeWidth={1.5} />
              <line x1={nowX} x2={L + pw} y1={Y(spot)} y2={Y(spot)} stroke="rgba(255,255,255,0.22)" strokeDasharray="3 4" />
            </g>
            <g className="mako-reveal">
              {hist.map((p) => {
                const x = midX(p), top = Y(Math.max(p.o, p.c)), c = p.c >= p.o ? UP : DOWN;
                return (
                  <g key={p.t} opacity={px && px.t !== p.t ? 0.55 : 1}>
                    <line x1={x} x2={x} y1={Y(p.h)} y2={Y(p.l)} stroke={c} />
                    <rect x={x - cw / 2} y={top} width={cw} height={Math.max(1, Y(Math.min(p.o, p.c)) - top)} fill={c} />
                  </g>
                );
              })}
            </g>
          </g>
          <circle cx={nowX} cy={Y(spot)} r={9} fill="#E4E4E7" opacity={0.16} />
          <circle cx={nowX} cy={Y(spot)} r={4} fill="#EDEDEF" stroke="#0D0D10" strokeWidth={2} />
          <g className="mako-fade" style={{ animationDelay: "700ms" }}>
            {ends.map((e) => (
              <g key={e.k} opacity={at && at !== end ? 0.45 : 1} fontSize={12} fontFamily={num}>
                {Math.abs(e.k) === 1 && <rect x={L + pw + 9} y={e.y - 10} width={tagW} height={20} rx={6} fill={BAND} />}
                <text x={L + pw + 9 + tagW / 2} y={e.y + 4} textAnchor="middle" fill={Math.abs(e.k) === 1 ? "#0D0D10" : "#B4B4BA"} fontWeight={Math.abs(e.k) === 1 ? 600 : 400}>{fmtPx(e.v)}</text>
                <text x={L + pw + 15 + tagW} y={e.y + 4} className="fill-txt-muted">{e.k ? signed(e.k * endS) : "now"}</text>
              </g>
            ))}
          </g>
          {xl.map((t) => (
            <text key={t.label} x={t.x} y={h - 5} textAnchor="middle" fontSize={11} fontFamily={num} className={t.strong ? "fill-txt-primary" : "fill-txt-muted"}>{t.label}</text>
          ))}
          {at && <line x1={X(at.days)} x2={X(at.days)} y1={T} y2={T + ph} stroke="rgba(255,255,255,0.3)" />}
          {[1, -1].map((k) => {
            const n = at ?? shown[shown.length - 1];
            if (!n) return null;
            const s = at ? atS : coneSigma(nodes, n.days), x = X(n.days), y = Y(spot * Math.exp(k * s));
            const left = x > L + pw - 60;
            return (
              <g key={k}>
                <circle cx={x} cy={y} r={4.5} fill={BAND} stroke="#0D0D10" strokeWidth={2} />
                {at && at !== end && <text x={left ? x - 9 : x + 9} y={k > 0 ? y - 10 : y + 19} textAnchor={left ? "end" : "start"} fontSize={12} fontWeight={600} fontFamily={num} className="fill-txt-primary" stroke="#0D0D10" strokeWidth={3} paintOrder="stroke">{fmtPx(spot * Math.exp(k * s))}</text>}
              </g>
            );
          })}
        </svg>
      )}
      {px && (
        <div className="pointer-events-none absolute top-1 ds-num text-[12px] bg-elevated-2 rounded-md px-2 py-1 leading-[1.5] shadow-lg whitespace-nowrap" style={{ left: Math.max(4, Math.min((hx ?? 0) + 14, w - 200)) }}>
          <div className="text-txt-secondary">{new Date(px.t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })} · {group * 4 === 24 ? "1d" : `${group * 4}h`}</div>
          <div className="text-txt-primary">Open {fmtPx(px.o)} · Close {fmtPx(px.c)}</div>
          <div className="text-txt-muted">High {fmtPx(px.h)} · Low {fmtPx(px.l)}</div>
        </div>
      )}
    </div>
  );
}
