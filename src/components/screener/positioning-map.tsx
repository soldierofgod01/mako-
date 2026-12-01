"use client";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Star } from "@phosphor-icons/react";
import { useSize } from "@/components/analytics/mini-chart";
import { TokenIcon } from "@/components/scanner/token-icon";
import type { ScreenerRow } from "@/lib/screener/build";
import { cn } from "@/lib/utils";
import { UP_HEX, DN_HEX, usd, price, Pct, Lean, signed, fundingText, type FundUnit } from "./format";

// ════════════════════════════════════════════════════════════════
// Positioning map — where each coin's price went vs where the tracked
// wallets lean.
//   X     price change over the chosen window (1h / 4h / 24h)
//   Y     Positioning score, −100 … +100 (same ±20 / ±60 bands as the table)
//   Size  open interest
//   Trail the coin's path across the window (recorder ticks, 15-min)
// The off-diagonal quadrants (rising while positioning is short, falling
// while it's long) are where price and positioning disagree. The Notable
// column calls out the strongest of those plus big positioning shifts.
// Descriptive only — none of these setups has a proven edge yet.
// ════════════════════════════════════════════════════════════════

type Win = "1h" | "4h" | "24h";
interface TrailPoint { t: number; pos: number; px: number }

const NEUTRAL = "#8A8A92";
const BANDS = [
  { lo: 60, hi: 100, label: "Strong long", c: UP_HEX, a: 0.06 },
  { lo: 20, hi: 60, label: "Leaning long", c: UP_HEX, a: 0.028 },
  { lo: -20, hi: 20, label: "Neutral", c: "#FFFFFF", a: 0 },
  { lo: -60, hi: -20, label: "Leaning short", c: DN_HEX, a: 0.028 },
  { lo: -100, hi: -60, label: "Strong short", c: DN_HEX, a: 0.06 },
];
const dotColor = (p: number) => (p >= 20 ? UP_HEX : p <= -20 ? DN_HEX : NEUTRAL);
const dotAlpha = (p: number) => (Math.abs(p) >= 60 ? 1 : Math.abs(p) >= 20 ? 0.78 : 0.6);

const M = { l: 52, r: 112, t: 18, b: 40 };
const FONT = 12;
const labelW = (s: string, fav: boolean) => s.length * 7.3 + (fav ? 14 : 0) + 4;

const chgFor = (r: ScreenerRow, w: Win) => (w === "1h" ? r.chg1h : w === "4h" ? r.chg4h : r.chg24h);
const oiChgFor = (r: ScreenerRow, w: Win) => (w === "1h" ? r.oiChg1h : w === "4h" ? r.oiChg4h : r.oiChg24h);
const pctTxt = (v: number, d = 1) => `${v > 0 ? "+" : ""}${v.toFixed(d)}%`;
const posTxt = (v: number) => `${v > 0 ? "+" : ""}${v}`;

function niceStep(m: number) {
  const target = m / 3.5;
  for (const s of [0.1, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50]) if (s >= target) return s;
  return 100;
}

function quantile(xs: number[], q: number) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))];
}

function load<T>(k: string, fb: T): T { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : fb; } catch { return fb; } }
function save(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } }

interface Dot {
  r: ScreenerRow; chg: number; x: number; y: number; rad: number; clamped: boolean;
  noWallets: boolean; trail: { x: number; y: number }[]; shift: number | null;
}
interface Note { coin: string; kind: "against" | "trapped" | "shift"; head: string; detail: string; score: number }

const KIND = {
  against: { label: "Against shorts", cls: "text-[#0ECB81] border-[#0ECB81]/25" },
  trapped: { label: "Longs under water", cls: "text-[#F6465D] border-[#F6465D]/25" },
  shift: { label: "Positioning shift", cls: "text-txt-primary border-border-strong" },
} as const;

function detailFor(r: ScreenerRow, w: Win) {
  const bits: string[] = [];
  if (r.sharpsNet != null && r.sharpsN >= 3) {
    const p = Math.round(r.sharpsNet * 100);
    if (Math.abs(p) > 10) bits.push(`sharps ${Math.abs(p)}% ${p > 0 ? "long" : "short"}`);
  }
  if (r.donorsNet != null && r.donorsN >= 3) {
    const p = Math.round(r.donorsNet * 100);
    if (Math.abs(p) > 10) bits.push(`donors ${Math.abs(p)}% ${p > 0 ? "long" : "short"}`);
  }
  if (r.funding8h < -0.01) bits.push("shorts paying funding");
  else if (r.funding8h > 0.03) bits.push("longs paying hot funding");
  const oi = oiChgFor(r, w);
  if (oi != null && Math.abs(oi) >= 3) bits.push(`OI ${pctTxt(oi)} in ${w}`);
  return bits.join(" · ");
}

