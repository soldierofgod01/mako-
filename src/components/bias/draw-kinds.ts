// Every drawing tool, one definition each: how many points it takes, how it
// draws, where it can be grabbed, and how a handle drag reshapes it.
// Grouping / order in the toolbar follows OpenMarket (see draw-toolbar.tsx).

import { volumeProfile, type VolumeProfile } from "@/lib/bias/chart-math";
import type { Candle } from "@/lib/bias/engine";
import { profileEdge, rowAlpha, snapRow } from "./profile-paint";
import {
  arrowHead, dashArray, distToPoly, distToSeg, dot, extendSeg, far, fillPoly, fmtSpan, GREEN, HIT, inBox, inPoly, line, pill, poly, RED,
  rgba, signedPct, solid, tag, tagFit, text, textBlock, FONT,
  type AvwapBand, type DrawKind, type DrawOpts, type DrawStyle, type Drawing, type FibLevel, type FrvpStat, type Kit, type LevelStyle, type Pt, type Scr,
} from "./draw-core";

type C = CanvasRenderingContext2D;

export interface KindDef {
  label: string;
  /** fixed point count; "poly" = click points, double-click / Enter to finish; "free" = press-drag path; "one" = one click builds it */
  points: number | "poly" | "free" | "one";
  textual?: boolean;
  /** show colour swatches / width+dash in the selection bar */
  colors?: boolean;
  widths?: boolean;
  style?: () => DrawStyle;
  opts?: () => DrawOpts | undefined;
  /** Prices to tag on the price axis. */
  axis?: (d: Drawing, selected: boolean, k: Kit | null) => number[];
  timeAxis?: (d: Drawing) => number[];
  draw: (ctx: C, k: Kit, d: Drawing, s: Scr[], sel: boolean) => void;
  /** Painted under the candles (filled areas). */
  under?: (ctx: C, k: Kit, d: Drawing, s: Scr[], sel: boolean) => void;
  hit: (k: Kit, d: Drawing, s: Scr[], x: number, y: number) => boolean;
  handles?: (k: Kit, d: Drawing, s: Scr[]) => Scr[];
  apply?: (k: Kit, d: Drawing, h: number, cur: Pt) => void;
  editAt?: (k: Kit, d: Drawing, s: Scr[]) => Scr;
  create?: (k: Kit, pt: Pt, at: Scr) => Pt[];
}

// ── defaults ──────────────────────────────────────────────────────
const WHITE = "#EDEDEF", BLUE = "#60A5FA", AMBER = "#F5B841", GREY = "#9B9BA3";
const st = (color = WHITE, width = 1.5): DrawStyle => ({ color, width, dash: false });
export const TEXT_PX = { s: 11.5, m: 13, l: 16 } as const;

// OpenMarket's level list; the 0–1 retracements are on by default.
export const FIB_DEFAULT: FibLevel[] = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.414, 1.618, 2, 2.272, 2.414, 2.618, 3, 3.272, 3.414, 3.618, 4, 4.236, 4.272, 4.414, 4.618, 4.764].map((v) => ({ v, on: v <= 1 }));
/** Per-level colours when "Colour each level" is on (TradingView / OpenMarket palette). */
export function levelColor(v: number): string {
  const m: [number, string][] = [[0, "#9B9BA3"], [0.236, "#F23645"], [0.382, "#FF9800"], [0.5, "#4CAF50"], [0.618, "#089981"], [0.786, "#00BCD4"], [1, "#9B9BA3"], [1.272, "#2962FF"], [1.414, "#7E57C2"], [1.618, "#2962FF"], [2, "#9C27B0"], [2.618, "#F23645"], [3.618, "#9C27B0"], [4.236, "#E91E63"]];
  let best = m[0]; for (const e of m) if (Math.abs(e[0] - v) < Math.abs(best[0] - v)) best = e;
  return Math.abs(best[0] - v) < 1e-6 ? best[1] : ["#2962FF", "#7E57C2", "#9C27B0", "#E91E63", "#F23645"][Math.floor(v) % 5];
}
export const FIBEXT_DEFAULT: FibLevel[] = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618, 2, 2.618].map((v) => ({ v, on: [0, 0.618, 1, 1.272, 1.618, 2.618].includes(v) }));
export const FIB_KEYS = { fib: "mako:draw:fibDefault:v1", fibext: "mako:draw:fibextDefault:v1", fibchannel: "mako:draw:fibDefault:v1" } as const;
function loadLevels(key: string, fallback: FibLevel[]): FibLevel[] {
  try {
    const arr = JSON.parse(localStorage.getItem(key) ?? "null") as FibLevel[] | null;
    if (Array.isArray(arr) && arr.every((l) => typeof l.v === "number" && isFinite(l.v))) return arr;
  } catch { /* ignore */ }
  return fallback.map((l) => ({ ...l }));
}
export const POS_DEFAULT_KEY = "mako:draw:posDefault:v1";
function loadPos(): DrawOpts {
  try {
    const v = JSON.parse(localStorage.getItem(POS_DEFAULT_KEY) ?? "null") as { account?: number; riskPct?: number } | null;
    if (v) return { account: typeof v.account === "number" && v.account > 0 ? v.account : undefined, riskPct: typeof v.riskPct === "number" ? v.riskPct : 1 };
  } catch { /* ignore */ }
  return { riskPct: 1 };
}

// ── shared helpers ────────────────────────────────────────────────
/** Price on the line a→b at time t (in bar-index space, so it holds across timeframes). */
function priceOn(k: Kit, a: Pt, b: Pt, t: number) {
  const la = k.logical(a.t), lb = k.logical(b.t), lt = k.logical(t);
  if (la == null || lb == null || lt == null || Math.abs(lb - la) < 1e-9) return a.p;
  return a.p + ((b.p - a.p) * (lt - la)) / (lb - la);
}
function scrOf(k: Kit, p: Pt): Scr | null {
  const x = k.x(p.t), y = k.y(p.p);
  return x == null || y == null ? null : { x, y };
}
/** A label above a swing high, below a swing low. */
/** Patterns squeezed into a few pixels (e.g. drawn on 30m, viewed on 1D) skip their labels so they don't pile up. */
function roomy(s: Scr[]) {
  if (s.length < 2) return true;
  const xs = s.map((q) => q.x);
  return Math.max(...xs) - Math.min(...xs) >= 18 * s.length;
}
function swingLabel(ctx: C, s: Scr[], i: number, label: string, color: string) {
  if (!roomy(s)) return;
  const p = s[i];
  const nb = [s[i - 1], s[i + 1]].filter(Boolean) as Scr[];
  const high = nb.length ? nb.every((q) => p.y <= q.y) : true;
  text(ctx, label, p.x, p.y + (high ? -12 : 13), color, "center", 12, 600);
}
const lineHit = (s: Scr[], x: number, y: number, closed = false) => distToPoly(x, y, s, closed) <= HIT;
function ratio(a: number, b: number) { return Math.abs(b) > 1e-12 ? Math.abs(a / b) : 0; }
function textBox(ctx: C, txt: string, px: number) {
  ctx.font = `500 ${px}px ${FONT}`;
  return { w: ctx.measureText(txt).width, h: px + 10 };
}
function approxW(txt: string, px: number) { return Math.max(30, txt.length * px * 0.58); }

/** Shared fib-family level painter: OpenMarket options (colour each level, opacity, label size / position / format). */
function fibLines(ctx: C, k: Kit, d: Drawing, levels: { v: number; price: number; c?: string }[], x0: number, x1: number, labelLeft: boolean) {
  const o = d.opts ?? {};
  const each = !!o.colorEach;
  const fa = o.fillAlpha ?? 0.05;
  const px = TEXT_PX[o.labelPx ?? "s"];
  const colOf = (lv: { v: number; c?: string }) => (each ? lv.c ?? levelColor(lv.v) : null);
  let prev: { y: number; c: string | null } | null = null;
  const labels: { y: number; txt: string; col: string; pri: number }[] = [];
  levels.forEach((lv, i) => {
    const y = k.y(lv.price);
    if (y == null) return;
    const is618 = Math.abs(lv.v - 0.618) < 1e-9, key = !each && (is618 || Math.abs(lv.v - 0.5) < 1e-9);
    const c = colOf(lv);
    if (o.fill !== false && prev != null && (each || i % 2 === 1)) {
      ctx.fillStyle = rgba(c ?? d.style.color, each ? fa * 1.6 : fa);
      ctx.fillRect(x0, Math.min(prev.y, y), x1 - x0, Math.abs(y - prev.y));
    }
    line(ctx, { ...d.style, color: c ?? (key ? AMBER : d.style.color) }, x0, y, x1, y, key || c ? 0.9 : 0.75);
    const num = o.fmtPct ? `${+(lv.v * 100).toFixed(1)}%` : `${lv.v}`;
    const txt = o.labels === false ? (o.prices === false ? "" : k.fmt(lv.price)) : o.prices === false ? num : `${num}  ${k.fmt(lv.price)}`;
    if (txt) labels.push({ y, txt, col: c ? rgba(c, 0.95) : key ? "rgba(245,184,65,0.95)" : "rgba(200,200,206,0.85)", pri: is618 ? 3 : Math.abs(lv.v - 0.5) < 1e-9 ? 2 : lv.v === 0 || lv.v === 1 ? 1 : 0 });
    prev = { y, c };
  });
  // Labels that would overlap are skipped: 0.618 wins, then 0.5, then 0 / 1, then the rest.
  const placed: number[] = [];
  const pos = o.labelPos ?? "left";
  for (const l of [...labels].sort((a, b) => b.pri - a.pri)) {
    if (placed.some((py) => Math.abs(py - l.y) < px + 2)) continue;
    placed.push(l.y);
    ctx.font = `${o.bold ? 700 : 500} ${px}px ${FONT}`;
    const fitsLeft = x0 - 8 - ctx.measureText(l.txt).width >= 0;
    if (o.labelPos == null && labelLeft && fitsLeft) text(ctx, l.txt, x0 - 6, l.y, l.col, "right", px, o.bold ? 700 : 500);
    else if (pos === "left") text(ctx, l.txt, x0 + 4, l.y - px * 0.6, l.col, "left", px, o.bold ? 700 : 500);
    else if (pos === "right") text(ctx, l.txt, x1 - 4, l.y - px * 0.6, l.col, "right", px, o.bold ? 700 : 500);
    else text(ctx, l.txt, (x0 + x1) / 2, l.y - px * 0.6, l.col, "center", px, o.bold ? 700 : 500);
  }
}
const onLevels = (d: Drawing, fallback: FibLevel[]) => (d.opts?.levels ?? fallback).filter((l) => l.on).sort((a, b) => a.v - b.v);

export const AV_BANDS = (): AvwapBand[] => [{ on: false, m: 1 }, { on: false, m: 2 }, { on: false, m: 3 }];
/** Bands, reading the old on/off "±1σ / ±2σ" saves too. */
export function avBands(o: DrawOpts): AvwapBand[] {
  if (o.avBands?.length) return o.avBands;
  return o.bands ? [{ on: true, m: 1 }, { on: true, m: 2 }, { on: false, m: 3 }] : AV_BANDS();
}

