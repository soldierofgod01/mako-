// Every drawing tool, one definition each: how many points it takes, how it
// draws, where it can be grabbed, and how a handle drag reshapes it.
// Grouping / order in the toolbar follows OpenMarket (see draw-toolbar.tsx).

import { volumeProfile, type VolumeProfile } from "@/lib/bias/chart-math";
import {
  arrowHead, distToPoly, distToSeg, dot, extendSeg, far, fillPoly, fmtSpan, GREEN, HIT, inBox, inPoly, line, pill, poly, RED,
  rgba, signedPct, tag, tagFit, text, FONT,
  type DrawKind, type DrawOpts, type DrawStyle, type Drawing, type FibLevel, type Kit, type Pt, type Scr,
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
  axis?: (d: Drawing) => number[];
  timeAxis?: (d: Drawing) => number[];
  draw: (ctx: C, k: Kit, d: Drawing, s: Scr[], sel: boolean) => void;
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

export const FIB_DEFAULT: FibLevel[] = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618].map((v) => ({ v, on: v <= 1 }));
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

/** Shared fib-family level painter. */
function fibLines(ctx: C, k: Kit, d: Drawing, levels: { v: number; price: number }[], x0: number, x1: number, labelLeft: boolean) {
  const o = d.opts ?? {};
  let prevY: number | null = null;
  const labels: { y: number; txt: string; col: string; pri: number }[] = [];
  levels.forEach((lv, i) => {
    const y = k.y(lv.price);
    if (y == null) return;
    const is618 = Math.abs(lv.v - 0.618) < 1e-9, key = is618 || Math.abs(lv.v - 0.5) < 1e-9;
    if (o.fill !== false && prevY != null && i % 2 === 1) {
      ctx.fillStyle = rgba(d.style.color, 0.05);
      ctx.fillRect(x0, Math.min(prevY, y), x1 - x0, Math.abs(y - prevY));
    }
    line(ctx, { ...d.style, color: key ? AMBER : d.style.color }, x0, y, x1, y, key ? 0.9 : 0.75);
    const txt = o.prices === false ? `${lv.v}` : `${lv.v}  ${k.fmt(lv.price)}`;
    labels.push({ y, txt, col: key ? "rgba(245,184,65,0.95)" : "rgba(200,200,206,0.85)", pri: is618 ? 3 : key ? 2 : lv.v === 0 || lv.v === 1 ? 1 : 0 });
    prevY = y;
  });
  // Labels that would overlap are skipped: 0.618 wins, then 0.5, then 0 / 1, then the rest.
  const placed: number[] = [];
  for (const l of [...labels].sort((a, b) => b.pri - a.pri)) {
    if (placed.some((py) => Math.abs(py - l.y) < 14)) continue;
    placed.push(l.y);
    if (labelLeft) text(ctx, l.txt, x0 - 6, l.y, l.col, "right");
    else text(ctx, l.txt, x0 + 4, l.y - 7, l.col, "left");
  }
}
const onLevels = (d: Drawing, fallback: FibLevel[]) => (d.opts?.levels ?? fallback).filter((l) => l.on).sort((a, b) => a.v - b.v);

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
  const rows = d.opts?.rows ?? 48;
  const key = `${c[r.i0].t}|${c[r.i1].t}|${r.i1 - r.i0}|${c[r.i1].c}|${c[r.i1].v}|${rows}|${k.flow?.size ?? 0}`;
  return cached(k, d.id, key, () => volumeProfile(c.slice(r.i0, r.i1 + 1), rows, k.flow));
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
  const key = `${c[i0]?.t}|${c.length}|${last.c}|${last.v}`;
  return cached(k, d.id, key, () => {
    const out: { t: number; v: number; sd: number }[] = [];
    let pv = 0, pv2 = 0, vol = 0;
    for (let i = i0; i < c.length; i++) {
      const tp = (c[i].h + c[i].l + c[i].c) / 3;
      pv += tp * c[i].v; pv2 += tp * tp * c[i].v; vol += c[i].v;
      if (vol > 0) { const v = pv / vol; out.push({ t: c[i].t, v, sd: Math.sqrt(Math.max(0, pv2 / vol - v * v)) }); }
    }
    return out;
  });
}