export function PositioningMap({
  rows, favs, fund, loading, error, emptyText, onOpen,
}: {
  rows: ScreenerRow[]; favs: string[]; fund: FundUnit; loading: boolean; error: boolean; emptyText: string; onOpen: (coin: string) => void;
}) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);
  // The map only mounts client-side (after the Screener restores its layout), so
  // reading localStorage in the initialisers is safe.
  const [win, setWin] = useState<Win>(() => {
    const v = load<string>("mako:screener:map:win", "4h");
    return v === "1h" || v === "24h" ? v : "4h";
  });
  const [showAll, setShowAll] = useState(() => load<boolean>("mako:screener:map:all", false));
  const pickWin = (v: Win) => { setWin(v); save("mako:screener:map:win", v); };
  const toggleAll = () => { setShowAll((s) => { save("mako:screener:map:all", !s); return !s; }); };

  const { data: trailData } = useQuery({
    queryKey: ["screener-trails", win],
    queryFn: async (): Promise<{ trails: Record<string, TrailPoint[]> }> => {
      const r = await fetch(`/api/screener/trails?w=${win}`);
      if (!r.ok) throw new Error("trails");
      return r.json();
    },
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  const trails = trailData?.trails;

  const pw = Math.max(0, w - M.l - M.r);
  const ph = Math.max(0, h - M.t - M.b);

  // Which rows go on the map (before any pixel maths).
  const { live, waiting, hiddenNoWallets } = useMemo(() => {
    let waiting = 0, hiddenNoWallets = 0;
    const live: { r: ScreenerRow; chg: number }[] = [];
    for (const r of rows) {
      const chg = chgFor(r, win);
      if (chg == null || !isFinite(chg)) { waiting++; continue; }
      if (!showAll && r.sharpsN + r.donorsN === 0) { hiddenNoWallets++; continue; }
      live.push({ r, chg });
    }
    return { live, waiting, hiddenNoWallets };
  }, [rows, win, showAll]);

  // The market's own move (median across every coin with a reading). Notes
  // rank on the move vs this, so a broad rally doesn't flag every coin the
  // sharps are short.
  const mkt = useMemo(() => {
    const xs = rows.map((r) => chgFor(r, win)).filter((v): v is number => v != null && isFinite(v));
    return xs.length ? quantile(xs, 0.5) : 0;
  }, [rows, win]);

  const { dots, xm, xOf, yOf } = useMemo(() => {
    const yOf = (p: number) => M.t + ((100 - Math.max(-100, Math.min(100, p))) / 200) * ph;
    if (!live.length || pw <= 0 || ph <= 0) return { dots: [] as Dot[], xm: 1, xOf: (v: number) => v * 0, yOf };
    // Symmetric x range, sized to the 92nd percentile so one +25% outlier
    // doesn't squash everything into the middle. Outliers sit on the edge.
    const xm = Math.max(quantile(live.map((d) => Math.abs(d.chg)), 0.92) * 1.25, win === "24h" ? 2 : win === "4h" ? 1 : 0.4);
    const xOf = (v: number) => M.l + ((Math.max(-xm, Math.min(xm, v)) + xm) / (2 * xm)) * pw;
    const lo = live.map((d) => Math.log10(Math.max(d.r.oiUsd, 1)));
    const olo = Math.min(...lo), ospan = Math.max(Math.max(...lo) - olo, 0.5);
    const dots: Dot[] = live.map(({ r, chg }) => {
      const tr = trails?.[r.coin] ?? [];
      const px0 = r.price / (1 + chg / 100);
      const pts = px0 > 0 ? tr.map((p) => ({ x: xOf((p.px / px0 - 1) * 100), y: yOf(p.pos) })) : [];
      return {
        r, chg,
        x: xOf(chg), y: yOf(r.positioning),
        rad: 4 + 9 * ((Math.log10(Math.max(r.oiUsd, 1)) - olo) / ospan),
        clamped: Math.abs(chg) > xm,
        noWallets: r.sharpsN + r.donorsN === 0,
        trail: pts,
        shift: tr.length >= 2 ? r.positioning - tr[0].pos : null,
      };
    });
    dots.sort((a, b) => b.rad - a.rad);
    return { dots, xm, xOf, yOf };
  }, [live, trails, pw, ph, win]);

  // Notable: strongest disagreements + biggest positioning shifts.
  const notes = useMemo<Note[]>(() => {
    const out: Note[] = [];
    for (const d of dots) {
      const { r, chg } = d;
      const scale = Math.max(xm, 0.5);
      const ex = chg - mkt; // move beyond the market's
      const vsMkt = Math.abs(mkt) >= 0.3 ? ` (market ${pctTxt(mkt)})` : "";
      const det = detailFor(r, win);
      if (!d.noWallets && chg > 0 && ex > scale * 0.15 && r.positioning <= -20) {
        out.push({ coin: r.coin, kind: "against", head: `Up ${pctTxt(chg)} in ${win}${vsMkt} while positioning is ${posTxt(r.positioning)}`, detail: det, score: (-r.positioning / 100) * Math.min(ex / scale, 1.5) });
      } else if (!d.noWallets && chg < 0 && ex < -scale * 0.15 && r.positioning >= 20) {
        out.push({ coin: r.coin, kind: "trapped", head: `Down ${pctTxt(chg)} in ${win}${vsMkt} with positioning ${posTxt(r.positioning)}`, detail: det, score: (r.positioning / 100) * Math.min(-ex / scale, 1.5) });
      }
      if (d.shift != null && Math.abs(d.shift) >= 20) {
        const from = r.positioning - d.shift;
        out.push({ coin: r.coin, kind: "shift", head: `Positioning ${posTxt(d.shift)} in ${win} (${posTxt(from)} → ${posTxt(r.positioning)})`, detail: det, score: Math.abs(d.shift) / 40 });
      }
    }
    out.sort((a, b) => b.score - a.score);
    const seen = new Set<string>();
    return out.filter((n) => (seen.has(n.coin) ? false : (seen.add(n.coin), true))).slice(0, 6);
  }, [dots, xm, win, mkt]);
  const noteCoins = useMemo(() => new Set(notes.map((n) => n.coin)), [notes]);

  const labels = useMemo(() => {
    if (!dots.length) return [];
    const bigOi = new Set([...dots].sort((a, b) => b.r.oiUsd - a.r.oiUsd).slice(0, 6).map((d) => d.r.coin));
    const prio = (d: Dot) =>
      (noteCoins.has(d.r.coin) ? 2000 : 0) + (favs.includes(d.r.coin) ? 1000 : 0) + (bigOi.has(d.r.coin) ? 300 : 0) +
      Math.abs(d.r.positioning) + Math.abs(d.chg) / Math.max(xm, 0.1) * 40;
    const cands = dots
      .filter((d) => noteCoins.has(d.r.coin) || favs.includes(d.r.coin) || bigOi.has(d.r.coin) || Math.abs(d.r.positioning) >= 30 || d.clamped)
      .sort((a, b) => prio(b) - prio(a))
      .slice(0, 40);
    const boxes: { x: number; y: number; w: number; h: number }[] = [];
    const onDot = (b: { x: number; y: number; w: number; h: number }, self: Dot) =>
      dots.some((o) => o !== self && o.x + o.rad > b.x && o.x - o.rad < b.x + b.w && o.y + o.rad > b.y && o.y - o.rad < b.y + b.h);
    const hit = (b: { x: number; y: number; w: number; h: number }, self: Dot) =>
      b.x < M.l || b.x + b.w > M.l + pw || b.y < M.t || b.y + b.h > M.t + ph ||
      boxes.some((o) => b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y) || onDot(b, self);
    const out: { coin: string; x: number; y: number; fav: boolean; anchor: "start" | "middle" | "end" }[] = [];
    for (const d of cands) {
      const fav = favs.includes(d.r.coin);
      const lw = labelW(d.r.coin, fav), lh = FONT + 3;
      const slots = [
        { x: d.x - lw / 2, y: d.y - d.rad - lh - 2, a: "middle" as const },
        { x: d.x - lw / 2, y: d.y + d.rad + 2, a: "middle" as const },
        { x: d.x + d.rad + 4, y: d.y - lh / 2, a: "start" as const },
        { x: d.x - d.rad - 4 - lw, y: d.y - lh / 2, a: "end" as const },
      ];
      for (const s of slots) {
        const b = { x: s.x, y: s.y, w: lw, h: lh };
        if (hit(b, d)) continue;
        boxes.push(b);
        out.push({ coin: d.r.coin, fav, anchor: s.a, x: s.a === "middle" ? s.x + lw / 2 : s.a === "start" ? s.x : s.x + lw, y: s.y + lh - 4 });
        break;
      }
    }
    return out;
  }, [dots, favs, noteCoins, pw, ph, xm]);

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - box.left, my = e.clientY - box.top;
    let best: Dot | null = null, bd = Infinity;
    for (const d of dots) {
      const dist = Math.hypot(d.x - mx, d.y - my) - d.rad;
      if (dist < bd) { bd = dist; best = d; }
    }
    const next = best && bd <= 10 ? best.r.coin : null;
    if (next !== hover) setHover(next);
  };

  const hv = hover ? dots.find((d) => d.r.coin === hover) ?? null : null;
  const step = niceStep(xm);
  const xTicks: number[] = [];
  for (let v = -Math.floor(xm / step) * step; v <= xm + 1e-9; v += step) xTicks.push(+v.toFixed(4));
  const x0 = xOf(0), y0 = yOf(0);
  const quad = [
    { x: M.l + 14, y: M.t + 22, anchor: "start" as const, t: "Longs under water", s: "price falling · positioning long", hot: true },
    { x: M.l + pw - 14, y: M.t + 22, anchor: "end" as const, t: "Rising with positioning", s: "price rising · positioning long", hot: false },
    { x: M.l + 14, y: M.t + ph - 26, anchor: "start" as const, t: "Falling with positioning", s: "price falling · positioning short", hot: false },
    { x: M.l + pw - 14, y: M.t + ph - 26, anchor: "end" as const, t: "Rising against shorts", s: "price rising · positioning short", hot: true },
  ];

  return (
    <div className="flex-1 min-h-[540px] flex gap-2 overflow-hidden">
      <div className="flex-1 min-w-0 flex flex-col ds-card-panel overflow-hidden">
        {/* Controls + key */}
        <div className="h-12 shrink-0 flex items-center gap-5 px-5 border-b border-border text-[13px] text-txt-muted overflow-x-auto whitespace-nowrap">
          <div className="flex items-center h-8 shrink-0 rounded-lg border border-border-strong p-0.5" title="Price-change window">
            {(["1h", "4h", "24h"] as Win[]).map((v) => (
              <button key={v} onClick={() => pickWin(v)} className={cn("h-full px-2.5 rounded-md text-[12.5px] font-medium", win === v ? "bg-elevated-2 text-txt-primary" : "text-txt-muted hover:text-txt-primary")}>{v}</button>
            ))}
          </div>
          <span><span className="text-txt-secondary">Across</span> · price change in {win}</span>
          <span><span className="text-txt-secondary">Up</span> · positioning</span>
          <span className="inline-flex items-center gap-2">
            <svg width="26" height="12"><circle cx="4" cy="6" r="2.5" fill={NEUTRAL} /><circle cx="17" cy="6" r="5.5" fill={NEUTRAL} /></svg>
            Open interest
          </span>
          <span className="inline-flex items-center gap-2">
            <svg width="30" height="12"><path d="M2 9 L12 7 L20 4" stroke={NEUTRAL} strokeOpacity="0.5" strokeWidth="1.5" fill="none" /><circle cx="2" cy="9" r="1.5" fill={NEUTRAL} fillOpacity="0.6" /><circle cx="24" cy="4" r="3.5" fill={NEUTRAL} /></svg>
            Path over {win}
          </span>
          <button
            onClick={toggleAll}
            title="Coins with no tracked wallets read on funding alone"
            className={cn("h-8 px-3 rounded-full border text-[12.5px] font-medium shrink-0", showAll ? "bg-elevated-2 border-border-strong text-txt-primary" : "border-border text-txt-muted hover:text-txt-primary")}
          >
            Funding-only coins {showAll ? "on" : "off"}
          </button>
          <span className="ml-auto ds-num">
            {dots.length} markets
            {!showAll && hiddenNoWallets > 0 && <> · {hiddenNoWallets} funding-only hidden</>}
            {waiting > 0 && <> · {waiting} waiting for {win} history</>}
          </span>
        </div>

        <div ref={ref} className="relative flex-1 min-h-0">
          {error ? (
            <p className="absolute inset-0 flex items-center justify-center text-txt-muted">Couldn&rsquo;t load markets. Retrying…</p>
          ) : loading ? (
            <div className="absolute inset-6 skeleton rounded-lg opacity-40" />
          ) : !dots.length ? (
            <p className="absolute inset-0 flex items-center justify-center text-txt-muted">{emptyText}</p>
          ) : null}

          {w > 0 && h > 0 && dots.length > 0 && (
            <svg
              width={w} height={h}
              className={cn("block select-none", hover ? "cursor-pointer" : "cursor-default")}
              onPointerMove={onMove}
              onPointerLeave={() => setHover(null)}
              onClick={() => hover && onOpen(hover)}
            >
              <defs>
                {[UP_HEX, DN_HEX].map((c) => (
                  <radialGradient key={c} id={`halo${c.slice(1)}`}>
                    <stop offset="0%" stopColor={c} stopOpacity="0.3" />
                    <stop offset="100%" stopColor={c} stopOpacity="0" />
                  </radialGradient>
                ))}
              </defs>

              {/* Positioning bands */}
              {BANDS.map((b) => (
                <g key={b.label}>
                  {b.a > 0 && <rect x={M.l} y={yOf(b.hi)} width={pw} height={yOf(b.lo) - yOf(b.hi)} fill={b.c} fillOpacity={b.a} />}
                  <text x={M.l + pw + 14} y={(yOf(b.hi) + yOf(b.lo)) / 2 + 4} fontSize="12.5" fontWeight={500}
                    fill={b.a > 0 ? b.c : "#9B9BA0"} fillOpacity={b.a > 0 ? (b.a > 0.04 ? 0.9 : 0.62) : 0.8}>
                    {b.label}
                  </text>
                </g>
              ))}

              {/* Grid */}
              {[100, 60, 20, -20, -60, -100].map((v) => (
                <line key={v} x1={M.l} x2={M.l + pw} y1={yOf(v)} y2={yOf(v)} stroke="#FFFFFF" strokeOpacity="0.06" strokeDasharray={Math.abs(v) === 100 ? undefined : "3 4"} />
              ))}
              {[100, 60, 20, 0, -20, -60, -100].map((v) => (
                <text key={`y${v}`} x={M.l - 10} y={yOf(v) + 4} textAnchor="end" fontSize="12" fill="#6B6B72" className="ds-num">{posTxt(v)}</text>
              ))}
              {xTicks.map((t) => (
                <g key={`x${t}`}>
                  {t !== 0 && <line x1={xOf(t)} x2={xOf(t)} y1={M.t} y2={M.t + ph} stroke="#FFFFFF" strokeOpacity="0.04" strokeDasharray="2 5" />}
                  <text x={xOf(t)} y={M.t + ph + 22} textAnchor="middle" fontSize="12" fill={t === 0 ? "#9B9BA0" : "#6B6B72"} className="ds-num">
                    {t === 0 ? "0%" : `${t > 0 ? "+" : ""}${+t.toFixed(2)}%`}
                  </text>
                </g>
              ))}
              {/* Quadrant axes */}
              <line x1={M.l} x2={M.l + pw} y1={y0} y2={y0} stroke="#FFFFFF" strokeOpacity="0.16" />
              <line x1={x0} x2={x0} y1={M.t} y2={M.t + ph} stroke="#FFFFFF" strokeOpacity="0.16" />
              {Math.abs(mkt) >= 0.05 && (
                <g pointerEvents="none">
                  <line x1={xOf(mkt)} x2={xOf(mkt)} y1={M.t} y2={M.t + ph} stroke="#9B9BA0" strokeOpacity="0.45" strokeDasharray="4 4" />
                  <text x={xOf(mkt) + (mkt >= 0 ? 6 : -6)} y={M.t + ph - 8} textAnchor={mkt >= 0 ? "start" : "end"} fontSize="11.5" fill="#9B9BA0">market {pctTxt(mkt)}</text>
                </g>
              )}
              {quad.map((q) => (
                <g key={q.t} opacity={hover ? 0.35 : 1}>
                  <text x={q.x} y={q.y} textAnchor={q.anchor} fontSize="13" fontWeight={600} fill={q.hot ? "#EDEDEF" : "#9B9BA0"} fillOpacity={q.hot ? 0.85 : 0.7}>{q.t}</text>
                  <text x={q.x} y={q.y + 16} textAnchor={q.anchor} fontSize="11.5" fill="#6B6B72">{q.s}</text>
                </g>
              ))}

              {/* Trails */}
              {dots.map((d) => {
                if (d.trail.length < 2) return null;
                const pts = [...d.trail, { x: d.x, y: d.y }];
                const len = pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0), 0);
                if (len < 6) return null;
                const c = dotColor(d.r.positioning);
                // Trails only where they're being read: hovered, Notable, starred.
                // On every coin they turn into spaghetti.
                const tracked = noteCoins.has(d.r.coin) || favs.includes(d.r.coin);
                if (hover ? hover !== d.r.coin && !tracked : !tracked) return null;
                const on = hover === d.r.coin || (!hover && tracked);
                const dim = hover && hover !== d.r.coin;
                return (
                  <g key={`t${d.r.coin}`} pointerEvents="none" opacity={dim ? 0.15 : on ? 0.9 : 0.4}>
                    <polyline points={pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")} fill="none" stroke={c} strokeWidth={on ? 1.8 : 1.3} strokeLinejoin="round" strokeLinecap="round" />
                    <circle cx={pts[0].x} cy={pts[0].y} r={on ? 2.6 : 2} fill={c} />
                  </g>
                );
              })}

              {/* Halos behind strong reads */}
              {dots.filter((d) => Math.abs(d.r.positioning) >= 60 && !d.noWallets).map((d) => (
                <circle key={`h${d.r.coin}`} cx={d.x} cy={d.y} r={d.rad * 2.5} fill={`url(#halo${dotColor(d.r.positioning).slice(1)})`} opacity={hover && hover !== d.r.coin ? 0.3 : 1} />
              ))}

              {/* Dots */}
              {dots.map((d) => {
                const c = dotColor(d.r.positioning);
                const dim = hover && hover !== d.r.coin;
                return d.noWallets ? (
                  <circle key={d.r.coin} cx={d.x} cy={d.y} r={d.rad} fill="#070709" stroke={c} strokeOpacity={dim ? 0.25 : 0.6} strokeWidth="1.3" />
                ) : (
                  <circle key={d.r.coin} cx={d.x} cy={d.y} r={d.rad} fill={c} fillOpacity={dotAlpha(d.r.positioning) * (dim ? 0.4 : 1)} stroke="#070709" strokeWidth="1.5" />
                );
              })}
              {/* Off-scale markers */}
              {dots.filter((d) => d.clamped).map((d) => {
                const dir = d.chg > 0 ? 1 : -1;
                const tx = d.x + dir * (d.rad + 5);
                return <path key={`c${d.r.coin}`} d={`M${tx},${d.y - 4} L${tx + dir * 5},${d.y} L${tx},${d.y + 4}`} fill="none" stroke="#9B9BA0" strokeWidth="1.4" pointerEvents="none" />;
              })}

              {/* Labels */}
              {labels.map((l) => (
                <text key={`l${l.coin}`} x={l.x} y={l.y} textAnchor={l.anchor} fontSize={FONT} fontWeight={600} fill="#EDEDEF"
                  fillOpacity={hover && hover !== l.coin ? 0.3 : 0.92}
                  style={{ paintOrder: "stroke", stroke: "#070709", strokeWidth: 3, strokeLinejoin: "round" }}>
                  {l.fav && <tspan fill="#F5B83D">★ </tspan>}
                  {l.coin}
                </text>
              ))}

              {hv && <circle cx={hv.x} cy={hv.y} r={hv.rad + 3} fill="none" stroke="#EDEDEF" strokeWidth="1.5" pointerEvents="none" />}
            </svg>
          )}

          {hv && <HoverCard d={hv} w={w} h={h} fav={favs.includes(hv.r.coin)} fund={fund} win={win} mkt={mkt} />}
        </div>
      </div>

      {/* Notable */}
      <div className="hidden xl:flex w-[320px] shrink-0 flex-col ds-card-panel overflow-hidden">
        <div className="h-12 shrink-0 flex items-center px-5 border-b border-border">
          <span className="text-[14px] font-semibold text-txt-primary">Notable</span>
          <span className="ml-2 text-[12.5px] text-txt-muted">last {win}</span>
        </div>
        <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1.5">
          {notes.length === 0 ? (
            <p className="px-3 py-4 text-[13px] text-txt-muted leading-[1.6]">
              {dots.length ? `Nothing stands out in the last ${win}: no coin is moving hard against its positioning, and none shifted 20+ points.` : "—"}
            </p>
          ) : notes.map((n) => (
            <button
              key={n.coin}
              onMouseEnter={() => setHover(n.coin)}
              onMouseLeave={() => setHover(null)}
              onClick={() => onOpen(n.coin)}
              className={cn("text-left rounded-lg border px-3.5 py-3 transition-colors", hover === n.coin ? "bg-elevated border-border-strong" : "bg-panel/40 border-border hover:bg-elevated")}
            >
              <div className="flex items-center gap-2 mb-1.5">
                <TokenIcon symbol={n.coin} size={18} />
                <span className="text-[14px] font-semibold text-txt-primary">{n.coin}</span>
                <span className={cn("ml-auto h-6 px-2.5 rounded-full border text-[11.5px] font-medium inline-flex items-center", KIND[n.kind].cls)}>{KIND[n.kind].label}</span>
              </div>
              <p className="text-[13px] text-[#C2C2C8] leading-[1.45]">{n.head}</p>
              {n.detail && <p className="mt-1 text-[12.5px] text-txt-muted leading-[1.45]">{n.detail}</p>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function HoverCard({ d, w, h, fav, fund, win, mkt }: { d: Dot; w: number; h: number; fav: boolean; fund: FundUnit; win: Win; mkt: number }) {
  const CW = 268, CH = 296;
  const left = d.x + d.rad + 16 + CW > w - 8 ? d.x - d.rad - 16 - CW : d.x + d.rad + 16;
  const top = Math.max(8, Math.min(h - CH - 8, d.y - CH / 2));
  const r = d.r;
  const row = (k: string, v: React.ReactNode) => (
    <div className="flex items-baseline justify-between gap-4 h-[26px]">
      <span className="text-txt-muted">{k}</span>
      <span className="ds-num text-right">{v}</span>
    </div>
  );
  return (
    <div className="pointer-events-none absolute z-20 rounded-xl border border-border-strong bg-elevated shadow-2xl px-4 py-3 text-[13px]" style={{ left, top, width: CW }}>
      <div className="flex items-center gap-2.5 mb-2">
        <TokenIcon symbol={r.coin} size={22} />
        <span className="text-[14.5px] font-semibold text-txt-primary">{r.coin}</span>
        {fav && <Star weight="fill" className="w-3.5 h-3.5 text-warning" />}
        <span className="ml-auto ds-num text-txt-primary">{price(r.price)}</span>
      </div>
      <div className="h-px bg-border mb-1.5" />
      {row(`Price ${win}`, <span><Pct v={d.chg} /><span className="ml-1.5 text-txt-muted">mkt {pctTxt(mkt)}</span></span>)}
      {row("Positioning", (
        <span className={cn("font-semibold", r.positioning >= 20 ? "text-[#0ECB81]" : r.positioning <= -20 ? "text-[#F6465D]" : "text-txt-secondary")}>
          {posTxt(r.positioning)}
          {d.shift != null && d.shift !== 0 && <span className="ml-1.5 font-normal text-txt-muted">({posTxt(d.shift)} in {win})</span>}
        </span>
      ))}
      {row("Sharps", <Lean net={r.sharpsNet} n={r.sharpsN} />)}
      {row("Donors", <Lean net={r.donorsNet} n={r.donorsN} />)}
      {row("vs mkt", signed(r.relative))}
      {row(`Funding ${fund === "apr" ? "APR" : fund}`, <span className="text-txt-secondary">{fundingText(r, fund)}</span>)}
      {row("Open interest", <span className="text-txt-primary">{usd(r.oiUsd)}</span>)}
      {row(`OI ${win}`, <Pct v={oiChgFor(r, win)} />)}
      <p className="mt-1.5 text-[12px] text-txt-muted">Click to open in the Terminal</p>
    </div>
  );
}