// ── computations (cached per drawing) ─────────────────────────────
function cached<T>(k: Kit, id: string, key: string, make: () => T): T {
  const hit = k.cache.get(id);
  if (hit && hit.key === key) return hit.v as T;
  const v = make();
  k.cache.set(id, { key, v });
  return v;
}
function barRange(k: Kit, t0: number, t1: number) {
  const la = k.logical(t0), lb = k.logical(t1);
  if (la == null || lb == null) return null;
  const i0 = Math.max(0, Math.ceil(Math.min(la, lb) - 1e-6)), i1 = Math.min(k.candles.length - 1, Math.floor(Math.max(la, lb) + 1e-6));
  return i1 >= i0 ? { i0, i1 } : null;
}
export function frvpProfile(k: Kit, d: Drawing): VolumeProfile | null {
  const r = barRange(k, d.pts[0].t, d.pts[1].t);
  if (!r || r.i1 - r.i0 < 1) return null;
  const c = k.candles;
  const o = d.opts ?? {};
  const rows = o.rows ?? 48;
  const step = o.rowsMode === "ticks" && o.tick && o.tick > 0 ? o.tick : undefined;
  const va = (o.va ?? 70) / 100;
  const key = `${c[r.i0].t}|${c[r.i1].t}|${r.i1 - r.i0}|${c[r.i1].c}|${c[r.i1].v}|${rows}|${step}|${va}|${k.flow?.size ?? 0}`;
  return cached(k, d.id, key, () => volumeProfile(c.slice(r.i0, r.i1 + 1), rows, k.flow, { va, step }));
}
function regression(k: Kit, d: Drawing) {
  const r = barRange(k, d.pts[0].t, d.pts[1].t);
  if (!r || r.i1 - r.i0 < 2) return null;
  const c = k.candles;
  const key = `${c[r.i0].t}|${c[r.i1].t}|${c[r.i1].c}`;
  return cached(k, d.id, key, () => {
    const n = r.i1 - r.i0 + 1;
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) { const y = c[r.i0 + i].c; sx += i; sy += y; sxx += i * i; sxy += i * y; }
    const slope = (n * sxy - sx * sy) / Math.max(1e-12, n * sxx - sx * sx);
    const icpt = (sy - slope * sx) / n;
    let ss = 0;
    for (let i = 0; i < n; i++) { const e = c[r.i0 + i].c - (icpt + slope * i); ss += e * e; }
    return { t0: c[r.i0].t, t1: c[r.i1].t, p0: icpt, p1: icpt + slope * (n - 1), sd: Math.sqrt(ss / n) };
  });
}
function avwapSeries(k: Kit, d: Drawing) {
  const c = k.candles;
  const l = k.logical(d.pts[0].t);
  if (l == null || !c.length) return [];
  const i0 = Math.max(0, Math.round(l));
  const last = c[c.length - 1];
  const src = d.opts?.src ?? "hlc3";
  const key = `${c[i0]?.t}|${c.length}|${last.c}|${last.v}|${src}`;
  const price = (x: Candle) => (src === "close" ? x.c : src === "hl2" ? (x.h + x.l) / 2 : src === "ohlc4" ? (x.o + x.h + x.l + x.c) / 4 : (x.h + x.l + x.c) / 3);
  return cached(k, d.id, key, () => {
    const out: { t: number; v: number; sd: number }[] = [];
    let pv = 0, pv2 = 0, vol = 0;
    for (let i = i0; i < c.length; i++) {
      const tp = price(c[i]);
      pv += tp * c[i].v; pv2 += tp * tp * c[i].v; vol += c[i].v;
      if (vol > 0) { const v = pv / vol; out.push({ t: c[i].t, v, sd: Math.sqrt(Math.max(0, pv2 / vol - v * v)) }); }
    }
    return out;
  });
}

// ── tools ─────────────────────────────────────────────────────────

