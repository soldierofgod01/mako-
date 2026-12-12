"use client";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Star, X } from "@phosphor-icons/react";
import { useSize } from "@/components/analytics/mini-chart";
import { TokenIcon } from "@/components/scanner/token-icon";
import type { ScreenerRow } from "@/lib/screener/build";
import { cn } from "@/lib/utils";
import { UP_HEX, DN_HEX, usd, price, Pct, Lean, signed, fundingText, type FundUnit } from "./format";

// ════════════════════════════════════════════════════════════════
// Positioning map — price move vs where the tracked wallets lean.
//   X     price change over the window (1h / 4h / 24h)
//   Y     Positioning score, −100 … +100, five zones (±20 / ±60)
//   Size  open interest; quiet neutral coins are packed into small dots
//   Trail one straight line from where the coin sat at the window start
// Layout borrows from CoinGlass's RSI map: zone chips with counts (click to
// hide a zone), straight trails, packed neutrals, click-to-select with a
// side panel. Off-scale coins sit in a gutter outside the plot.
// Descriptive only — none of these setups has a proven edge yet.
// ════════════════════════════════════════════════════════════════

type Win = "1h" | "4h" | "24h";
interface TrailPoint { t: number; pos: number; px: number }

const NEUTRAL = "#8A8A92";
const ZONES = [
  { id: "sl", lo: 60, hi: 100, label: "Strong long", c: UP_HEX, a: 0.06 },
  { id: "ll", lo: 20, hi: 60, label: "Leaning long", c: UP_HEX, a: 0.028 },
  { id: "n", lo: -20, hi: 20, label: "Neutral", c: NEUTRAL, a: 0 },
  { id: "ls", lo: -60, hi: -20, label: "Leaning short", c: DN_HEX, a: 0.028 },
  { id: "ss", lo: -100, hi: -60, label: "Strong short", c: DN_HEX, a: 0.06 },
] as const;
type ZoneId = (typeof ZONES)[number]["id"];
const zoneOf = (p: number): ZoneId => (p >= 60 ? "sl" : p >= 20 ? "ll" : p > -20 ? "n" : p > -60 ? "ls" : "ss");
const chipDot = (z: ZoneId) => (z === "n" ? 0.7 : z === "sl" || z === "ss" ? 1 : 0.7);

const dotColor = (p: number) => (p >= 20 ? UP_HEX : p <= -20 ? DN_HEX : NEUTRAL);
const dotAlpha = (p: number) => (Math.abs(p) >= 60 ? 1 : Math.abs(p) >= 20 ? 0.8 : 0.6);

// Plot margins: y labels, then a gutter each side for off-scale coins.
const GUT = 24;
const M = { l: 44 + GUT, r: 12 + GUT, t: 16, b: 38 };
const FONT = 12;
const labelW = (s: string, fav: boolean) => s.length * 7.3 + (fav ? 14 : 0) + 4;

const chgFor = (r: ScreenerRow, w: Win) => (w === "1h" ? r.chg1h : w === "4h" ? r.chg4h : r.chg24h);
const oiChgFor = (r: ScreenerRow, w: Win) => (w === "1h" ? r.oiChg1h : w === "4h" ? r.oiChg4h : r.oiChg24h);
const pctTxt = (v: number, d = 1) => `${v > 0 ? "+" : ""}${v.toFixed(d)}%`;
const posTxt = (v: number) => `${v > 0 ? "+" : ""}${v}`;
const posCls = (p: number) => (p >= 20 ? "text-[#0ECB81]" : p <= -20 ? "text-[#F6465D]" : "text-txt-secondary");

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
  r: ScreenerRow; chg: number; x: number; y: number; rad: number; packed: boolean;
  clamped: -1 | 0 | 1; noWallets: boolean; start: { x: number; y: number } | null; shift: number | null;
}
interface Note { coin: string; kind: "against" | "trapped" | "shift"; head: string; move: number; chips: string[]; detail: string; score: number }

const KIND_CLS = { against: "text-[#0ECB81]", trapped: "text-[#F6465D]", shift: "text-txt-primary" } as const;

function detailFor(r: ScreenerRow) {
  const bits: string[] = [];
  if (r.sharpsNet != null && r.sharpsN >= 3) {
    const p = Math.round(r.sharpsNet * 100);
    if (Math.abs(p) > 10) bits.push(`sharps ${Math.abs(p)}% ${p > 0 ? "long" : "short"}`);
  }
  if (r.funding8h < -0.01) bits.push("shorts paying funding");
  else if (r.funding8h > 0.03) bits.push("longs paying hot funding");
  return bits.join(" · ");
}