// ── tools ─────────────────────────────────────────────────────────
const twoLine = (ext: (d: Drawing) => "none" | "left" | "right" | "both"): Pick<KindDef, "draw" | "hit"> => ({
  draw: (ctx, k, d, s) => { if (s.length < 2) return; const [p, q] = extendSeg(s[0], s[1], ext(d), k.W); line(ctx, d.style, p.x, p.y, q.x, q.y); },
  hit: (k, d, s, x, y) => { const [p, q] = extendSeg(s[0], s[1], ext(d), k.W); return distToSeg(x, y, p.x, p.y, q.x, q.y) <= HIT; },
});

export const KINDS: Record<DrawKind, KindDef> = {
  // ── LINES ──
  trend: { label: "Trend line", points: 2, colors: true, widths: true, opts: () => ({ extend: "none" }), ...twoLine((d) => d.opts?.extend ?? "none") },
  ray: { label: "Ray", points: 2, colors: true, widths: true, ...twoLine(() => "right") },
  extended: { label: "Extended line", points: 2, colors: true, widths: true, ...twoLine(() => "both") },
  info: {
    label: "Info line", points: 2, colors: true, widths: true,
    draw: (ctx, k, d, s) => {
      if (s.length < 2) return;
      line(ctx, d.style, s[0].x, s[0].y, s[1].x, s[1].y);
      const [a, b] = d.pts;
      const la = k.logical(a.t), lb = k.logical(b.t);
      const bars = la != null && lb != null ? Math.round(Math.abs(lb - la)) : 0;
      const ang = (Math.atan2(-(s[1].y - s[0].y), s[1].x - s[0].x) * 180) / Math.PI;
      const dp = b.p - a.p;
      tagFit(ctx, k.W, `${dp >= 0 ? "+" : "−"}${k.fmt(Math.abs(dp))}  ${signedPct((dp / a.p) * 100)}  ·  ${bars} bars, ${fmtSpan(b.t - a.t)}  ·  ${ang.toFixed(1)}°`, s[1].x + 8, s[1].x - 8, s[1].y);
    },
    hit: (k, d, s, x, y) => distToSeg(x, y, s[0].x, s[0].y, s[1].x, s[1].y) <= HIT,
  },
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
    draw: (ctx, k, d, s) => line(ctx, d.style, 0, s[0].y, k.W, s[0].y),
    hit: (k, d, s, x, y) => Math.abs(y - s[0].y) <= HIT,
  },
  hray: {
    label: "Horizontal ray", points: 1, colors: true, widths: true, opts: () => ({ axisLabel: true }),
    axis: (d) => (d.opts?.axisLabel === false ? [] : [d.pts[0].p]),
    draw: (ctx, k, d, s) => line(ctx, d.style, s[0].x, s[0].y, k.W, s[0].y),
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
      if (d.opts?.fill !== false) fillPoly(ctx, d.style.color, [p1, q1, q2, p2], sel ? 0.1 : 0.07);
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
      if (d.opts?.fill !== false) fillPoly(ctx, d.style.color, [u0, u1, l1, l0], sel ? 0.1 : 0.06);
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
      if (d.opts?.fill !== false) fillPoly(ctx, d.style.color, [s[0], s[1], { x: s[1].x, y: yc }, { x: s[0].x, y: yc }], sel ? 0.1 : 0.07);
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
        if (d.opts?.fill !== false) fillPoly(ctx, d.style.color, [s[0], s[1], s[3], s[2]], sel ? 0.1 : 0.07);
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
      if (d.opts?.fill !== false) fillPoly(ctx, d.style.color, [b, fb, fc, c], sel ? 0.08 : 0.05);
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
      fibLines(ctx, k, d, onLevels(d, FIBEXT_DEFAULT).map((l) => ({ v: l.v, price: c.p + (b.p - a.p) * l.v })), x0, x1, false);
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
    label: "Anchored VWAP", points: 1, colors: true, widths: true, style: () => st(AMBER, 1.5), opts: () => ({ bands: false }),
    draw: (ctx, k, d, s) => {
      const ser = avwapSeries(k, d);
      const pts = ser.map((r) => scrOf(k, { t: r.t, p: r.v })).filter(Boolean) as Scr[];
      if (d.opts?.bands) for (const m of [1, -1, 2, -2]) {
        const b = ser.map((r) => scrOf(k, { t: r.t, p: r.v + m * r.sd })).filter(Boolean) as Scr[];
        poly(ctx, { ...d.style, width: 1, dash: true }, b, false, Math.abs(m) === 1 ? 0.45 : 0.25);
      }
      poly(ctx, d.style, pts);
      dot(ctx, pts[0] ?? s[0], d.style.color, 3.5); // the anchor sits where the VWAP starts, not where the click was
      const last = ser[ser.length - 1], lp = pts[pts.length - 1];
      if (last && lp) tagFit(ctx, k.W, `AVWAP ${k.fmt(last.v)}`, lp.x + 8, lp.x - 8, lp.y - (lp.x + 90 > k.W ? 14 : 0), d.style.color);
    },
    hit: (k, d, s, x, y) => {
      const pts = avwapSeries(k, d).map((r) => scrOf(k, { t: r.t, p: r.v })).filter(Boolean) as Scr[];
      const a = pts[0] ?? s[0];
      return Math.hypot(x - a.x, y - a.y) <= HIT + 2 || distToPoly(x, y, pts) <= HIT;
    },
  },
  frvp: {
    label: "Fixed range volume profile", points: 2, colors: true, opts: () => ({ rows: 48, widthPct: 35, box: true, extendPoc: false }),
    draw: (ctx, k, d, s, sel) => drawFrvp(ctx, k, d, s, sel),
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
      const [a, b] = s;
      const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
      if (d.opts?.fill !== false) { ctx.fillStyle = rgba(d.style.color, sel ? 0.16 : 0.11); ctx.fillRect(x0, y0, w, h); }
      ctx.strokeStyle = rgba(d.style.color, 0.85);
      ctx.lineWidth = d.style.width;
      ctx.setLineDash(d.style.dash ? [6, 4] : []);
      ctx.strokeRect(x0 + 0.5, y0 + 0.5, w, h);
      ctx.setLineDash([]);
    },
    hit: (k, d, s, x, y) => (d.opts?.fill !== false ? inBox(x, y, s[0], s[1]) : distToPoly(x, y, [s[0], { x: s[1].x, y: s[0].y }, s[1], { x: s[0].x, y: s[1].y }], true) <= HIT),
  },
  ellipse: {
    label: "Ellipse", points: 2, colors: true, widths: true, style: () => st(BLUE, 1), opts: () => ({ fill: true }),
    draw: (ctx, k, d, s, sel) => {
      if (s.length < 2) return;
      const cx = (s[0].x + s[1].x) / 2, cy = (s[0].y + s[1].y) / 2, rx = Math.abs(s[1].x - s[0].x) / 2, ry = Math.abs(s[1].y - s[0].y) / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
      if (d.opts?.fill !== false) { ctx.fillStyle = rgba(d.style.color, sel ? 0.16 : 0.11); ctx.fill(); }
      ctx.strokeStyle = rgba(d.style.color, 0.85);
      ctx.lineWidth = d.style.width;
      ctx.setLineDash(d.style.dash ? [6, 4] : []);
      ctx.stroke();
      ctx.setLineDash([]);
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
      if (d.opts?.fill !== false) { ctx.fillStyle = rgba(d.style.color, sel ? 0.16 : 0.11); ctx.fill(); }
      ctx.strokeStyle = rgba(d.style.color, 0.85);
      ctx.lineWidth = d.style.width;
      ctx.setLineDash(d.style.dash ? [6, 4] : []);
      ctx.stroke();
      ctx.setLineDash([]);
    },
    hit: (k, d, s, x, y) => {
      const r = Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y), dd = Math.hypot(x - s[0].x, y - s[0].y);
      return d.opts?.fill !== false ? dd <= r + HIT : Math.abs(dd - r) <= HIT;
    },
  },
  triangle: {
    label: "Triangle", points: 3, colors: true, widths: true, style: () => st(BLUE, 1), opts: () => ({ fill: true }),
    draw: (ctx, k, d, s, sel) => {
      if (s.length === 3 && d.opts?.fill !== false) fillPoly(ctx, d.style.color, s, sel ? 0.16 : 0.11);
      poly(ctx, d.style, s, s.length === 3, 0.85);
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
  arrow: {
    label: "Arrow", points: 2, colors: true, widths: true,
    draw: (ctx, k, d, s) => { if (s.length < 2) return; line(ctx, d.style, s[0].x, s[0].y, s[1].x, s[1].y); arrowHead(ctx, s[0], s[1], d.style.color, 8 + d.style.width * 2.5); },
    hit: (k, d, s, x, y) => distToSeg(x, y, s[0].x, s[0].y, s[1].x, s[1].y) <= HIT,
  },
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

// ── tool builders / painters used above ──────────────────────────
function fibGeom(k: Kit, d: Drawing, s: Scr[]) {
  const o = d.opts ?? {};
  const [p0, p1] = o.reverse ? [d.pts[1].p, d.pts[0].p] : [d.pts[0].p, d.pts[1].p];
  let x0 = Math.min(s[0].x, s[1].x), x1 = Math.max(s[0].x, s[1].x);
  if (x1 - x0 < 24) x1 = x0 + 24;
  const ext = o.extend ?? "none";
  if (ext === "left" || ext === "both") x0 = 0;
  if (ext === "right" || ext === "both") x1 = k.W;
  return { levels: onLevels(d, FIB_DEFAULT).map((l) => ({ v: l.v, price: p1 + (p0 - p1) * l.v })), x0, x1 };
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
      const w = g.x1 - g.x0;
      ctx.fillStyle = rgba(GREEN, sel ? 0.22 : 0.16);
      ctx.fillRect(g.x0, Math.min(g.yE, g.yT), w, Math.abs(g.yT - g.yE));
      ctx.fillStyle = rgba(RED, sel ? 0.22 : 0.16);
      ctx.fillRect(g.x0, Math.min(g.yE, g.yS), w, Math.abs(g.yS - g.yE));
      line(ctx, st(GREEN, 1), g.x0, g.yT, g.x1, g.yT, 0.7);
      line(ctx, st(RED, 1), g.x0, g.yS, g.x1, g.yS, 0.7);
      line(ctx, st(WHITE, 1.25), g.x0, g.yE, g.x1, g.yE, 0.9);
      const risk = Math.abs(E - S), reward = Math.abs(T - E), rr = risk > 0 ? reward / risk : 0;
      const pct = (p: number) => ((p - E) / E) * 100;
      const usd = (v: number) => `${v >= 0 ? "+" : "−"}$${Math.abs(v) >= 1000 ? Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 }) : Math.abs(v).toFixed(2)}`;
      const o = d.opts ?? {};
      const riskUsd = o.account && o.riskPct ? (o.account * o.riskPct) / 100 : null;
      const qty = riskUsd != null && risk > 0 ? riskUsd / risk : null;
      const cx = g.x0 + w / 2;
      const mode = sel || w >= 150 ? "full" : w >= 34 ? "short" : "none";
      if (mode === "none") return;
      const tL = mode === "short" ? signedPct(pct(T)) : `Target ${k.fmt(T)}  ${signedPct(pct(T))}${qty != null ? `  ${usd(qty * reward)}` : ""}`;
      const sL = mode === "short" ? signedPct(pct(S)) : `Stop ${k.fmt(S)}  ${signedPct(pct(S))}${qty != null ? `  ${usd(-qty * risk)}` : ""}`;
      pill(ctx, tL, cx, up ? g.yT - 14 : g.yT + 14, rgba(GREEN, 0.92));
      pill(ctx, sL, cx, up ? g.yS + 14 : g.yS - 14, rgba(RED, 0.92));
      if (mode === "short") { pill(ctx, `${rr.toFixed(1)}R`, cx, g.yE, "rgba(20,20,24,0.92)", WHITE); return; }
      const last = k.candles[k.candles.length - 1];
      let mid = `${up ? "Long" : "Short"} · R:R ${rr.toFixed(2)}`;
      if (last && last.t >= d.pts[0].t) mid += ` · Now ${signedPct(pct(last.c) * (up ? 1 : -1))}`;
      const above = g.yT < g.yE ? -1 : 1;
      const gap = Math.max(11, Math.min(13, Math.abs(g.yT - g.yE) / 2, Math.abs(g.yS - g.yE) / 2));
      pill(ctx, mid, cx, g.yE + above * gap, "rgba(20,20,24,0.92)", WHITE);
      if (qty != null) {
        const size = `Qty ${qty >= 100 ? qty.toFixed(0) : qty >= 1 ? qty.toFixed(2) : qty.toPrecision(3)} · $${(qty * E).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
        pill(ctx, size, cx, g.yE - above * gap, "rgba(20,20,24,0.92)", "#B8B8BE");
      }
    },
  };
}

function drawFrvp(ctx: C, k: Kit, d: Drawing, s: Scr[], sel: boolean) {
  if (s.length < 2) return;
  const o = d.opts ?? {};
  const prof = frvpProfile(k, d);
  const x0 = Math.min(s[0].x, s[1].x), x1 = Math.max(s[0].x, s[1].x);
  if (!prof) { line(ctx, { ...d.style, dash: true }, x0, s[0].y, x1, s[0].y, 0.6); return; }
  const yHi = k.y(prof.bins[prof.bins.length - 1].hi), yLo = k.y(prof.bins[0].lo);
  if (yHi == null || yLo == null) return;
  if (o.box !== false || sel) {
    ctx.fillStyle = rgba(d.style.color, 0.03);
    ctx.fillRect(x0, yHi, x1 - x0, yLo - yHi);
    ctx.strokeStyle = rgba(d.style.color, sel ? 0.5 : 0.22);
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(x0 + 0.5, yHi + 0.5, x1 - x0, yLo - yHi);
    ctx.setLineDash([]);
  }
  let maxV = 1;
  for (const b of prof.bins) if (b.vol > maxV) maxV = b.vol;
  const maxW = Math.max(30, ((x1 - x0) * (o.widthPct ?? 35)) / 100);
  for (const b of prof.bins) {
    const ya = k.y(b.hi), yb = k.y(b.lo);
    if (ya == null || yb == null) continue;
    const top = Math.min(ya, yb), h = Math.max(1, Math.abs(yb - ya) - (Math.abs(yb - ya) > 3 ? 1 : 0));
    const bw = (b.vol / maxV) * maxW;
    if (bw < 0.5) continue;
    const midP = (b.lo + b.hi) / 2;
    const a = prof.poc >= b.lo && prof.poc <= b.hi ? 0.62 : midP >= prof.val && midP <= prof.vah ? 0.36 : 0.15;
    const wb = b.vol > 0 ? bw * (b.buy / b.vol) : 0;
    ctx.fillStyle = `rgba(31,184,128,${a})`; ctx.fillRect(x0, top, wb, h);
    ctx.fillStyle = `rgba(239,68,68,${a})`; ctx.fillRect(x0 + wb, top, bw - wb, h);
  }
  const yPoc = k.y(prof.poc), yVah = k.y(prof.vah), yVal = k.y(prof.val);
  if (yPoc != null) { line(ctx, { color: d.style.color, width: 1.25, dash: false }, x0, yPoc, o.extendPoc ? k.W : x1, yPoc, 0.9); tagFit(ctx, k.W, `POC ${k.fmt(prof.poc)}`, x1 + 3, x1 - 3, yPoc); }
  if (yVah != null) { line(ctx, { color: d.style.color, width: 1, dash: true }, x0, yVah, x1, yVah, 0.5); tagFit(ctx, k.W, `VAH ${k.fmt(prof.vah)}`, x1 + 3, x1 - 3, yVah, "rgba(200,200,206,0.85)"); }
  if (yVal != null) { line(ctx, { color: d.style.color, width: 1, dash: true }, x0, yVal, x1, yVal, 0.5); tagFit(ctx, k.W, `VAL ${k.fmt(prof.val)}`, x1 + 3, x1 - 3, yVal, "rgba(200,200,206,0.85)"); }
}