export const KINDS: Record<DrawKind, KindDef> = {
  // ── LINES ──
  trend: lineKind("Trend line", "none"),
  ray: lineKind("Ray", "right"),
  extended: lineKind("Extended line", "both"),
  info: lineKind("Info line", "none", ["change", "pct", "bars", "time", "angle"]),
  angle: {
    label: "Trend angle", points: 2, colors: true, widths: true,
    draw: (ctx, k, d, s) => {
      if (s.length < 2) return;
      const [a, b] = s;
      line(ctx, d.style, a.x, a.y, b.x, b.y);
      line(ctx, { ...d.style, dash: true, width: 1 }, a.x, a.y, a.x + 48, a.y, 0.6);
      const ang = Math.atan2(b.y - a.y, b.x - a.x);
      ctx.strokeStyle = rgba(d.style.color, 0.7);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(a.x, a.y, 30, Math.min(0, ang), Math.max(0, ang));
      ctx.stroke();
      text(ctx, `${((-ang * 180) / Math.PI).toFixed(1)}°`, a.x + 52, a.y + (ang < 0 ? -9 : 9), "rgba(237,237,239,0.95)", "left", 11.5, 600);
    },
    hit: (k, d, s, x, y) => distToSeg(x, y, s[0].x, s[0].y, s[1].x, s[1].y) <= HIT,
  },
  hline: {
    label: "Horizontal line", points: 1, colors: true, widths: true, opts: () => ({ axisLabel: true }),
    axis: (d) => (d.opts?.axisLabel === false ? [] : [d.pts[0].p]),
    draw: (ctx, k, d, s) => { line(ctx, d.style, 0, s[0].y, k.W, s[0].y); hText(ctx, k, d, 0, k.W, s[0].y); },
    hit: (k, d, s, x, y) => Math.abs(y - s[0].y) <= HIT,
  },
  hray: {
    label: "Horizontal ray", points: 1, colors: true, widths: true, opts: () => ({ axisLabel: true }),
    axis: (d) => (d.opts?.axisLabel === false ? [] : [d.pts[0].p]),
    draw: (ctx, k, d, s) => { line(ctx, d.style, s[0].x, s[0].y, k.W, s[0].y); hText(ctx, k, d, s[0].x, k.W, s[0].y); },
    hit: (k, d, s, x, y) => x >= s[0].x - HIT && Math.abs(y - s[0].y) <= HIT,
  },
  vline: {
    label: "Vertical line", points: 1, colors: true, widths: true,
    timeAxis: (d) => [d.pts[0].t],
    draw: (ctx, k, d, s) => line(ctx, d.style, s[0].x, 0, s[0].x, k.H),
    hit: (k, d, s, x) => Math.abs(x - s[0].x) <= HIT,
  },
  cross: {
    label: "Cross line", points: 1, colors: true, widths: true, opts: () => ({ axisLabel: true }),
    axis: (d) => (d.opts?.axisLabel === false ? [] : [d.pts[0].p]),
    timeAxis: (d) => [d.pts[0].t],
    draw: (ctx, k, d, s) => { line(ctx, d.style, 0, s[0].y, k.W, s[0].y); line(ctx, d.style, s[0].x, 0, s[0].x, k.H); },
    hit: (k, d, s, x, y) => Math.abs(y - s[0].y) <= HIT || Math.abs(x - s[0].x) <= HIT,
  },

  // ── CHANNELS ──
  channel: {
    label: "Parallel channel", points: 3, colors: true, widths: true, opts: () => ({ fill: true, extend: "none" }),
    draw: (ctx, k, d, s, sel) => {
      if (s.length < 3) { if (s.length === 2) line(ctx, d.style, s[0].x, s[0].y, s[1].x, s[1].y); return; }
      const [a, b, c] = d.pts;
      const off = c.p - priceOn(k, a, b, c.t);
      const a2 = scrOf(k, { t: a.t, p: a.p + off }), b2 = scrOf(k, { t: b.t, p: b.p + off });
      const am = scrOf(k, { t: a.t, p: a.p + off / 2 }), bm = scrOf(k, { t: b.t, p: b.p + off / 2 });
      if (!a2 || !b2 || !am || !bm) return;
      const ext = d.opts?.extend ?? "none";
      const [p1, q1] = extendSeg(s[0], s[1], ext, k.W), [p2, q2] = extendSeg(a2, b2, ext, k.W), [pm, qm] = extendSeg(am, bm, ext, k.W);
      if (d.opts?.fill !== false) fillShape(ctx, d, [p1, q1, q2, p2], sel ? 0.1 : 0.07);
      line(ctx, d.style, p1.x, p1.y, q1.x, q1.y);
      line(ctx, d.style, p2.x, p2.y, q2.x, q2.y);
      line(ctx, { ...d.style, dash: true, width: 1 }, pm.x, pm.y, qm.x, qm.y, 0.6);
    },
    hit: (k, d, s, x, y) => {
      const [a, b, c] = d.pts;
      const off = c.p - priceOn(k, a, b, c.t);
      const a2 = scrOf(k, { t: a.t, p: a.p + off }), b2 = scrOf(k, { t: b.t, p: b.p + off });
      if (!a2 || !b2) return false;
      return distToSeg(x, y, s[0].x, s[0].y, s[1].x, s[1].y) <= HIT || distToSeg(x, y, a2.x, a2.y, b2.x, b2.y) <= HIT || (d.opts?.fill !== false && inPoly(x, y, [s[0], s[1], b2, a2]));
    },
    handles: (k, d, s) => {
      const [a, b, c] = d.pts;
      const off = c.p - priceOn(k, a, b, c.t);
      const mid = scrOf(k, { t: (a.t + b.t) / 2, p: priceOn(k, a, b, (a.t + b.t) / 2) + off });
      return [s[0], s[1], mid ?? s[2]];
    },
    apply: (k, d, h, cur) => { if (h === 2) d.pts[2] = { t: (d.pts[0].t + d.pts[1].t) / 2, p: cur.p }; else d.pts[h] = cur; },
  },
  regression: {
    label: "Regression trend", points: 2, colors: true, widths: true, style: () => st(BLUE, 1.5), opts: () => ({ dev: 2, fill: true }),
    draw: (ctx, k, d, s, sel) => {
      const r = regression(k, d);
      if (!r) { if (s.length === 2) line(ctx, { ...d.style, dash: true }, s[0].x, s[0].y, s[1].x, s[1].y, 0.5); return; }
      const dev = (d.opts?.dev ?? 2) * r.sd;
      const P = (t: number, p: number) => scrOf(k, { t, p });
      const c0 = P(r.t0, r.p0), c1 = P(r.t1, r.p1), u0 = P(r.t0, r.p0 + dev), u1 = P(r.t1, r.p1 + dev), l0 = P(r.t0, r.p0 - dev), l1 = P(r.t1, r.p1 - dev);
      if (!c0 || !c1 || !u0 || !u1 || !l0 || !l1) return;
      if (d.opts?.fill !== false) fillShape(ctx, d, [u0, u1, l1, l0], sel ? 0.1 : 0.06);
      line(ctx, d.style, c0.x, c0.y, c1.x, c1.y);
      line(ctx, { ...d.style, width: 1 }, u0.x, u0.y, u1.x, u1.y, 0.7);
      line(ctx, { ...d.style, width: 1 }, l0.x, l0.y, l1.x, l1.y, 0.7);
    },
    hit: (k, d, s, x, y) => {
      const r = regression(k, d);
      if (!r) return false;
      const dev = (d.opts?.dev ?? 2) * r.sd;
      const u0 = scrOf(k, { t: r.t0, p: r.p0 + dev }), u1 = scrOf(k, { t: r.t1, p: r.p1 + dev }), l0 = scrOf(k, { t: r.t0, p: r.p0 - dev }), l1 = scrOf(k, { t: r.t1, p: r.p1 - dev });
      return !!(u0 && u1 && l0 && l1) && (inPoly(x, y, [u0, u1, l1, l0]) || distToPoly(x, y, [u0, u1, l1, l0], true) <= HIT);
    },
    handles: (k, d, s) => {
      const r = regression(k, d);
      const a = r ? scrOf(k, { t: r.t0, p: r.p0 }) : null, b = r ? scrOf(k, { t: r.t1, p: r.p1 }) : null;
      return [a ?? s[0], b ?? s[1]];
    },
    apply: (k, d, h, cur) => { d.pts[h] = { t: cur.t, p: d.pts[h].p }; },
  },
  flattop: {
    label: "Flat top / bottom", points: 3, colors: true, widths: true, opts: () => ({ fill: true }),
    draw: (ctx, k, d, s, sel) => {
      if (s.length < 3) { if (s.length === 2) line(ctx, d.style, s[0].x, s[0].y, s[1].x, s[1].y); return; }
      const yc = s[2].y;
      if (d.opts?.fill !== false) fillShape(ctx, d, [s[0], s[1], { x: s[1].x, y: yc }, { x: s[0].x, y: yc }], sel ? 0.1 : 0.07);
      line(ctx, d.style, s[0].x, s[0].y, s[1].x, s[1].y);
      line(ctx, d.style, s[0].x, yc, s[1].x, yc);
    },
    hit: (k, d, s, x, y) => distToSeg(x, y, s[0].x, s[0].y, s[1].x, s[1].y) <= HIT || (x >= Math.min(s[0].x, s[1].x) - HIT && x <= Math.max(s[0].x, s[1].x) + HIT && Math.abs(y - s[2].y) <= HIT),
    handles: (k, d, s) => [s[0], s[1], { x: (s[0].x + s[1].x) / 2, y: s[2].y }],
    apply: (k, d, h, cur) => { if (h === 2) d.pts[2] = { t: (d.pts[0].t + d.pts[1].t) / 2, p: cur.p }; else d.pts[h] = cur; },
  },
  disjoint: {
    label: "Disjoint channel", points: 4, colors: true, widths: true, opts: () => ({ fill: true }),
    draw: (ctx, k, d, s, sel) => {
      if (s.length >= 2) line(ctx, d.style, s[0].x, s[0].y, s[1].x, s[1].y);
      if (s.length >= 4) {
        if (d.opts?.fill !== false) fillShape(ctx, d, [s[0], s[1], s[3], s[2]], sel ? 0.1 : 0.07);
        line(ctx, d.style, s[2].x, s[2].y, s[3].x, s[3].y);
      } else if (s.length === 3) dot(ctx, s[2], d.style.color);
    },
    hit: (k, d, s, x, y) => distToSeg(x, y, s[0].x, s[0].y, s[1].x, s[1].y) <= HIT || distToSeg(x, y, s[2].x, s[2].y, s[3].x, s[3].y) <= HIT || (d.opts?.fill !== false && inPoly(x, y, [s[0], s[1], s[3], s[2]])),
  },
  pitchfork: {
    label: "Pitchfork", points: 3, colors: true, widths: true, opts: () => ({ fill: true }),
    draw: (ctx, k, d, s, sel) => {
      if (s.length < 3) { poly(ctx, d.style, s); return; }
      const [a, b, c] = s;
      const m = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
      const dir = { x: m.x - a.x, y: m.y - a.y };
      const fb = far(b, { x: b.x + dir.x, y: b.y + dir.y }, k.W), fc = far(c, { x: c.x + dir.x, y: c.y + dir.y }, k.W), fm = far(a, m, k.W);
      if (d.opts?.fill !== false) fillShape(ctx, d, [b, fb, fc, c], sel ? 0.08 : 0.05);
      line(ctx, d.style, a.x, a.y, fm.x, fm.y);
      line(ctx, d.style, b.x, b.y, fb.x, fb.y);
      line(ctx, d.style, c.x, c.y, fc.x, fc.y);
      line(ctx, { ...d.style, width: 1 }, b.x, b.y, c.x, c.y, 0.7);
    },
    hit: (k, d, s, x, y) => {
      const [a, b, c] = s;
      const m = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
      const dir = { x: m.x - a.x, y: m.y - a.y };
      const fb = far(b, { x: b.x + dir.x, y: b.y + dir.y }, k.W), fc = far(c, { x: c.x + dir.x, y: c.y + dir.y }, k.W), fm = far(a, m, k.W);
      return distToSeg(x, y, a.x, a.y, fm.x, fm.y) <= HIT || distToSeg(x, y, b.x, b.y, fb.x, fb.y) <= HIT || distToSeg(x, y, c.x, c.y, fc.x, fc.y) <= HIT || distToSeg(x, y, b.x, b.y, c.x, c.y) <= HIT;
    },
  },

  // ── FIBONACCI ──
  fib: {
    label: "Fib retracement", points: 2, colors: true, widths: true, style: () => st(GREY, 1),
    opts: () => ({ extend: "none", levels: loadLevels(FIB_KEYS.fib, FIB_DEFAULT), prices: true, fill: true, reverse: false }),
    draw: (ctx, k, d, s) => {
      if (s.length < 2) return;
      const g = fibGeom(k, d, s);
      fibLines(ctx, k, d, g.levels, g.x0, g.x1, g.x0 > 90);
      line(ctx, { ...d.style, dash: true }, s[0].x, s[0].y, s[1].x, s[1].y, 0.45);
    },
    hit: (k, d, s, x, y) => {
      const g = fibGeom(k, d, s);
      if (x >= g.x0 - HIT && x <= g.x1 + HIT) for (const lv of g.levels) { const ly = k.y(lv.price); if (ly != null && Math.abs(y - ly) <= HIT) return true; }
      return distToSeg(x, y, s[0].x, s[0].y, s[1].x, s[1].y) <= HIT;
    },
  },
  fibext: {
    label: "Trend-based fib extension", points: 3, colors: true, widths: true, style: () => st(GREY, 1),
    opts: () => ({ levels: loadLevels(FIB_KEYS.fibext, FIBEXT_DEFAULT), prices: true, fill: true }),
    draw: (ctx, k, d, s) => {
      poly(ctx, { ...d.style, dash: true }, s, false, 0.5);
      if (s.length < 3) return;
      const [a, b, c] = d.pts;
      const x0 = s[2].x, x1 = s[2].x + Math.max(80, Math.abs(s[1].x - s[0].x));
      fibLines(ctx, k, d, onLevels(d, FIBEXT_DEFAULT).map((l) => ({ v: l.v, c: l.c, price: c.p + (b.p - a.p) * l.v })), x0, x1, false);
    },
    hit: (k, d, s, x, y) => {
      if (distToPoly(x, y, s) <= HIT) return true;
      const [a, b, c] = d.pts;
      const x0 = s[2].x, x1 = s[2].x + Math.max(80, Math.abs(s[1].x - s[0].x));
      if (x < x0 - HIT || x > x1 + HIT) return false;
      return onLevels(d, FIBEXT_DEFAULT).some((l) => { const ly = k.y(c.p + (b.p - a.p) * l.v); return ly != null && Math.abs(y - ly) <= HIT; });
    },
  },
  fibchannel: {
    label: "Fib channel", points: 3, colors: true, widths: true, style: () => st(GREY, 1),
    opts: () => ({ levels: loadLevels(FIB_KEYS.fibchannel, FIB_DEFAULT), prices: false, fill: true }),
    draw: (ctx, k, d, s) => {
      if (s.length < 3) { if (s.length === 2) line(ctx, d.style, s[0].x, s[0].y, s[1].x, s[1].y); return; }
      const [a, b, c] = d.pts;
      const off = c.p - priceOn(k, a, b, c.t);
      let prev: [Scr, Scr] | null = null;
      onLevels(d, FIB_DEFAULT).forEach((lv, i) => {
        const p = scrOf(k, { t: a.t, p: a.p + off * lv.v }), q = scrOf(k, { t: b.t, p: b.p + off * lv.v });
        if (!p || !q) return;
        const [pp, qq] = extendSeg(p, q, "right", k.W);
        if (d.opts?.fill !== false && prev && i % 2 === 1) fillPoly(ctx, d.style.color, [prev[0], prev[1], qq, pp], 0.05);
        const key = Math.abs(lv.v - 0.5) < 1e-9 || Math.abs(lv.v - 0.618) < 1e-9;
        line(ctx, { ...d.style, color: key ? AMBER : d.style.color }, pp.x, pp.y, qq.x, qq.y, 0.8);
        text(ctx, `${lv.v}`, p.x - 6, p.y, key ? "rgba(245,184,65,0.95)" : "rgba(200,200,206,0.85)", "right");
        prev = [pp, qq];
      });
    },
    hit: (k, d, s, x, y) => {
      const [a, b, c] = d.pts;
      const off = c.p - priceOn(k, a, b, c.t);
      return onLevels(d, FIB_DEFAULT).some((lv) => {
        const p = scrOf(k, { t: a.t, p: a.p + off * lv.v }), q = scrOf(k, { t: b.t, p: b.p + off * lv.v });
        if (!p || !q) return false;
        const [pp, qq] = extendSeg(p, q, "right", k.W);
        return distToSeg(x, y, pp.x, pp.y, qq.x, qq.y) <= HIT;
      });
    },
  },
  fibtime: {
    label: "Fib time zone", points: 2, colors: true, widths: true, style: () => st(BLUE, 1),
    draw: (ctx, k, d) => {
      const lines = fibTimeXs(k, d);
      lines.forEach(({ n, x }) => { line(ctx, d.style, x, 0, x, k.H, n === 0 || n === 1 ? 0.9 : 0.6); text(ctx, String(n), x + 4, k.H - 12, "rgba(200,200,206,0.85)", "left"); });
    },
    hit: (k, d, s, x) => fibTimeXs(k, d).some((l) => Math.abs(x - l.x) <= HIT),
  },
  fibfan: {
    label: "Fib speed resistance fan", points: 2, colors: true, widths: true, style: () => st(GREY, 1),
    draw: (ctx, k, d, s) => {
      if (s.length < 2) return;
      const [a, b] = d.pts;
      [1, 0.75, 0.618, 0.5, 0.382, 0.25].forEach((lv) => {
        const q = scrOf(k, { t: b.t, p: a.p + (b.p - a.p) * lv });
        if (!q) return;
        const f = far(s[0], q, k.W);
        const key = lv === 0.5 || lv === 0.618;
        line(ctx, { ...d.style, color: key ? AMBER : d.style.color }, s[0].x, s[0].y, f.x, f.y, key ? 0.9 : 0.7);
        text(ctx, `${lv}`, q.x + 6, q.y, key ? "rgba(245,184,65,0.95)" : "rgba(200,200,206,0.85)", "left");
      });
    },
    hit: (k, d, s, x, y) => {
      const [a, b] = d.pts;
      return [1, 0.75, 0.618, 0.5, 0.382, 0.25].some((lv) => {
        const q = scrOf(k, { t: b.t, p: a.p + (b.p - a.p) * lv });
        if (!q) return false;
        const f = far(s[0], q, k.W);
        return distToSeg(x, y, s[0].x, s[0].y, f.x, f.y) <= HIT;
      });
    },
  },

  // ── PATTERNS ──
  xabcd: {
    label: "XABCD pattern", points: 5, colors: true, widths: true, style: () => st(BLUE, 1.5),
    draw: (ctx, k, d, s, sel) => {
      if (s.length >= 3) fillPoly(ctx, d.style.color, s.slice(0, 3), sel ? 0.16 : 0.1);
      if (s.length >= 5) fillPoly(ctx, d.style.color, s.slice(2, 5), sel ? 0.16 : 0.1);
      poly(ctx, d.style, s);
      const p = d.pts.map((q) => q.p);
      const dashed = (i: number, j: number, r: number) => {
        if (!s[i] || !s[j]) return;
        line(ctx, { ...d.style, dash: true, width: 1 }, s[i].x, s[i].y, s[j].x, s[j].y, 0.55);
        if (roomy(s)) tag(ctx, r.toFixed(3), (s[i].x + s[j].x) / 2, (s[i].y + s[j].y) / 2, "rgba(237,237,239,0.95)", "center");
      };
      if (s.length >= 3) dashed(0, 2, ratio(p[2] - p[1], p[1] - p[0]));
      if (s.length >= 4) dashed(1, 3, ratio(p[3] - p[2], p[2] - p[1]));
      if (s.length >= 5) { dashed(2, 4, ratio(p[4] - p[3], p[3] - p[2])); dashed(0, 4, ratio(p[4] - p[1], p[1] - p[0])); }
      "XABCD".split("").forEach((l, i) => { if (s[i]) swingLabel(ctx, s, i, l, d.style.color); });
    },
    hit: (k, d, s, x, y) => lineHit(s, x, y) || inPoly(x, y, s.slice(0, 3)) || inPoly(x, y, s.slice(2, 5)),
  },
  abcd: {
    label: "ABCD pattern", points: 4, colors: true, widths: true, style: () => st(GREEN, 1.5),
    draw: (ctx, k, d, s) => {
      poly(ctx, d.style, s);
      const p = d.pts.map((q) => q.p);
      const dashed = (i: number, j: number, r: number) => {
        if (!s[i] || !s[j]) return;
        line(ctx, { ...d.style, dash: true, width: 1 }, s[i].x, s[i].y, s[j].x, s[j].y, 0.55);
        if (roomy(s)) tag(ctx, r.toFixed(3), (s[i].x + s[j].x) / 2, (s[i].y + s[j].y) / 2, "rgba(237,237,239,0.95)", "center");
      };
      if (s.length >= 3) dashed(0, 2, ratio(p[2] - p[1], p[1] - p[0]));
      if (s.length >= 4) dashed(1, 3, ratio(p[3] - p[2], p[2] - p[1]));
      "ABCD".split("").forEach((l, i) => { if (s[i]) swingLabel(ctx, s, i, l, d.style.color); });
    },
    hit: (k, d, s, x, y) => lineHit(s, x, y),
  },
  hs: {
    label: "Head and shoulders", points: 7, colors: true, widths: true, style: () => st(BLUE, 1.5),
    draw: (ctx, k, d, s, sel) => {
      if (s.length >= 7) fillPoly(ctx, d.style.color, s, sel ? 0.1 : 0.06);
      poly(ctx, d.style, s);
      if (s.length >= 5) {
        const [p, q] = extendSeg(s[2], s[4], "both", k.W);
        const x0 = s[0].x - 20, x1 = (s[6] ?? s[4]).x + 40;
        const yAt = (xx: number) => p.y + ((q.y - p.y) * (xx - p.x)) / ((q.x - p.x) || 1e-9);
        line(ctx, { ...d.style, width: 1 }, x0, yAt(x0), x1, yAt(x1), 0.8);
        if (roomy(s)) tagFit(ctx, k.W, "Neckline", x1 + 4, x1 - 4, yAt(x1), "rgba(200,200,206,0.9)");
      }
      ([[1, "Left shoulder"], [3, "Head"], [5, "Right shoulder"]] as const).forEach(([i, l]) => { if (s[i]) swingLabel(ctx, s, i, l, d.style.color); });
    },
    hit: (k, d, s, x, y) => lineHit(s, x, y) || inPoly(x, y, s),
  },
  tripattern: {
    label: "Triangle pattern", points: 4, colors: true, widths: true, style: () => st(AMBER, 1.5),
    draw: (ctx, k, d, s, sel) => {
      poly(ctx, d.style, s);
      if (s.length === 4) {
        const ix = intersect(s[0], s[2], s[1], s[3]);
        const end = ix && ix.x > s[3].x ? ix : null;
        const ac = end ?? far(s[0], s[2], k.W), bd = end ?? far(s[1], s[3], k.W);
        const lim = (p: Scr, q: Scr) => (end ? q : { x: Math.min(q.x, s[3].x + (s[3].x - s[0].x) * 0.5), y: p.y + ((q.y - p.y) * (Math.min(q.x, s[3].x + (s[3].x - s[0].x) * 0.5) - p.x)) / ((q.x - p.x) || 1e-9) });
        const e1 = lim(s[0], ac), e2 = lim(s[1], bd);
        fillPoly(ctx, d.style.color, [s[0], e1, e2, s[1]], sel ? 0.1 : 0.06);
        line(ctx, { ...d.style, width: 1 }, s[0].x, s[0].y, e1.x, e1.y, 0.8);
        line(ctx, { ...d.style, width: 1 }, s[1].x, s[1].y, e2.x, e2.y, 0.8);
      }
      "ABCD".split("").forEach((l, i) => { if (s[i]) swingLabel(ctx, s, i, l, d.style.color); });
    },
    hit: (k, d, s, x, y) => lineHit(s, x, y),
  },
  elliott5: {
    label: "Elliott impulse wave", points: 6, colors: true, widths: true, style: () => st(BLUE, 1.5),
    draw: (ctx, k, d, s) => { poly(ctx, d.style, s); ["(0)", "(1)", "(2)", "(3)", "(4)", "(5)"].forEach((l, i) => { if (s[i]) swingLabel(ctx, s, i, l, d.style.color); }); },
    hit: (k, d, s, x, y) => lineHit(s, x, y),
  },
  elliott3: {
    label: "Elliott correction wave", points: 4, colors: true, widths: true, style: () => st(RED, 1.5),
    draw: (ctx, k, d, s) => { poly(ctx, d.style, s); ["(0)", "(A)", "(B)", "(C)"].forEach((l, i) => { if (s[i]) swingLabel(ctx, s, i, l, d.style.color); }); },
    hit: (k, d, s, x, y) => lineHit(s, x, y),
  },

  // ── FORECASTING ──
  long: posKind(true),
  short: posKind(false),
  avwap: {
    label: "Anchored VWAP", points: 1, colors: true, widths: true, style: () => st(AMBER, 1.5), opts: () => ({ src: "hlc3", avBands: AV_BANDS(), bandFill: true }),
    draw: (ctx, k, d, s) => {
      const o = d.opts ?? {};
      const ser = avwapSeries(k, d);
      const pts = ser.map((r) => scrOf(k, { t: r.t, p: r.v })).filter(Boolean) as Scr[];
      const bands = avBands(o);
      bands.forEach((b, bi) => {
        if (!b.on) return;
        const up = ser.map((r) => scrOf(k, { t: r.t, p: r.v + b.m * r.sd })).filter(Boolean) as Scr[];
        const dn = ser.map((r) => scrOf(k, { t: r.t, p: r.v - b.m * r.sd })).filter(Boolean) as Scr[];
        if (o.bandFill && bi === bands.findIndex((x) => x.on) && up.length > 1) fillPoly(ctx, d.style.color, [...up, ...[...dn].reverse()], o.fillAlpha ?? 0.06);
        const a = bi === 0 ? 0.5 : bi === 1 ? 0.32 : 0.22;
        poly(ctx, { ...d.style, width: 1, dash: true }, up, false, a);
        poly(ctx, { ...d.style, width: 1, dash: true }, dn, false, a);
      });
      if (o.byDir && pts.length > 1) {
        // Rising / falling colours, segment by segment.
        for (let i = 1; i < pts.length; i++) {
          const rising = ser[i].v >= ser[i - 1].v;
          line(ctx, { ...d.style, color: rising ? o.upColor ?? GREEN : o.downColor ?? RED }, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
        }
      } else poly(ctx, d.style, pts);
      dot(ctx, pts[0] ?? s[0], d.style.color, 3.5); // the anchor sits where the VWAP starts, not where the click was
      const last = ser[ser.length - 1], lp = pts[pts.length - 1];
      if (last && lp) tagFit(ctx, k.W, `AVWAP ${k.fmt(last.v)}`, lp.x + 8, lp.x - 8, lp.y - (lp.x + 90 > k.W ? 14 : 0), solid(d.style.color));
    },
    hit: (k, d, s, x, y) => {
      const pts = avwapSeries(k, d).map((r) => scrOf(k, { t: r.t, p: r.v })).filter(Boolean) as Scr[];
      const a = pts[0] ?? s[0];
      return Math.hypot(x - a.x, y - a.y) <= HIT + 2 || distToPoly(x, y, pts) <= HIT;
    },
  },
  frvp: {
    label: "Fixed range volume profile", points: 2, colors: true, opts: FRVP_DEFAULT,
    under: (ctx, k, d, s, sel) => drawFrvp(ctx, k, d, s, sel, "under"),
    draw: (ctx, k, d, s, sel) => drawFrvp(ctx, k, d, s, sel, "over"),
    // A selected profile shows its levels on the price axis.
    axis: (d, selected, k) => {
      const prof = selected && k ? frvpProfile(k, d) : null;
      if (!prof) return [];
      const o = d.opts ?? {};
      return [...(o.poc?.on === false ? [] : [prof.poc]), ...(o.vah?.on === false ? [] : [prof.vah]), ...(o.val?.on === false ? [] : [prof.val])];
    },
    hit: (k, d, s, x, y) => {
      const prof = frvpProfile(k, d);
      if (!prof) return distToSeg(x, y, s[0].x, s[0].y, s[1].x, s[1].y) <= HIT;
      const yHi = k.y(prof.bins[prof.bins.length - 1].hi), yLo = k.y(prof.bins[0].lo);
      return yHi != null && yLo != null && x >= Math.min(s[0].x, s[1].x) - HIT && x <= Math.max(s[0].x, s[1].x) + HIT && y >= yHi - HIT && y <= yLo + HIT;
    },
    handles: (k, d, s) => {
      const prof = frvpProfile(k, d);
      const yHi = prof ? k.y(prof.bins[prof.bins.length - 1].hi) : null, yLo = prof ? k.y(prof.bins[0].lo) : null;
      const ym = yHi != null && yLo != null ? (yHi + yLo) / 2 : s[0].y;
      return [{ x: s[0].x, y: ym }, { x: s[1].x, y: ym }];
    },
    apply: (k, d, h, cur) => { d.pts[h] = { t: cur.t, p: d.pts[h].p }; },
  },
  prange: {
    label: "Price range", points: 2,
    draw: (ctx, k, d, s) => {
      if (s.length < 2) return;
      const [a, b] = s;
      const up = d.pts[1].p >= d.pts[0].p, col = up ? GREEN : RED;
      ctx.fillStyle = rgba(col, 0.12);
      ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      const mx = (a.x + b.x) / 2;
      line(ctx, st(col, 1), Math.min(a.x, b.x), a.y, Math.max(a.x, b.x), a.y, 0.8);
      line(ctx, st(col, 1), Math.min(a.x, b.x), b.y, Math.max(a.x, b.x), b.y, 0.8);
      line(ctx, st(col, 1.25), mx, a.y, mx, b.y);
      arrowHead(ctx, { x: mx, y: a.y }, { x: mx, y: b.y }, col, 9);
      const dp = d.pts[1].p - d.pts[0].p;
      pill(ctx, `${dp >= 0 ? "+" : "−"}${k.fmt(Math.abs(dp))}  (${signedPct((dp / d.pts[0].p) * 100)})`, mx, up ? Math.min(a.y, b.y) - 16 : Math.max(a.y, b.y) + 16, col);
    },
    hit: (k, d, s, x, y) => inBox(x, y, s[0], s[1]),
  },
  drange: {
    label: "Date range", points: 2,
    draw: (ctx, k, d, s) => {
      if (s.length < 2) return;
      const [a, b] = s;
      ctx.fillStyle = rgba(BLUE, 0.12);
      ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
      const my = (a.y + b.y) / 2;
      line(ctx, st(BLUE, 1), a.x, Math.min(a.y, b.y), a.x, Math.max(a.y, b.y), 0.8);
      line(ctx, st(BLUE, 1), b.x, Math.min(a.y, b.y), b.x, Math.max(a.y, b.y), 0.8);
      line(ctx, st(BLUE, 1.25), a.x, my, b.x, my);
      arrowHead(ctx, { x: a.x, y: my }, { x: b.x, y: my }, BLUE, 9);
      const la = k.logical(d.pts[0].t), lb = k.logical(d.pts[1].t);
      const bars = la != null && lb != null ? Math.round(Math.abs(lb - la)) : 0;
      pill(ctx, `${bars} bars, ${fmtSpan(d.pts[1].t - d.pts[0].t)}`, (a.x + b.x) / 2, Math.max(a.y, b.y) + 16, BLUE);
    },
    hit: (k, d, s, x, y) => inBox(x, y, s[0], s[1]),
  },
  measure: {
    label: "Date and price range", points: 2,
    draw: (ctx, k, d, s) => {
      if (s.length < 2) return;
      const [a, b] = s;
      const up = d.pts[1].p >= d.pts[0].p, col = up ? GREEN : RED;
      const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
      ctx.fillStyle = rgba(col, 0.14);
      ctx.fillRect(x0, y0, w, h);
      const mx = x0 + w / 2;
      line(ctx, st(col, 1), mx, a.y, mx, b.y, 0.9);
      line(ctx, st(col, 1), a.x, (a.y + b.y) / 2, b.x, (a.y + b.y) / 2, 0.5);
      const dp = d.pts[1].p - d.pts[0].p;
      const la = k.logical(d.pts[0].t), lb = k.logical(d.pts[1].t);
      const bars = la != null && lb != null ? Math.round(Math.abs(lb - la)) : 0;
      const l1 = `${dp >= 0 ? "+" : "−"}${k.fmt(Math.abs(dp))}  (${signedPct((dp / d.pts[0].p) * 100)})`;
      const l2 = `${bars} bars · ${fmtSpan(d.pts[1].t - d.pts[0].t)}`;
      ctx.font = `600 12px ${FONT}`;
      const bw = Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width) + 16;
      const by = up ? y0 - 44 : y0 + h + 6;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.roundRect(mx - bw / 2, by, bw, 38, 6);
      ctx.fill();
      text(ctx, l1, mx, by + 12, "#FFFFFF", "center", 12, 600);
      text(ctx, l2, mx, by + 27, "#FFFFFF", "center", 11.5, 500);
    },
    hit: (k, d, s, x, y) => inBox(x, y, s[0], s[1]),
  },

  // ── BRUSH ──
  brush: {
    label: "Brush", points: "free", colors: true, widths: true, style: () => st(WHITE, 2),
    draw: (ctx, k, d, s) => smooth(ctx, s, d.style.color, d.style.width, 1),
    hit: (k, d, s, x, y) => distToPoly(x, y, s) <= HIT + d.style.width / 2,
  },
  highlighter: {
    label: "Highlighter", points: "free", colors: true, style: () => st(AMBER, 14),
    draw: (ctx, k, d, s) => smooth(ctx, s, d.style.color, d.style.width, 0.3),
    hit: (k, d, s, x, y) => distToPoly(x, y, s) <= d.style.width / 2 + 2,
  },

  // ── SHAPES ──
  rect: {
    label: "Rectangle", points: 2, colors: true, widths: true, style: () => st(BLUE, 1), opts: () => ({ fill: true }),
    draw: (ctx, k, d, s, sel) => {
      if (s.length < 2) return;
      const o = d.opts ?? {};
      let x0 = Math.min(s[0].x, s[1].x), x1 = Math.max(s[0].x, s[1].x);
      const y0 = Math.min(s[0].y, s[1].y), y1 = Math.max(s[0].y, s[1].y);
      if (o.extend === "left" || o.extend === "both") x0 = 0;
      if (o.extend === "right" || o.extend === "both") x1 = k.W;
      if (o.fill !== false) { ctx.fillStyle = shapeFill(d, sel); ctx.fillRect(x0, y0, x1 - x0, y1 - y0); }
      stroke(ctx, d, () => ctx.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0, y1 - y0));
      if (o.midLine) line(ctx, { ...d.style, dash: true, width: 1 }, x0, (y0 + y1) / 2, x1, (y0 + y1) / 2, 0.6);
      boxText(ctx, d, { x0, x1, y0, y1 });
    },
    hit: (k, d, s, x, y) => {
      const o = d.opts ?? {};
      const a = { ...s[0] }, b = { ...s[1] };
      if (o.extend === "left" || o.extend === "both") { if (a.x < b.x) a.x = 0; else b.x = 0; }
      if (o.extend === "right" || o.extend === "both") { if (a.x > b.x) a.x = k.W; else b.x = k.W; }
      return o.fill !== false ? inBox(x, y, a, b) : distToPoly(x, y, [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], true) <= HIT;
    },
  },
  ellipse: {
    label: "Ellipse", points: 2, colors: true, widths: true, style: () => st(BLUE, 1), opts: () => ({ fill: true }),
    draw: (ctx, k, d, s, sel) => {
      if (s.length < 2) return;
      const cx = (s[0].x + s[1].x) / 2, cy = (s[0].y + s[1].y) / 2, rx = Math.abs(s[1].x - s[0].x) / 2, ry = Math.abs(s[1].y - s[0].y) / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
      if (d.opts?.fill !== false) { ctx.fillStyle = shapeFill(d, sel); ctx.fill(); }
      stroke(ctx, d, () => ctx.stroke());
      boxText(ctx, d, { x0: cx - rx, x1: cx + rx, y0: cy - ry, y1: cy + ry });
    },
    hit: (k, d, s, x, y) => {
      const cx = (s[0].x + s[1].x) / 2, cy = (s[0].y + s[1].y) / 2, rx = Math.max(1, Math.abs(s[1].x - s[0].x) / 2), ry = Math.max(1, Math.abs(s[1].y - s[0].y) / 2);
      const v = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      return d.opts?.fill !== false ? v <= 1.1 : Math.abs(Math.sqrt(v) - 1) * Math.min(rx, ry) <= HIT;
    },
  },
  circle: {
    label: "Circle", points: 2, colors: true, widths: true, style: () => st(BLUE, 1), opts: () => ({ fill: true }),
    draw: (ctx, k, d, s, sel) => {
      if (s.length < 2) return;
      const r = Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y);
      ctx.beginPath();
      ctx.arc(s[0].x, s[0].y, Math.max(1, r), 0, Math.PI * 2);
      if (d.opts?.fill !== false) { ctx.fillStyle = shapeFill(d, sel); ctx.fill(); }
      stroke(ctx, d, () => ctx.stroke());
      boxText(ctx, d, { x0: s[0].x - r, x1: s[0].x + r, y0: s[0].y - r, y1: s[0].y + r });
    },
    hit: (k, d, s, x, y) => {
      const r = Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y), dd = Math.hypot(x - s[0].x, y - s[0].y);
      return d.opts?.fill !== false ? dd <= r + HIT : Math.abs(dd - r) <= HIT;
    },
  },
  triangle: {
    label: "Triangle", points: 3, colors: true, widths: true, style: () => st(BLUE, 1), opts: () => ({ fill: true }),
    draw: (ctx, k, d, s, sel) => {
      if (s.length === 3 && d.opts?.fill !== false) { ctx.fillStyle = shapeFill(d, sel); ctx.beginPath(); ctx.moveTo(s[0].x, s[0].y); ctx.lineTo(s[1].x, s[1].y); ctx.lineTo(s[2].x, s[2].y); ctx.closePath(); ctx.fill(); }
      poly(ctx, d.style, s, s.length === 3, 0.85);
      if (s.length === 3) { const xs = s.map((q) => q.x), ys = s.map((q) => q.y); boxText(ctx, d, { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }); }
    },
    hit: (k, d, s, x, y) => distToPoly(x, y, s, true) <= HIT || (d.opts?.fill !== false && inPoly(x, y, s)),
  },
  polyline: {
    label: "Polyline", points: "poly", colors: true, widths: true,
    draw: (ctx, k, d, s) => poly(ctx, d.style, s),
    hit: (k, d, s, x, y) => lineHit(s, x, y),
  },

  // ── ARROWS ──
  arrowmarker: {
    label: "Arrow marker", points: 2, colors: true, style: () => st(BLUE, 1),
    draw: (ctx, k, d, s) => { if (s.length === 2) fillPoly(ctx, d.style.color, fatArrow(s[0], s[1]), 0.9); },
    hit: (k, d, s, x, y) => inPoly(x, y, fatArrow(s[0], s[1])),
  },
  arrow: lineKind("Arrow", "none", undefined, true),
  markleft: markKind("Arrow mark left", "left", WHITE),
  markright: markKind("Arrow mark right", "right", WHITE),
  markup: markKind("Arrow mark up", "up", GREEN),
  markdown: markKind("Arrow mark down", "down", RED),
  flag: {
    label: "Flag mark", points: 1, colors: true, style: () => st(RED, 1),
    draw: (ctx, k, d, s) => {
      const p = s[0];
      line(ctx, st(d.style.color, 1.5), p.x, p.y, p.x, p.y - 28);
      ctx.fillStyle = d.style.color;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 28); ctx.lineTo(p.x + 18, p.y - 23); ctx.lineTo(p.x, p.y - 17);
      ctx.closePath();
      ctx.fill();
    },
    hit: (k, d, s, x, y) => x >= s[0].x - HIT && x <= s[0].x + 20 && y >= s[0].y - 30 && y <= s[0].y + HIT,
  },

  // ── TEXT & NOTES ──
  text: {
    label: "Text", points: 1, textual: true, colors: true, opts: () => ({ size: "m", bg: false }),
    draw: (ctx, k, d, s, sel) => {
      const txt = d.text || "Text", px = TEXT_PX[d.opts?.size ?? "m"], a = s[0];
      const { w } = textBox(ctx, txt, px), bh = px + 8;
      if (d.opts?.bg) { ctx.fillStyle = "rgba(7,7,9,0.82)"; ctx.beginPath(); ctx.roundRect(a.x - 5, a.y - bh / 2, w + 10, bh, 4); ctx.fill(); }
      if (sel) { ctx.strokeStyle = rgba(d.style.color, 0.6); ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.strokeRect(a.x - 5.5, a.y - bh / 2 - 0.5, w + 11, bh + 1); ctx.setLineDash([]); }
      text(ctx, txt, a.x, a.y, d.text ? d.style.color : rgba(d.style.color, 0.5), "left", px, 500);
    },
    hit: (k, d, s, x, y) => { const px = TEXT_PX[d.opts?.size ?? "m"]; return x >= s[0].x - 4 && x <= s[0].x + approxW(d.text ?? "", px) + 10 && y >= s[0].y - px && y <= s[0].y + px * 0.7; },
    editAt: (k, d, s) => s[0],
  },
  note: {
    label: "Note", points: 1, textual: true, colors: true, style: () => st(BLUE, 1), opts: () => ({ size: "m" }),
    draw: (ctx, k, d, s, sel) => {
      const txt = d.text || "Note", px = TEXT_PX[d.opts?.size ?? "m"], a = s[0];
      const { w, h } = textBox(ctx, txt, px);
      ctx.fillStyle = "rgba(20,20,24,0.94)";
      ctx.beginPath(); ctx.roundRect(a.x, a.y - h / 2, w + 18, h, 6); ctx.fill();
      ctx.strokeStyle = rgba(d.style.color, sel ? 1 : 0.8); ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = d.style.color; ctx.fillRect(a.x, a.y - h / 2 + 3, 3, h - 6);
      text(ctx, txt, a.x + 10, a.y, d.text ? "#EDEDEF" : "rgba(237,237,239,0.5)", "left", px, 500);
    },
    hit: (k, d, s, x, y) => { const px = TEXT_PX[d.opts?.size ?? "m"]; return x >= s[0].x && x <= s[0].x + approxW(d.text ?? "Note", px) + 18 && Math.abs(y - s[0].y) <= (px + 10) / 2; },
    editAt: (k, d, s) => ({ x: s[0].x + 10, y: s[0].y }),
  },
  callout: {
    label: "Callout", points: 2, textual: true, colors: true, style: () => st(BLUE, 1), opts: () => ({ size: "m" }),
    draw: (ctx, k, d, s, sel) => {
      if (s.length < 2) return;
      const [a, b] = s;
      const txt = d.text || "Callout", px = TEXT_PX[d.opts?.size ?? "m"];
      const { w, h } = textBox(ctx, txt, px);
      const bx = b.x, by = b.y - h / 2, bw = w + 18;
      const cx = Math.max(bx + 10, Math.min(bx + bw - 10, a.x));
      const below = a.y > b.y;
      ctx.fillStyle = "rgba(20,20,24,0.94)";
      ctx.beginPath();
      ctx.moveTo(cx - 7, below ? by + h : by); ctx.lineTo(a.x, a.y); ctx.lineTo(cx + 7, below ? by + h : by);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = rgba(d.style.color, sel ? 1 : 0.8); ctx.lineWidth = 1; ctx.stroke();
      ctx.beginPath(); ctx.roundRect(bx, by, bw, h, 6); ctx.fill(); ctx.stroke();
      text(ctx, txt, bx + 9, b.y, d.text ? "#EDEDEF" : "rgba(237,237,239,0.5)", "left", px, 500);
    },
    hit: (k, d, s, x, y) => { const px = TEXT_PX[d.opts?.size ?? "m"], w = approxW(d.text ?? "Callout", px) + 18; return (x >= s[1].x && x <= s[1].x + w && Math.abs(y - s[1].y) <= (px + 10) / 2) || distToSeg(x, y, s[0].x, s[0].y, s[1].x + w / 2, s[1].y) <= HIT; },
    editAt: (k, d, s) => ({ x: s[1].x + 9, y: s[1].y }),
  },
  pricelabel: {
    label: "Price label", points: 1, colors: true, style: () => st(BLUE, 1),
    draw: (ctx, k, d, s) => {
      const a = s[0], txt = k.fmt(d.pts[0].p);
      ctx.font = `600 12px ${FONT}`;
      const w = ctx.measureText(txt).width + 16, bx = a.x + 8, by = a.y - 30;
      ctx.fillStyle = d.style.color;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(bx + 6, by + 22); ctx.lineTo(bx + 16, by + 22); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.roundRect(bx, by, w, 22, 5); ctx.fill();
      text(ctx, txt, bx + w / 2, by + 11, ["#EDEDEF", "#F5B841"].includes(d.style.color) ? "#0B0B0D" : "#FFFFFF", "center", 12, 600);
    },
    hit: (k, d, s, x, y) => x >= s[0].x - HIT && x <= s[0].x + 90 && y >= s[0].y - 32 && y <= s[0].y + HIT,
  },
  signpost: {
    label: "Signpost", points: 1, textual: true, colors: true, style: () => st(BLUE, 1), opts: () => ({ size: "m" }),
    draw: (ctx, k, d, s, sel) => {
      const a = s[0], txt = d.text || "Signpost", px = TEXT_PX[d.opts?.size ?? "m"];
      const { w, h } = textBox(ctx, txt, px);
      line(ctx, st(d.style.color, 1.5), a.x, a.y, a.x, a.y - 40);
      dot(ctx, a, d.style.color, 3);
      ctx.fillStyle = d.style.color;
      ctx.beginPath(); ctx.roundRect(a.x - (w + 16) / 2, a.y - 40 - h, w + 16, h, 6); ctx.fill();
      if (sel) { ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 1; ctx.stroke(); }
      text(ctx, txt, a.x, a.y - 40 - h / 2, ["#EDEDEF", "#F5B841"].includes(d.style.color) ? "#0B0B0D" : "#FFFFFF", "center", px, 600);
    },
    hit: (k, d, s, x, y) => { const px = TEXT_PX[d.opts?.size ?? "m"], w = approxW(d.text ?? "Signpost", px) + 16; return Math.abs(x - s[0].x) <= w / 2 && y >= s[0].y - 40 - px - 12 && y <= s[0].y + HIT; },
    editAt: (k, d, s) => ({ x: s[0].x - 40, y: s[0].y - 40 - (TEXT_PX[d.opts?.size ?? "m"] + 10) / 2 }),
  },
};