export function PositioningMap({
  rows, favs, fund, loading, error, emptyText, onOpen, sharpsShortShare, locked = false,
}: {
  locked?: boolean;
  rows: ScreenerRow[]; favs: string[]; fund: FundUnit; loading: boolean; error: boolean; emptyText: string; onOpen: (coin: string) => void;
  sharpsShortShare: number | null;
}) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);
  const [selected, setSelectedRaw] = useState<string | null>(null);
  // Below 1280px the side panel is a drawer over the map (it used to vanish).
  const [panelOpen, setPanelOpen] = useState(false);
  const setSelected = (c: string | null) => { setSelectedRaw(c); if (c) setPanelOpen(true); };
  // The map only mounts client-side (after the Screener restores its layout),
  // so reading localStorage in the initialisers is safe.
  const [win, setWin] = useState<Win>(() => {
    const v = load<string>("mako:screener:map:win", "4h");
    return v === "1h" || v === "24h" ? v : "4h";
  });
  const [showAll, setShowAll] = useState(() => load<boolean>("mako:screener:map:all", false));
  const [zonesOff, setZonesOff] = useState<ZoneId[]>(() => load<ZoneId[]>("mako:screener:map:zonesOff", []));
  const pickWin = (v: Win) => { setWin(v); save("mako:screener:map:win", v); };
  const toggleAll = () => setShowAll((s) => { save("mako:screener:map:all", !s); return !s; });
  const toggleZone = (z: ZoneId) => setZonesOff((cur) => {
    const next = cur.includes(z) ? cur.filter((x) => x !== z) : [...cur, z];
    save("mako:screener:map:zonesOff", next);
    return next;
  });

  const { data: trailData } = useQuery({
    queryKey: ["screener-trails", win],
    // Trails are Pro; the locked preview draws the map without them.
    enabled: !locked,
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

  // Rows with a reading for this window (before zone filtering — chips count these).
  const { base, waiting, hiddenNoWallets } = useMemo(() => {
    let waiting = 0, hiddenNoWallets = 0;
    const base: { r: ScreenerRow; chg: number }[] = [];
    for (const r of rows) {
      const chg = chgFor(r, win);
      if (chg == null || !isFinite(chg)) { waiting++; continue; }
      if (!showAll && r.sharpsN + r.donorsN === 0) { hiddenNoWallets++; continue; }
      base.push({ r, chg });
    }
    return { base, waiting, hiddenNoWallets };
  }, [rows, win, showAll]);

  const zoneCounts = useMemo(() => {
    const c: Record<ZoneId, number> = { sl: 0, ll: 0, n: 0, ls: 0, ss: 0 };
    for (const d of base) c[zoneOf(d.r.positioning)]++;
    return c;
  }, [base]);

  const live = useMemo(() => base.filter((d) => !zonesOff.includes(zoneOf(d.r.positioning))), [base, zonesOff]);

  // Market move (median of every coin with a reading) — notes rank vs this.
  const mkt = useMemo(() => {
    const xs = rows.map((r) => chgFor(r, win)).filter((v): v is number => v != null && isFinite(v));
    return xs.length ? quantile(xs, 0.5) : 0;
  }, [rows, win]);
  const avgPos = useMemo(() => {
    const xs = base.filter((d) => d.r.sharpsN + d.r.donorsN > 0).map((d) => d.r.positioning);
    return xs.length ? Math.round(xs.reduce((s, v) => s + v, 0) / xs.length) : null;
  }, [base]);

  // Notes use the base set (not zone-filtered) so hiding a zone doesn't reshuffle them.
  const notes = useMemo<Note[]>(() => {
    if (!base.length) return [];
    const xmN = Math.max(quantile(base.map((d) => Math.abs(d.chg)), 0.92) * 1.25, 0.5);
    const out: Note[] = [];
    for (const { r, chg } of base) {
      if (r.sharpsN + r.donorsN === 0) continue;
      const ex = chg - mkt;
      const det = detailFor(r);
      const oi = oiChgFor(r, win);
      const base = [`mkt ${pctTxt(mkt)}`, `pos ${posTxt(r.positioning)}`, ...(oi != null && Math.abs(oi) >= 3 ? [`OI ${pctTxt(oi)}`] : [])];
      if (chg > 0 && ex > xmN * 0.15 && r.positioning <= -20) {
        out.push({ coin: r.coin, kind: "against", head: "Rising into a short crowd", move: chg, chips: base, detail: det, score: (-r.positioning / 100) * Math.min(ex / xmN, 1.5) });
      } else if (chg < 0 && ex < -xmN * 0.15 && r.positioning >= 20) {
        out.push({ coin: r.coin, kind: "trapped", head: "Falling on a long crowd", move: chg, chips: base, detail: det, score: (r.positioning / 100) * Math.min(-ex / xmN, 1.5) });
      }
      // Shifts only where enough wallets back the read; thin cohorts flip on one position.
      const tr = trails?.[r.coin];
      if (tr && tr.length >= 2 && r.sharpsN >= 5) {
        const shift = r.positioning - tr[0].pos;
        if (Math.abs(shift) >= 20) {
          out.push({ coin: r.coin, kind: "shift", head: shift > 0 ? "Wallets swung long" : "Wallets swung short", move: chg, chips: [`pos ${posTxt(tr[0].pos)} → ${posTxt(r.positioning)}`, `${posTxt(shift)} in ${win}`], detail: det, score: (Math.abs(shift) / 40) * 0.9 });
        }
      }
    }
    out.sort((a, b) => b.score - a.score);
    const seen = new Set<string>();
    let shifts = 0;
    const picked: Note[] = [];
    for (const n of out) {
      if (seen.has(n.coin)) continue;
      if (n.kind === "shift" && shifts >= 2) continue;
      seen.add(n.coin);
      if (n.kind === "shift") shifts++;
      picked.push(n);
      if (picked.length === 4) break;
    }
    return picked;
  }, [base, trails, mkt, win]);
  const noteCoins = useMemo(() => new Set(notes.map((n) => n.coin)), [notes]);

  const { dots, xm, xOf, yOf } = useMemo(() => {
    const yOf = (p: number) => M.t + ((100 - Math.max(-100, Math.min(100, p))) / 200) * ph;
    if (!live.length || pw <= 0 || ph <= 0) return { dots: [] as Dot[], xm: 1, xOf: (v: number) => v * 0, yOf };
    const xm = Math.max(quantile(live.map((d) => Math.abs(d.chg)), 0.92) * 1.25, win === "24h" ? 2 : win === "4h" ? 1 : 0.4);
    const xIn = (v: number) => M.l + ((Math.max(-xm, Math.min(xm, v)) + xm) / (2 * xm)) * pw;
    const lo = live.map((d) => Math.log10(Math.max(d.r.oiUsd, 1)));
    const olo = Math.min(...lo), ospan = Math.max(Math.max(...lo) - olo, 0.5);
    const topOi = new Set([...live].sort((a, b) => b.r.oiUsd - a.r.oiUsd).slice(0, 10).map((d) => d.r.coin));
    const dots: Dot[] = live.map(({ r, chg }) => {
      const clamped: -1 | 0 | 1 = chg > xm ? 1 : chg < -xm ? -1 : 0;
      const x = clamped === 1 ? M.l + pw + GUT / 2 + 2 : clamped === -1 ? M.l - GUT / 2 - 2 : xIn(chg);
      const tr = trails?.[r.coin] ?? [];
      const px0 = r.price / (1 + chg / 100);
      const first = tr[0];
      const start = first && px0 > 0 ? { x: xIn((first.px / px0 - 1) * 100), y: yOf(first.pos) } : null;
      const keep = favs.includes(r.coin) || noteCoins.has(r.coin) || topOi.has(r.coin);
      const packed = Math.abs(r.positioning) < 20 && !keep;
      return {
        r, chg, x, y: yOf(r.positioning), clamped,
        rad: packed ? 3 : 4 + 9 * ((Math.log10(Math.max(r.oiUsd, 1)) - olo) / ospan),
        packed,
        noWallets: r.sharpsN + r.donorsN === 0,
        start,
        shift: first ? r.positioning - first.pos : null,
      };
    });
    // Off-scale coins share a narrow gutter: stack them so none overlap.
    for (const side of [1, -1] as const) {
      const g = dots.filter((d) => d.clamped === side).sort((a, b) => a.y - b.y);
      for (let i = 1; i < g.length; i++) {
        const min = g[i - 1].y + g[i - 1].rad + g[i].rad + 3;
        if (g[i].y < min) g[i].y = min;
      }
      const last = g[g.length - 1];
      const over = last ? last.y + last.rad - (M.t + ph) : 0;
      if (over > 0) for (const d of g) d.y -= over;
    }
    dots.sort((a, b) => b.rad - a.rad);
    return { dots, xm, xOf: xIn, yOf };
  }, [live, trails, pw, ph, win, favs, noteCoins]);

  const labels = useMemo(() => {
    if (!dots.length) return [];
    const bigOi = new Set([...dots].sort((a, b) => b.r.oiUsd - a.r.oiUsd).slice(0, 6).map((d) => d.r.coin));
    const prio = (d: Dot) =>
      (d.r.coin === selected ? 3000 : 0) + (noteCoins.has(d.r.coin) ? 2000 : 0) + (favs.includes(d.r.coin) ? 1000 : 0) +
      (bigOi.has(d.r.coin) ? 300 : 0) + Math.abs(d.r.positioning) + (Math.abs(d.chg) / Math.max(xm, 0.1)) * 40;
    const cands = dots.filter((d) => !d.packed).sort((a, b) => prio(b) - prio(a)).slice(0, 34);
    const boxes: { x: number; y: number; w: number; h: number }[] = [];
    const onDot = (b: { x: number; y: number; w: number; h: number }, self: Dot) =>
      dots.some((o) => o !== self && !o.packed && o.x + o.rad > b.x && o.x - o.rad < b.x + b.w && o.y + o.rad > b.y && o.y - o.rad < b.y + b.h);
    const hit = (b: { x: number; y: number; w: number; h: number }, self: Dot) =>
      b.x < M.l - GUT || b.x + b.w > M.l + pw + GUT || b.y < M.t || b.y + b.h > M.t + ph ||
      boxes.some((o) => b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y) || onDot(b, self);
    const out: { coin: string; text: string; x: number; y: number; fav: boolean; anchor: "start" | "middle" | "end" }[] = [];
    for (const d of cands) {
      const fav = favs.includes(d.r.coin);
      // Off-scale coins carry their real move, since their x no longer shows it.
      const text = d.clamped ? `${d.r.coin} ${pctTxt(d.chg)}` : d.r.coin;
      const lw = labelW(text, fav), lh = FONT + 3;
      const slots = d.clamped === 1
        ? [{ x: d.x - d.rad - 4 - lw, y: d.y - lh / 2, a: "end" as const }, { x: d.x - d.rad - 4 - lw, y: d.y - lh - 2, a: "end" as const }, { x: d.x - d.rad - 4 - lw, y: d.y + 2, a: "end" as const }]
        : d.clamped === -1
          ? [{ x: d.x + d.rad + 4, y: d.y - lh / 2, a: "start" as const }, { x: d.x + d.rad + 4, y: d.y - lh - 2, a: "start" as const }, { x: d.x + d.rad + 4, y: d.y + 2, a: "start" as const }]
          : [
            { x: d.x - lw / 2, y: d.y - d.rad - lh - 2, a: "middle" as const },
            { x: d.x - lw / 2, y: d.y + d.rad + 2, a: "middle" as const },
            { x: d.x + d.rad + 4, y: d.y - lh / 2, a: "start" as const },
            { x: d.x - d.rad - 4 - lw, y: d.y - lh / 2, a: "end" as const },
          ];
      for (const s of slots) {
        const b = { x: s.x, y: s.y, w: lw, h: lh };
        if (hit(b, d)) continue;
        boxes.push(b);
        out.push({ coin: d.r.coin, text, fav, anchor: s.a, x: s.a === "middle" ? s.x + lw / 2 : s.a === "start" ? s.x : s.x + lw, y: s.y + lh - 4 });
        break;
      }
    }
    return out;
  }, [dots, favs, noteCoins, selected, pw, ph, xm]);

  const nearest = (mx: number, my: number) => {
    let best: Dot | null = null, bd = Infinity;
    for (const d of dots) {
      const dist = Math.hypot(d.x - mx, d.y - my) - d.rad;
      if (dist < bd) { bd = dist; best = d; }
    }
    return best && bd <= 10 ? best.r.coin : null;
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const next = nearest(e.clientX - box.left, e.clientY - box.top);
    if (next !== hover) setHover(next);
  };

  const focus = hover ?? selected;
  const hv = hover ? dots.find((d) => d.r.coin === hover) ?? null : null;
  const sel = selected ? rows.find((r) => r.coin === selected) ?? null : null;
  const selDot = selected ? dots.find((d) => d.r.coin === selected) ?? null : null;

  // Straight trails: the focused coin, or the top 3 Notable when nothing is focused.
  const trailCoins = new Set<string>();
  if (focus) trailCoins.add(focus);
  else notes.slice(0, 3).forEach((n) => trailCoins.add(n.coin));

  const step = niceStep(xm);
  const xTicks: number[] = [];
  for (let v = -Math.floor(xm / step) * step; v <= xm + 1e-9; v += step) xTicks.push(+v.toFixed(4));
  const x0 = xOf(0), y0 = yOf(0);
  const total = base.length || 1;

  return (
    <div className="relative flex-1 min-h-[540px] flex gap-2 overflow-hidden">
      <div className="flex-1 min-w-0 flex flex-col ds-card-panel overflow-hidden">
        {/* Controls */}
        <div className="h-12 shrink-0 flex items-center gap-2 px-4 border-b border-border overflow-x-auto whitespace-nowrap">
          <div className="flex items-center h-8 shrink-0 rounded-lg border border-border-strong p-0.5" title="Price-change window">
            {(["1h", "4h", "24h"] as Win[]).map((v) => (
              <button key={v} onClick={() => pickWin(v)} className={cn("h-full px-2.5 rounded-md text-[12.5px] font-medium", win === v ? "bg-elevated-2 text-sel" : "text-txt-muted hover:text-txt-primary")}>{v}</button>
            ))}
          </div>
          <span className="w-px h-5 bg-border mx-1.5 shrink-0" />
          {ZONES.map((z) => {
            const off = zonesOff.includes(z.id);
            return (
              <button
                key={z.id}
                onClick={() => toggleZone(z.id)}
                title={off ? `Show ${z.label}` : `Hide ${z.label}`}
                className={cn(
                  "h-8 px-3 rounded-full border text-[12.5px] font-medium inline-flex items-center gap-2 shrink-0 transition-colors",
                  off ? "border-border text-txt-dim" : "border-border-strong text-txt-secondary hover:text-txt-primary"
                )}
              >
                <span className="w-2 h-2 rounded-full" style={{ background: z.c, opacity: off ? 0.3 : chipDot(z.id) }} />
                {z.label}
                <span className={cn("ds-num", off ? "text-txt-dim" : "text-txt-muted")}>{zoneCounts[z.id]}</span>
              </button>
            );
          })}
          <button
            onClick={() => setPanelOpen((o) => !o)}
            className={cn("xl:hidden ml-auto h-8 px-3 rounded-full border text-[12.5px] font-medium shrink-0", panelOpen ? "bg-elevated-2 border-border-strong text-txt-primary" : "border-border-strong text-txt-secondary hover:text-txt-primary")}
          >
            Notable · {notes.length}
          </button>
          <button
            onClick={toggleAll}
            title="Coins with no tracked wallets read on funding alone"
            className={cn("xl:ml-auto h-8 px-3 rounded-full border text-[12.5px] font-medium shrink-0", showAll ? "bg-elevated-2 border-border-strong text-sel" : "border-border text-txt-muted hover:text-txt-primary")}
          >
            Funding-only {showAll ? "shown" : `hidden${hiddenNoWallets ? ` · ${hiddenNoWallets}` : ""}`}
          </button>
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
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                const c = nearest(e.clientX - box.left, e.clientY - box.top);
                setSelected(c && c !== selected ? c : null);
              }}
              onDoubleClick={() => hover && onOpen(hover)}
            >
              <defs>
                {[UP_HEX, DN_HEX].map((c) => (
                  <radialGradient key={c} id={`halo${c.slice(1)}`}>
                    <stop offset="0%" stopColor={c} stopOpacity="0.28" />
                    <stop offset="100%" stopColor={c} stopOpacity="0" />
                  </radialGradient>
                ))}
              </defs>

              {/* Zone shading */}
              {ZONES.map((z) => z.a > 0 && (
                <rect key={z.id} x={M.l} y={yOf(z.hi)} width={pw} height={yOf(z.lo) - yOf(z.hi)} fill={z.c} fillOpacity={zonesOff.includes(z.id) ? z.a * 0.3 : z.a} />
              ))}
              {/* Gutters for off-scale coins */}
              <rect x={M.l - GUT} y={M.t} width={GUT - 4} height={ph} fill="#FFFFFF" fillOpacity="0.015" rx="4" />
              <rect x={M.l + pw + 4} y={M.t} width={GUT - 4} height={ph} fill="#FFFFFF" fillOpacity="0.015" rx="4" />

              {/* Grid */}
              {[60, 20, -20, -60].map((v) => (
                <line key={v} x1={M.l} x2={M.l + pw} y1={yOf(v)} y2={yOf(v)} stroke="#FFFFFF" strokeOpacity="0.05" strokeDasharray="3 4" />
              ))}
              {[100, 60, 20, 0, -20, -60, -100].map((v) => (
                <text key={`y${v}`} x={M.l - GUT - 8} y={yOf(v) + 4} textAnchor="end" fontSize="12" fill="#6B6B72" className="ds-num">{posTxt(v)}</text>
              ))}
              {xTicks.map((t) => (
                <text key={`x${t}`} x={xOf(t)} y={M.t + ph + 22} textAnchor="middle" fontSize="12" fill={t === 0 ? "#9B9BA0" : "#6B6B72"} className="ds-num">
                  {t === 0 ? "0%" : `${t > 0 ? "+" : ""}${+t.toFixed(2)}%`}
                </text>
              ))}
              <line x1={M.l} x2={M.l + pw} y1={y0} y2={y0} stroke="#FFFFFF" strokeOpacity="0.14" />
              <line x1={x0} x2={x0} y1={M.t} y2={M.t + ph} stroke="#FFFFFF" strokeOpacity="0.14" />
              {Math.abs(mkt) >= 0.05 && (
                <g pointerEvents="none">
                  <line x1={xOf(mkt)} x2={xOf(mkt)} y1={M.t} y2={M.t + ph} stroke="#9B9BA0" strokeOpacity="0.35" strokeDasharray="4 4" />
                  <text x={xOf(mkt) + (mkt >= 0 ? 6 : -6)} y={M.t + 14} textAnchor={mkt >= 0 ? "start" : "end"} fontSize="11.5" fill="#9B9BA0" fillOpacity="0.8">mkt {pctTxt(mkt)}</text>
                </g>
              )}
              {/* Two corner tags — the disagreement quadrants */}
              <text x={M.l + 12} y={M.t + 20} fontSize="12" fontWeight={500} fill="#9B9BA0" fillOpacity={focus ? 0.3 : 0.75}>Longs under water</text>
              <text x={M.l + pw - 12} y={M.t + ph - 12} textAnchor="end" fontSize="12" fontWeight={500} fill="#9B9BA0" fillOpacity={focus ? 0.3 : 0.75}>Rising against shorts</text>

              {/* Straight trails */}
              {dots.map((d) => {
                if (!d.start || !trailCoins.has(d.r.coin)) return null;
                if (Math.hypot(d.x - d.start.x, d.y - d.start.y) < d.rad + 4) return null;
                const c = dotColor(d.r.positioning);
                const strong = focus === d.r.coin;
                return (
                  <g key={`t${d.r.coin}`} pointerEvents="none" opacity={strong ? 0.9 : 0.5}>
                    <line x1={d.start.x} y1={d.start.y} x2={d.x} y2={d.y} stroke={c} strokeWidth={strong ? 1.8 : 1.4} strokeDasharray={strong ? undefined : "4 3"} strokeLinecap="round" />
                    <circle cx={d.start.x} cy={d.start.y} r={3} style={{ fill: "var(--color-bg-base)" }} stroke={c} strokeWidth="1.4" />
                  </g>
                );
              })}

              {/* Halos */}
              {dots.filter((d) => Math.abs(d.r.positioning) >= 60 && !d.noWallets).map((d) => (
                <circle key={`h${d.r.coin}`} cx={d.x} cy={d.y} r={d.rad * 2.4} fill={`url(#halo${dotColor(d.r.positioning).slice(1)})`} opacity={focus && focus !== d.r.coin ? 0.25 : 1} />
              ))}

              {/* Dots */}
              {dots.map((d) => {
                const c = dotColor(d.r.positioning);
                const dim = focus && focus !== d.r.coin;
                const a = (d.packed ? 0.45 : dotAlpha(d.r.positioning)) * (dim ? 0.35 : 1);
                return d.noWallets ? (
                  <circle key={d.r.coin} cx={d.x} cy={d.y} r={d.rad} style={{ fill: "var(--color-bg-base)" }} stroke={c} strokeOpacity={a} strokeWidth="1.3" />
                ) : (
                  <circle key={d.r.coin} cx={d.x} cy={d.y} r={d.rad} fill={c} fillOpacity={a} stroke="#070709" strokeWidth={d.packed ? 1 : 1.5} />
                );
              })}

              {/* Labels */}
              {labels.map((l) => (
                <text key={`l${l.coin}`} x={l.x} y={l.y} textAnchor={l.anchor} fontSize={FONT} fontWeight={600} fill="#EDEDEF"
                  fillOpacity={focus && focus !== l.coin ? 0.28 : 0.92}
                  style={{ paintOrder: "stroke", stroke: "var(--color-bg-base)", strokeWidth: 3, strokeLinejoin: "round" }}>
                  {l.fav && <tspan fill="#F5B83D">★ </tspan>}
                  {l.text}
                </text>
              ))}

              {selDot && <circle cx={selDot.x} cy={selDot.y} r={selDot.rad + 4} fill="none" stroke="#EDEDEF" strokeWidth="1.8" pointerEvents="none" />}
              {hv && hv !== selDot && <circle cx={hv.x} cy={hv.y} r={hv.rad + 3} fill="none" stroke="#EDEDEF" strokeOpacity="0.7" strokeWidth="1.3" pointerEvents="none" />}
            </svg>
          )}

          {hv && hv.r.coin !== selected && <HoverCard d={hv} w={w} h={h} />}
        </div>

        <div className="h-9 shrink-0 flex items-center gap-5 px-5 border-t border-border text-[12.5px] text-txt-muted whitespace-nowrap overflow-hidden">
          <span>Across: price change in {win} · Up: positioning · Size: open interest</span>
          <span className="ml-auto ds-num">
            {dots.length} markets{waiting > 0 && <> · {waiting} waiting for {win} history</>} · click to select, double-click to open
          </span>
        </div>
      </div>

      {/* Side panel */}
      <div className={cn(
        "w-[320px] shrink-0 flex-col gap-2 overflow-hidden xl:flex xl:static xl:p-0 xl:bg-transparent xl:border-0 xl:shadow-none",
        panelOpen ? "flex absolute right-2 top-14 bottom-2 z-30 p-2 rounded-xl bg-void border border-border-strong shadow-2xl" : "hidden"
      )}>
        {/* Market read */}
        <div className="ds-card-panel shrink-0 px-5 py-4">
          <div className="flex items-center mb-3">
            <span className="text-[14px] font-semibold text-txt-primary">Market</span>
            <span className="ml-auto text-[12.5px] text-txt-muted">last {win}</span>
            <button onClick={() => setPanelOpen(false)} title="Close" className="xl:hidden ml-2 w-6 h-6 rounded-md flex items-center justify-center text-txt-muted hover:text-txt-primary hover:bg-elevated">
              <X size={13} />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 mb-3.5">
            <div>
              <div className="text-[12px] text-txt-muted mb-0.5">Median move</div>
              <div className="ds-num text-[18px] font-semibold"><Pct v={mkt} /></div>
            </div>
            <div>
              <div className="text-[12px] text-txt-muted mb-0.5">Avg positioning</div>
              <div className={cn("ds-num text-[18px] font-semibold", avgPos == null ? "text-txt-muted" : posCls(avgPos))}>{avgPos == null ? "—" : posTxt(avgPos)}</div>
            </div>
          </div>
          <div className="flex h-2 rounded-full overflow-hidden gap-[2px]">
            {ZONES.map((z) => zoneCounts[z.id] > 0 && (
              <div key={z.id} title={`${z.label} · ${zoneCounts[z.id]}`} style={{ width: `${(zoneCounts[z.id] / total) * 100}%`, background: z.c, opacity: z.id === "n" ? 0.45 : z.a > 0.05 ? 1 : 0.6 }} />
            ))}
          </div>
          <div className="mt-2 flex justify-between text-[12px] text-txt-muted ds-num">
            <span className="text-[#0ECB81]">{Math.round(((zoneCounts.sl + zoneCounts.ll) / total) * 100)}% long</span>
            <span>{Math.round((zoneCounts.n / total) * 100)}% neutral</span>
            <span className="text-[#F6465D]">{Math.round(((zoneCounts.ss + zoneCounts.ls) / total) * 100)}% short</span>
          </div>
          {sharpsShortShare != null && (
            <p className="mt-3 pt-3 border-t border-border text-[12.5px] text-txt-muted leading-[1.5]">
              Sharps net short on <span className="ds-num text-txt-secondary">{Math.round(sharpsShortShare * 100)}%</span> of coins, so a short read is the norm right now.
            </p>
          )}
        </div>

        {/* Selected coin */}
        {sel && <SelectedCard r={sel} d={selDot} win={win} mkt={mkt} fund={fund} fav={favs.includes(sel.coin)} onOpen={onOpen} onClose={() => setSelected(null)} />}

        {/* Notable */}
        <div className="ds-card-panel flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="h-11 shrink-0 flex items-center px-5 border-b border-border">
            <span className="text-[14px] font-semibold text-txt-primary">Notable</span>
          </div>
          <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1.5">
            {notes.length === 0 ? (
              <p className="px-3 py-3 text-[13px] text-txt-muted leading-[1.6]">
                Nothing stands out in the last {win}: no coin is moving hard against its positioning, and no well-tracked coin shifted 20+ points.
              </p>
            ) : notes.map((n) => (
              <button
                key={n.coin}
                onMouseEnter={() => setHover(n.coin)}
                onMouseLeave={() => setHover(null)}
                onClick={() => setSelected(n.coin === selected ? null : n.coin)}
                className={cn("text-left rounded-lg border px-3.5 py-3 transition-colors", selected === n.coin || hover === n.coin ? "bg-elevated border-border-strong" : "bg-panel/40 border-border hover:bg-elevated")}
              >
                <div className="flex items-center gap-2">
                  <TokenIcon symbol={n.coin} size={18} />
                  <span className="text-[14px] font-semibold text-txt-primary">{n.coin}</span>
                  <span className="ml-auto ds-num text-[13.5px] font-semibold"><Pct v={n.move} /></span>
                </div>
                <p className={cn("mt-1.5 text-[13.5px] font-medium", KIND_CLS[n.kind])}>{n.head}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {n.chips.map((c) => (
                    <span key={c} className="h-6 px-2 rounded-md bg-elevated-2 text-[12px] text-txt-secondary ds-num inline-flex items-center">{c}</span>
                  ))}
                </div>
                {n.detail && <p className="mt-2 text-[12.5px] text-txt-muted">{n.detail}</p>}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function SelectedCard({ r, d, win, mkt, fund, fav, onOpen, onClose }: {
  r: ScreenerRow; d: Dot | null; win: Win; mkt: number; fund: FundUnit; fav: boolean; onOpen: (coin: string) => void; onClose: () => void;
}) {
  const chg = chgFor(r, win);
  const row = (k: string, v: React.ReactNode) => (
    <div className="flex items-baseline justify-between gap-4 h-[25px] text-[13px]">
      <span className="text-txt-muted">{k}</span>
      <span className="ds-num text-right">{v}</span>
    </div>
  );
  return (
    <div className="ds-card-panel shrink-0 px-5 py-4">
      <div className="flex items-center gap-2.5 mb-3">
        <TokenIcon symbol={r.coin} size={24} />
        <span className="text-[16px] font-semibold text-txt-primary">{r.coin}</span>
        {fav && <Star weight="fill" className="w-3.5 h-3.5 text-warning" />}
        <span className="ml-auto ds-num text-[14px] text-txt-primary">{price(r.price)}</span>
        <button onClick={onClose} title="Clear selection" className="w-7 h-7 -mr-1.5 rounded-md flex items-center justify-center text-txt-muted hover:text-txt-primary hover:bg-elevated">
          <X size={14} />
        </button>
      </div>
      {row(`Price ${win}`, <span>{chg == null ? "—" : <Pct v={chg} />}<span className="ml-1.5 text-txt-muted">mkt {pctTxt(mkt)}</span></span>)}
      {row("Positioning", (
        <span className={cn("font-semibold", posCls(r.positioning))}>
          {posTxt(r.positioning)}
          {d?.shift != null && d.shift !== 0 && <span className="ml-1.5 font-normal text-txt-muted">{posTxt(d.shift)} in {win}</span>}
        </span>
      ))}
      {row("Sharps", <Lean net={r.sharpsNet} n={r.sharpsN} />)}
      {row("Donors", <Lean net={r.donorsNet} n={r.donorsN} />)}
      {row("vs mkt", signed(r.relative))}
      {row(`Funding ${fund === "apr" ? "APR" : fund}`, <span className="text-txt-secondary">{fundingText(r, fund)}</span>)}
      {row("Open interest", <span className="text-txt-primary">{usd(r.oiUsd)}</span>)}
      {row(`OI ${win}`, <Pct v={oiChgFor(r, win)} />)}
      <button
        onClick={() => onOpen(r.coin)}
        className="mt-3 w-full h-9 rounded-lg border border-border-strong bg-elevated-2 text-[13px] font-medium text-txt-primary hover:bg-elevated inline-flex items-center justify-center gap-2"
      >
        Open in Terminal <ArrowRight size={14} />
      </button>
    </div>
  );
}

function HoverCard({ d, w, h }: { d: Dot; w: number; h: number }) {
  const CW = 220, CH = 112;
  const left = d.x + d.rad + 14 + CW > w - 8 ? d.x - d.rad - 14 - CW : d.x + d.rad + 14;
  const top = Math.max(8, Math.min(h - CH - 8, d.y - CH / 2));
  const r = d.r;
  return (
    <div className="pointer-events-none absolute z-20 rounded-xl border border-white/[0.12] bg-popover shadow-2xl px-3.5 py-3 text-[13px]" style={{ left, top, width: CW }}>
      <div className="flex items-center gap-2 mb-2">
        <TokenIcon symbol={r.coin} size={18} />
        <span className="text-[14px] font-semibold text-txt-primary">{r.coin}</span>
        <span className="ml-auto ds-num"><Pct v={d.chg} /></span>
      </div>
      <div className="flex justify-between h-[22px]"><span className="text-txt-muted">Positioning</span><span className={cn("ds-num font-semibold", posCls(r.positioning))}>{posTxt(r.positioning)}</span></div>
      <div className="flex justify-between h-[22px]"><span className="text-txt-muted">Sharps</span><span className="ds-num"><Lean net={r.sharpsNet} n={r.sharpsN} /></span></div>
      <div className="flex justify-between h-[22px]"><span className="text-txt-muted">Open interest</span><span className="ds-num text-txt-primary">{usd(r.oiUsd)}</span></div>
    </div>
  );
}