// ── generic style helpers (fill colour, stroke, text on drawings) ──
/** Fill: the custom fill colour (with its own opacity) or a faint wash of the line colour. */
function shapeFill(d: Drawing, sel: boolean) {
  const f = d.opts?.fillColor;
  return f ? rgba(f, sel ? 1.15 : 1) : rgba(d.style.color, sel ? 0.16 : 0.11);
}
function fillShape(ctx: C, d: Drawing, pts: Scr[], a: number) {
  const f = d.opts?.fillColor;
  if (f) { ctx.fillStyle = rgba(f, 1); ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y); ctx.closePath(); ctx.fill(); }
  else fillPoly(ctx, d.style.color, pts, a);
}
function stroke(ctx: C, d: Drawing, path: () => void) {
  ctx.strokeStyle = rgba(d.style.color, 0.85);
  ctx.lineWidth = d.style.width;
  ctx.setLineDash(dashArray(d.style));
  path();
  ctx.setLineDash([]);
}
function textOpts(d: Drawing) {
  const o = d.opts ?? {};
  return { color: o.textColor ?? solid(d.style.color === "#EDEDEF" ? "#EDEDEF" : d.style.color), px: o.textPx ?? 13, bold: o.bold, italic: o.italic };
}
/** Text inside a box (rectangle, ellipse, circle, triangle). */
function boxText(ctx: C, d: Drawing, box: { x0: number; x1: number; y0: number; y1: number }) {
  if (!d.text) return;
  const o = d.opts ?? {};
  textBlock(ctx, d.text, box, { ...textOpts(d), h: o.textH ?? "center", v: o.textV ?? "middle" });
}
/** Text along a horizontal line: left / centre / right, above / on / below. */
function hText(ctx: C, k: Kit, d: Drawing, x0: number, x1: number, y: number) {
  if (!d.text) return;
  const o = d.opts ?? {};
  const v = o.textV ?? "top";
  const t = textOpts(d);
  const lh = t.px * 1.3 * d.text.split("\n").length;
  const yy = v === "top" ? y - 4 - lh : v === "bottom" ? y + 4 : y - lh / 2;
  textBlock(ctx, d.text, { x0: x0 + 4, x1: x1 - 4, y0: yy, y1: yy + lh }, { ...t, h: o.textH ?? "right", v: "middle" });
}
const STAT_ORDER = ["change", "pct", "bars", "time", "angle"] as const;
function lineStats(k: Kit, d: Drawing, s: Scr[], keys: readonly string[]): string {
  if (!keys.length) return "";
  const [a, b] = d.pts;
  const dp = b.p - a.p;
  const la = k.logical(a.t), lb = k.logical(b.t);
  const parts: string[] = [];
  for (const key of STAT_ORDER) {
    if (!keys.includes(key)) continue;
    if (key === "change") parts.push(`${dp >= 0 ? "+" : "−"}${k.fmt(Math.abs(dp))}`);
    if (key === "pct") parts.push(signedPct((dp / a.p) * 100));
    if (key === "bars") parts.push(`${la != null && lb != null ? Math.round(Math.abs(lb - la)) : 0} bars`);
    if (key === "time") parts.push(fmtSpan(b.t - a.t));
    if (key === "angle") parts.push(`${((Math.atan2(-(s[1].y - s[0].y), s[1].x - s[0].x) * 180) / Math.PI).toFixed(1)}°`);
  }
  return parts.join("  ·  ");
}
/** Trend line family: extend, arrows, middle point, price labels, stats and text, like OpenMarket's trend line. */
function lineKind(label: string, ext: "none" | "right" | "both", stats?: string[], arrowEnd = false): KindDef {
  const defaults = (): DrawOpts => ({ extend: ext, ...(stats ? { stats: stats as DrawOpts["stats"], statsAlways: true } : {}), ...(arrowEnd ? { arrowEnd: true } : {}) });
  const seg = (k: Kit, d: Drawing, s: Scr[]) => extendSeg(s[0], s[1], d.opts?.extend ?? ext, k.W);
  return {
    label, points: 2, colors: true, widths: true,
    opts: defaults,
    draw: (ctx, k, d, s, sel) => {
      if (s.length < 2) return;
      const o: DrawOpts = { ...defaults(), ...(d.opts ?? {}) }; // drawings saved before these options existed
      const [p, q] = seg(k, d, s);
      line(ctx, d.style, p.x, p.y, q.x, q.y);
      const head = 8 + d.style.width * 2.5;
      if (o.arrowEnd) arrowHead(ctx, s[0], s[1], d.style.color, head);
      if (o.arrowStart) arrowHead(ctx, s[1], s[0], d.style.color, head);
      if (o.midPoint) dot(ctx, { x: (s[0].x + s[1].x) / 2, y: (s[0].y + s[1].y) / 2 }, d.style.color, 3.5);
      if (o.priceLabels) {
        const [l, r] = s[0].x <= s[1].x ? [0, 1] : [1, 0];
        tag(ctx, k.fmt(d.pts[l].p), s[l].x - 8, s[l].y, d.style.color === "#EDEDEF" ? undefined : solid(d.style.color), "right");
        tagFit(ctx, k.W, k.fmt(d.pts[r].p), s[r].x + 8, s[r].x - 8, s[r].y, d.style.color === "#EDEDEF" ? undefined : solid(d.style.color));
      }
      const st_ = lineStats(k, d, s, o.stats ?? []);
      if (st_ && (sel || o.statsAlways)) {
        const pos = o.statsPos ?? "auto";
        const at = pos === "left" ? s[0] : pos === "center" ? { x: (s[0].x + s[1].x) / 2, y: (s[0].y + s[1].y) / 2 } : s[1];
        if (pos === "center") tag(ctx, st_, at.x, at.y - 16, "rgba(237,237,239,0.95)", "center");
        else if (pos === "left") tag(ctx, st_, at.x - 8, at.y, "rgba(237,237,239,0.95)", "right");
        else tagFit(ctx, k.W, st_, at.x + 8, at.x - 8, at.y + (o.priceLabels ? -20 : 0));
      }
      if (d.text) {
        const t = textOpts(d);
        const h = o.textH ?? "center", v = o.textV ?? "top";
        const at = h === "left" ? s[0] : h === "right" ? s[1] : { x: (s[0].x + s[1].x) / 2, y: (s[0].y + s[1].y) / 2 };
        let ang = Math.atan2(s[1].y - s[0].y, s[1].x - s[0].x);
        if (ang > Math.PI / 2 || ang < -Math.PI / 2) ang += Math.PI; // keep text upright
        ctx.save();
        ctx.translate(at.x, at.y);
        ctx.rotate(ang);
        ctx.font = `${t.italic ? "italic " : ""}${t.bold ? 700 : 500} ${t.px}px ${FONT}`;
        ctx.textAlign = h === "left" ? (s[1].x >= s[0].x ? "left" : "right") : h === "right" ? (s[1].x >= s[0].x ? "right" : "left") : "center";
        ctx.textBaseline = v === "top" ? "bottom" : v === "bottom" ? "top" : "middle";
        ctx.fillStyle = t.color;
        ctx.fillText(d.text.replace(/\n/g, " "), 0, v === "top" ? -4 : v === "bottom" ? 4 : 0);
        ctx.restore();
      }
    },
    hit: (k, d, s, x, y) => { const [p, q] = seg(k, d, s); return distToSeg(x, y, p.x, p.y, q.x, q.y) <= HIT; },
  };
}

// ── tool builders / painters used above ──────────────────────────
function fibGeom(k: Kit, d: Drawing, s: Scr[]) {
  const o = d.opts ?? {};
  const [p0, p1] = o.reverse ? [d.pts[1].p, d.pts[0].p] : [d.pts[0].p, d.pts[1].p];
  let x0 = Math.min(s[0].x, s[1].x), x1 = Math.max(s[0].x, s[1].x);
  if (x1 - x0 < 24) x1 = x0 + 24;
  const ext = o.extend ?? "none";
  if (ext === "left" || ext === "both") x0 = 0;
  if (ext === "right" || ext === "both") x1 = k.W;
  const at = (v: number) => (o.logFib && p0 > 0 && p1 > 0 ? Math.exp(Math.log(p1) + (Math.log(p0) - Math.log(p1)) * v) : p1 + (p0 - p1) * v);
  return { levels: onLevels(d, FIB_DEFAULT).map((l) => ({ v: l.v, c: l.c, price: at(l.v) })), x0, x1 };
}
function fibTimeXs(k: Kit, d: Drawing) {
  const la = k.logical(d.pts[0].t), lb = k.logical(d.pts[1].t);
  if (la == null || lb == null) return [];
  const unit = Math.max(1, Math.round(Math.abs(lb - la))) * (lb >= la ? 1 : -1);
  const out: { n: number; x: number }[] = [];
  for (const n of [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89]) {
    const x = k.x(k.timeAt(Math.round(la) + n * unit));
    if (x != null && x >= -50 && x <= k.W + 50) out.push({ n, x });
  }
  return out;
}
function intersect(p1: Scr, p2: Scr, p3: Scr, p4: Scr): Scr | null {
  const d = (p1.x - p2.x) * (p3.y - p4.y) - (p1.y - p2.y) * (p3.x - p4.x);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((p1.x - p3.x) * (p3.y - p4.y) - (p1.y - p3.y) * (p3.x - p4.x)) / d;
  return { x: p1.x + t * (p2.x - p1.x), y: p1.y + t * (p2.y - p1.y) };
}
function smooth(ctx: C, s: Scr[], color: string, width: number, alpha: number) {
  if (s.length < 2) return;
  ctx.strokeStyle = rgba(color, alpha);
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(s[0].x, s[0].y);
  for (let i = 1; i < s.length - 1; i++) ctx.quadraticCurveTo(s[i].x, s[i].y, (s[i].x + s[i + 1].x) / 2, (s[i].y + s[i + 1].y) / 2);
  ctx.lineTo(s[s.length - 1].x, s[s.length - 1].y);
  ctx.stroke();
}
function fatArrow(a: Scr, b: Scr): Scr[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / len, uy = (b.y - a.y) / len, nx = -uy, ny = ux;
  const head = Math.min(22, len * 0.45), hw = 11, sw = 4.5;
  const hb = { x: b.x - ux * head, y: b.y - uy * head };
  return [
    { x: a.x + nx * sw, y: a.y + ny * sw }, { x: hb.x + nx * sw, y: hb.y + ny * sw }, { x: hb.x + nx * hw, y: hb.y + ny * hw }, b,
    { x: hb.x - nx * hw, y: hb.y - ny * hw }, { x: hb.x - nx * sw, y: hb.y - ny * sw }, { x: a.x - nx * sw, y: a.y - ny * sw },
  ];
}
function markKind(label: string, dir: "left" | "right" | "up" | "down", color: string): KindDef {
  const shape = (p: Scr) => {
    const L = 22, W = 9;
    const tip = { x: p.x + (dir === "left" ? 3 : dir === "right" ? -3 : 0), y: p.y + (dir === "up" ? 3 : dir === "down" ? -3 : 0) };
    const back = { x: tip.x + (dir === "left" ? L : dir === "right" ? -L : 0), y: tip.y + (dir === "up" ? L : dir === "down" ? -L : 0) };
    return fatArrowSized(back, tip, W);
  };
  return {
    label, points: 1, colors: true, style: () => st(color, 1),
    draw: (ctx, k, d, s) => fillPoly(ctx, d.style.color, shape(s[0]), 0.95),
    hit: (k, d, s, x, y) => inPoly(x, y, shape(s[0])) || Math.hypot(x - s[0].x, y - s[0].y) <= HIT,
  };
}
function fatArrowSized(a: Scr, b: Scr, hw: number): Scr[] {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / len, uy = (b.y - a.y) / len, nx = -uy, ny = ux;
  const head = len * 0.5, sw = hw * 0.42;
  const hb = { x: b.x - ux * head, y: b.y - uy * head };
  return [
    { x: a.x + nx * sw, y: a.y + ny * sw }, { x: hb.x + nx * sw, y: hb.y + ny * sw }, { x: hb.x + nx * hw, y: hb.y + ny * hw }, b,
    { x: hb.x - nx * hw, y: hb.y - ny * hw }, { x: hb.x - nx * sw, y: hb.y - ny * sw }, { x: a.x - nx * sw, y: a.y - ny * sw },
  ];
}

// Long / short position: points [entry, target, stop]; target/stop carry the right-edge time.
function posKind(up: boolean): KindDef {
  const geom = (s: Scr[]) => ({ x0: Math.min(s[0].x, s[1].x), x1: Math.max(s[0].x, s[1].x, s[0].x + 12), yE: s[0].y, yT: s[1].y, yS: s[2].y });
  return {
    label: up ? "Long position" : "Short position", points: "one", opts: loadPos,
    create: (k, pt, at) => {
      const sp = k.priceAt(at.y + (up ? 60 : -60));
      const stop = sp ?? pt.p * (up ? 0.99 : 1.01);
      const risk = Math.abs(pt.p - stop);
      const tEnd = k.timeAt(Math.round(k.logical(pt.t) ?? 0) + 20);
      return [pt, { t: tEnd, p: up ? pt.p + 2 * risk : pt.p - 2 * risk }, { t: tEnd, p: stop }];
    },
    handles: (k, d, s) => { const g = geom(s); return [{ x: g.x0, y: g.yE }, { x: g.x0, y: g.yT }, { x: g.x0, y: g.yS }, { x: g.x1, y: g.yE }]; },
    apply: (k, d, h, cur) => {
      const [e, t, sp] = d.pts;
      const eps = Math.abs(e.p) * 1e-5 || 1e-8;
      if (h === 0) {
        const lo = up ? sp.p + eps : t.p + eps, hi = up ? t.p - eps : sp.p - eps;
        d.pts[0] = { t: Math.min(cur.t, t.t - k.iv), p: Math.min(hi, Math.max(lo, cur.p)) };
      } else if (h === 1) d.pts[1] = { t: t.t, p: up ? Math.max(cur.p, e.p + eps) : Math.min(cur.p, e.p - eps) };
      else if (h === 2) d.pts[2] = { t: sp.t, p: up ? Math.min(cur.p, e.p - eps) : Math.max(cur.p, e.p + eps) };
      else { const tt = Math.max(cur.t, e.t + k.iv); d.pts[1] = { ...t, t: tt }; d.pts[2] = { ...sp, t: tt }; }
    },
    hit: (k, d, s, x, y) => { const g = geom(s); return x >= g.x0 - HIT && x <= g.x1 + HIT && y >= Math.min(g.yT, g.yS) - HIT && y <= Math.max(g.yT, g.yS) + HIT; },
    draw: (ctx, k, d, s, sel) => {
      const g = geom(s);
      const [E, T, S] = [d.pts[0].p, d.pts[1].p, d.pts[2].p];
      const o = d.opts ?? {};
      const w = g.x1 - g.x0;
      const fa = o.posAlpha ?? 0.16;
      ctx.fillStyle = rgba(GREEN, sel ? fa + 0.06 : fa);
      ctx.fillRect(g.x0, Math.min(g.yE, g.yT), w, Math.abs(g.yT - g.yE));
      ctx.fillStyle = rgba(RED, sel ? fa + 0.06 : fa);
      ctx.fillRect(g.x0, Math.min(g.yE, g.yS), w, Math.abs(g.yS - g.yE));
      line(ctx, { ...st(GREEN, 1), line: d.style.line }, g.x0, g.yT, g.x1, g.yT, 0.7);
      line(ctx, { ...st(RED, 1), line: d.style.line }, g.x0, g.yS, g.x1, g.yS, 0.7);
      line(ctx, { ...st(WHITE, d.style.width || 1.25), line: d.style.line }, g.x0, g.yE, g.x1, g.yE, 0.9);
      const risk = Math.abs(E - S), reward = Math.abs(T - E), rr = risk > 0 ? reward / risk : 0;
      const pct = (p: number) => ((p - E) / E) * 100;
      const usd = (v: number) => `${v >= 0 ? "+" : "−"}$${Math.abs(v) >= 1000 ? Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 }) : Math.abs(v).toFixed(2)}`;
      const qty = posQty(o, risk);
      const show = new Set(o.posLabels ?? ["target", "stop", "qty", "rr"]);
      const cx = g.x0 + w / 2;
      const mode = sel || o.posAlways || w >= 150 ? "full" : w >= 34 ? "short" : "none";
      if (mode === "none") return;
      const pts = (p: number) => (show.has("points") ? `  ${k.fmt(Math.abs(p - E))}` : "");
      const tL = mode === "short" ? signedPct(pct(T)) : `Target ${k.fmt(T)}  ${signedPct(pct(T))}${pts(T)}${qty != null ? `  ${usd(qty * reward)}` : ""}`;
      const sL = mode === "short" ? signedPct(pct(S)) : `Stop ${k.fmt(S)}  ${signedPct(pct(S))}${pts(S)}${qty != null ? `  ${usd(-qty * risk)}` : ""}`;
      if (show.has("target")) pill(ctx, tL, cx, up ? g.yT - 14 : g.yT + 14, rgba(GREEN, 0.92));
      if (show.has("stop")) pill(ctx, sL, cx, up ? g.yS + 14 : g.yS - 14, rgba(RED, 0.92));
      if (mode === "short") { if (show.has("rr")) pill(ctx, `${rr.toFixed(1)}R`, cx, g.yE, "rgba(20,20,24,0.92)", WHITE); return; }
      const last = k.candles[k.candles.length - 1];
      let mid = `${up ? "Long" : "Short"}${show.has("rr") ? ` · R:R ${rr.toFixed(2)}` : ""}`;
      if (last && last.t >= d.pts[0].t) mid += ` · Now ${signedPct(pct(last.c) * (up ? 1 : -1))}`;
      const above = g.yT < g.yE ? -1 : 1;
      const gap = Math.max(11, Math.min(13, Math.abs(g.yT - g.yE) / 2, Math.abs(g.yS - g.yE) / 2));
      pill(ctx, mid, cx, g.yE + above * gap, "rgba(20,20,24,0.92)", WHITE);
      if (qty != null && show.has("qty")) {
        const size = `Qty ${fmtQty(qty, o.qtyDp)} · $${(qty * E).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
        pill(ctx, size, cx, g.yE - above * gap, "rgba(20,20,24,0.92)", "#B8B8BE");
      }
    },
  };
}

/** Position size from the risk setting (% of account or fixed dollars), rounded down to the lot size. */
export function posQty(o: DrawOpts, risk: number): number | null {
  const riskUsd = o.riskIn === "usd" ? o.riskUsd ?? null : o.account && o.riskPct ? (o.account * o.riskPct) / 100 : null;
  if (riskUsd == null || !(risk > 0)) return null;
  let q = riskUsd / risk;
  if (o.lot && o.lot > 0) q = Math.floor(q / o.lot + 1e-9) * o.lot;
  return q;
}
export function fmtQty(q: number, dp?: number) {
  if (dp != null && dp >= 0) return q.toFixed(dp);
  return q >= 100 ? q.toFixed(0) : q >= 1 ? q.toFixed(2) : q.toPrecision(3);
}

export function FRVP_DEFAULT(): DrawOpts {
  return {
  rows: 48, rowsMode: "rows", va: 70, unit: "usd", display: "total", orient: "left", widthPct: 35, rangeCandle: "none",
  showValues: false, valueText: "volume", decimals: -1, boundary: false, box: true, bg: true,
  poc: { on: true, color: "#EDEDEF", label: true, naked: false },
  vah: { on: true, color: "#9B9BA3", label: true, naked: false },
  val: { on: true, color: "#9B9BA3", label: true, naked: false },
  frvpStats: [],
  };
}
function compact(v: number, dp: number) {
  const a = Math.abs(v), sgn = v < 0 ? "−" : "";
  const f = (x: number, suf: string) => `${sgn}${dp >= 0 ? x.toFixed(dp) : x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(2)}${suf}`;
  if (a >= 1e9) return f(a / 1e9, "B");
  if (a >= 1e6) return f(a / 1e6, "M");
  if (a >= 1e3) return f(a / 1e3, "K");
  return f(a, "");
}
/** x where a level drawn from the range's end is first traded through again (naked = untouched until then). */
function nakedEnd(k: Kit, iFrom: number, price: number) {
  const c = k.candles;
  for (let i = iFrom + 1; i < c.length; i++) if (c[i].l <= price && c[i].h >= price) return k.x(c[i].t) ?? k.W;
  return k.W;
}

function drawFrvp(ctx: C, k: Kit, d: Drawing, s: Scr[], sel: boolean, layer: "under" | "over") {
  const under = layer === "under";
  if (s.length < 2) return;
  const o: DrawOpts = { ...FRVP_DEFAULT(), ...(d.opts ?? {}) };
  const prof = frvpProfile(k, d);
  const x0 = Math.min(s[0].x, s[1].x), x1 = Math.max(s[0].x, s[1].x);
  if (!prof) { if (!under) line(ctx, { ...d.style, dash: true }, x0, s[0].y, x1, s[0].y, 0.6); return; }
  const yHi = k.y(prof.bins[prof.bins.length - 1].hi), yLo = k.y(prof.bins[0].lo);
  if (yHi == null || yLo == null) return;
  const r = barRange(k, d.pts[0].t, d.pts[1].t);

  // Range: boundary lines, background, border.
  if (under && o.bg !== false) {
    ctx.fillStyle = o.bgColor ? rgba(o.bgColor, 1) : rgba(d.style.color, 0.03); ctx.fillRect(x0, yHi, x1 - x0, yLo - yHi);
    // A second, fainter wash marks the value area.
    const ya = k.y(prof.vah), yb = k.y(prof.val);
    if (!o.bgColor && ya != null && yb != null) { ctx.fillStyle = rgba(d.style.color, 0.025); ctx.fillRect(x0, ya, x1 - x0, yb - ya); }
  }
  if (!under && o.boundary) { line(ctx, { color: d.style.color, width: 1, dash: true }, x0, 0, x0, k.H, 0.35); line(ctx, { color: d.style.color, width: 1, dash: true }, x1, 0, x1, k.H, 0.35); }
  const border = o.border ?? { on: o.box !== false, color: d.style.color, line: "dashed" as const, width: 1 };
  if (!under && (border.on || sel)) {
    ctx.strokeStyle = o.border ? rgba(border.color, sel ? 1 : 0.9) : rgba(d.style.color, sel ? 0.5 : 0.22);
    ctx.lineWidth = border.width;
    ctx.setLineDash(dashArray({ dash: false, line: border.line }));
    ctx.strokeRect(x0 + 0.5, yHi + 0.5, x1 - x0, yLo - yHi);
    ctx.setLineDash([]);
  }

  // Rows.
  const buyC = o.buyColor ?? k.theme.up, sellC = o.sellColor ?? k.theme.down;
  const maxW = Math.max(30, ((x1 - x0) * (o.widthPct ?? 35)) / 100);
  const right = o.orient === "right";
  const base = right ? x1 : x0, dir = right ? -1 : 1;
  const rect = (from: number, w: number, top: number, h: number) => ctx.fillRect(dir > 0 ? base + from : base - from - w, top, w, h);
  let maxV = 1, maxD = 1, maxSide = 1;
  for (const b of prof.bins) { maxV = Math.max(maxV, b.vol); maxD = Math.max(maxD, Math.abs(b.buy - b.sell)); maxSide = Math.max(maxSide, b.buy, b.sell); }
  const pocBin = prof.bins.findIndex((b) => prof.poc >= b.lo && prof.poc <= b.hi);
  const outline: Scr[] = [];
  const edge: { x: number; y: number; h: number }[] = [];
  const disp = o.display ?? "total";
  prof.bins.forEach((b, bi) => {
    const ya = k.y(b.hi), yb = k.y(b.lo);
    if (ya == null || yb == null) return;
    const rh = Math.abs(yb - ya), { top, h, tall } = snapRow(ctx, ya, yb);
    const midP = (b.lo + b.hi) / 2;
    const inVa = midP >= prof.val && midP <= prof.vah;
    const a = rowAlpha(bi === pocBin, inVa);
    // Custom outside-VA colours replace the faded default.
    const bc = !inVa && o.buyOut ? rgba(o.buyOut, 1) : rgba(buyC, a), sc = !inVa && o.sellOut ? rgba(o.sellOut, 1) : rgba(sellC, a);
    const delta = b.buy - b.sell;
    if (under && disp === "total" && !tall && b.vol > 0) edge.push({ x: base + dir * (b.vol / maxV) * maxW, y: top, h });
    if (!under) {
      // fills live under the candles
    } else if (disp === "total") {
      const bw = (b.vol / maxV) * maxW, wb = b.vol > 0 ? bw * (b.buy / b.vol) : 0;
      if (bw >= 0.5) { ctx.fillStyle = bc; rect(0, wb, top, h); ctx.fillStyle = sc; rect(wb, bw - wb, top, h); }
    } else if (disp === "delta") {
      const bw = (Math.abs(delta) / maxD) * maxW;
      ctx.fillStyle = delta >= 0 ? bc : sc; rect(0, bw, top, h);
    } else if (disp === "outline") {
      const bw = (b.vol / maxV) * maxW;
      outline.push({ x: base + dir * bw, y: top }, { x: base + dir * bw, y: top + rh });
    } else if (disp === "cluster") {
      ctx.fillStyle = rgba(d.style.color, 0.05 + 0.55 * (b.vol / maxV)); rect(0, maxW, top, h);
    } else if (disp === "deltacluster") {
      ctx.fillStyle = rgba(delta >= 0 ? buyC : sellC, 0.05 + 0.6 * (Math.abs(delta) / maxD)); rect(0, maxW, top, h);
    } else if (disp === "ladder") {
      const half = maxW / 2;
      ctx.fillStyle = sc; rect(half - (b.sell / maxSide) * half, (b.sell / maxSide) * half, top, h);
      ctx.fillStyle = bc; rect(half, (b.buy / maxSide) * half, top, h);
    }
    if (!under && o.showValues && rh >= 9 && disp !== "none") {
      const usdK = o.unit === "coin" ? 1 : midP;
      const dp = o.decimals ?? -1;
      const vt = o.valueText ?? "volume";
      const lbl = vt === "bidask" ? `${compact(b.sell * usdK, dp)} x ${compact(b.buy * usdK, dp)}`
        : vt === "delta" ? `${delta >= 0 ? "+" : ""}${compact(delta * usdK, dp)}`
        : vt === "pcttotal" ? `${((b.vol / Math.max(1e-12, prof.total)) * 100).toFixed(dp >= 0 ? dp : 1)}%`
        : vt === "pctpoc" ? `${((b.vol / maxV) * 100).toFixed(dp >= 0 ? dp : 0)}%`
        : compact(b.vol * usdK, dp);
      const px = Math.min(11, Math.max(8, rh - 2));
      const end = disp === "total" || disp === "outline" ? (b.vol / maxV) * maxW : disp === "delta" ? (Math.abs(delta) / maxD) * maxW : maxW;
      text(ctx, lbl, base + dir * (end + 3), top + rh / 2, "rgba(220,220,226,0.85)", right ? "right" : "left", px, 500);
    }
  });
  profileEdge(ctx, edge);
  if (under) {
    if (outline.length > 1) poly(ctx, { color: d.style.color, width: 1.25, dash: false }, outline, false, 0.9);
    return;
  }

  // Range candle (open / high / low / close of the whole range).
  if (o.rangeCandle && o.rangeCandle !== "none" && r) {
    const c = k.candles.slice(r.i0, r.i1 + 1);
    const O = c[0].o, Cl = c[c.length - 1].c, Hh = Math.max(...c.map((q) => q.h)), Ll = Math.min(...c.map((q) => q.l));
    const yo = k.y(O), yc = k.y(Cl), yh = k.y(Hh), yl = k.y(Ll);
    if (yo != null && yc != null && yh != null && yl != null) {
      const cx = right ? x0 + 10 : x1 - 10, col = Cl >= O ? buyC : sellC;
      if (o.rangeCandle !== "oc") line(ctx, { color: col, width: 1, dash: false }, cx, yh, cx, yl);
      ctx.fillStyle = rgba(col, 0.9); ctx.strokeStyle = rgba(col, 1); ctx.lineWidth = 1;
      const bt = Math.min(yo, yc), bh = Math.max(1, Math.abs(yc - yo));
      if (o.rangeCandle === "hollow") { ctx.fillStyle = "#0B0B0D"; ctx.fillRect(cx - 4, bt, 8, bh); ctx.strokeRect(cx - 4 + 0.5, bt + 0.5, 7, bh); }
      else ctx.fillRect(cx - 4, bt, 8, bh);
    }
  }

  // POC / VAH / VAL.
  const lvl = (ls: LevelStyle | undefined, price: number, name: string, fallback: { color: string }) => {
    const L = ls ?? { on: true, color: fallback.color, label: true, naked: false };
    if (!L.on) return;
    const y = k.y(price);
    if (y == null) return;
    const xe = L.naked || (name === "POC" && o.extendPoc) ? (r ? nakedEnd(k, r.i1, price) : k.W) : x1;
    line(ctx, { color: L.color, width: name === "POC" ? 1.5 : 1, dash: false }, x0, y, xe, y, name === "POC" ? 0.95 : 0.5);
    if (L.label) tagFit(ctx, k.W, `${name} ${k.fmt(price)}`, x1 + 3, x1 - 3, y, name === "POC" ? undefined : "rgba(200,200,206,0.85)");
  };
  lvl(o.poc, prof.poc, "POC", { color: d.style.color });
  lvl(o.vah, prof.vah, "VAH", { color: d.style.color });
  lvl(o.val, prof.val, "VAL", { color: d.style.color });

  // Profile stats under the range.
  const want = o.frvpStats ?? [];
  if (want.length && r) {
    const c = k.candles.slice(r.i0, r.i1 + 1);
    const buy = prof.bins.reduce((a, b) => a + b.buy, 0), sell = prof.bins.reduce((a, b) => a + b.sell, 0);
    const usdK = o.unit === "coin" ? 1 : (prof.poc || 1);
    const abovePoc = prof.bins.filter((b) => b.lo >= prof.poc).reduce((a, b) => a + b.vol, 0), belowPoc = prof.bins.filter((b) => b.hi <= prof.poc).reduce((a, b) => a + b.vol, 0);
    let pv = 0, vv = 0; for (const q of c) { pv += ((q.h + q.l + q.c) / 3) * q.v; vv += q.v; }
    const hi = Math.max(...c.map((q) => q.h)), lo = Math.min(...c.map((q) => q.l)), chg = ((c[c.length - 1].c - c[0].o) / c[0].o) * 100;
    const date = (t: number) => new Date(t).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
    const all: Record<FrvpStat, string> = {
      total: `Total ${compact(prof.total * usdK, -1)}`, delta: `Delta ${buy - sell >= 0 ? "+" : ""}${compact((buy - sell) * usdK, -1)}`,
      poc: `POC ${k.fmt(prof.poc)}`, vah: `VAH ${k.fmt(prof.vah)}`, val: `VAL ${k.fmt(prof.val)}`, vwap: `VWAP ${vv > 0 ? k.fmt(pv / vv) : "—"}`,
      abovepoc: `Above POC ${Math.round((abovePoc / Math.max(1e-12, prof.total)) * 100)}%`, belowpoc: `Below POC ${Math.round((belowPoc / Math.max(1e-12, prof.total)) * 100)}%`,
      change: `Change ${signedPct(chg)}`, high: `High ${k.fmt(hi)}`, low: `Low ${k.fmt(lo)}`, from: `From ${date(c[0].t)}`, to: `To ${date(c[c.length - 1].t)}`,
    };
    const order: FrvpStat[] = ["total", "delta", "poc", "vah", "val", "vwap", "abovepoc", "belowpoc", "change", "high", "low", "from", "to"];
    let yy = yLo + 14;
    for (const key of order) if (want.includes(key)) { tag(ctx, all[key], x0, yy); yy += 19; }
  }
}
