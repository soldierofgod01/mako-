// Pure footprint / heatmap helpers (unit-tested). No React, no canvas.
import type { Trade } from "@/lib/bias/engine";

/** A "nice" step (1, 2, 2.5, 5 × 10^k) at or above `raw`. */
export function niceStep(raw: number): number {
  if (!(raw > 0)) return 1;
  const k = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * k >= raw * 0.999) return m * k;
  return 10 * k;
}

export interface FootprintCell {
  px: number;   // row floor price
  buy: number;  // aggressive buy USD
  sell: number; // aggressive sell USD
}

export interface FootprintBar {
  t: number;              // candle open (ms)
  rows: FootprintCell[];  // ascending by price
  buy: number;
  sell: number;
  pocPx: number;          // row with the most total volume
}

/** Bucket the tape into candles × price rows. */
export function buildFootprint(trades: Trade[], intervalMs: number, row: number, since = 0): Map<number, FootprintBar> {
  const bars = new Map<number, Map<number, FootprintCell>>();
  for (const t of trades) {
    if (t.t < since) continue;
    const bt = Math.floor(t.t / intervalMs) * intervalMs;
    const rp = Math.floor(t.px / row) * row;
    let m = bars.get(bt);
    if (!m) { m = new Map(); bars.set(bt, m); }
    const c = m.get(rp) ?? { px: rp, buy: 0, sell: 0 };
    if (t.side === 1) c.buy += t.usd; else c.sell += t.usd;
    m.set(rp, c);
  }
  const out = new Map<number, FootprintBar>();
  for (const [bt, m] of bars) {
    const rows = [...m.values()].sort((a, b) => a.px - b.px);
    let poc = rows[0];
    let buy = 0;
    let sell = 0;
    for (const r of rows) {
      buy += r.buy;
      sell += r.sell;
      if (r.buy + r.sell > poc.buy + poc.sell) poc = r;
    }
    out.set(bt, { t: bt, rows, buy, sell, pocPx: poc.px });
  }
  return out;
}

/**
 * Diagonal imbalance (the standard footprint read): compare buys at a row
 * against sells one row BELOW (and sells against buys one row above).
 * Returns +1 buy imbalance, −1 sell imbalance, 0 none.
 */
export function imbalanceAt(rows: FootprintCell[], i: number, ratio = 3, minUsd = 0): -1 | 0 | 1 {
  const r = rows[i];
  const below = rows[i - 1];
  const above = rows[i + 1];
  // Buyers lifting at this row overwhelmed sellers hitting the row below.
  if (below && r.buy > 0 && r.buy >= minUsd && r.buy >= ratio * below.sell) return 1;
  // Sellers hitting at this row overwhelmed buyers lifting the row above.
  if (above && r.sell > 0 && r.sell >= minUsd && r.sell >= ratio * above.buy) return -1;
  return 0;
}

export interface HeatFrame {
  t: number;      // ms
  tick: number;   // price step of this book aggregation
  coarse?: boolean; // wide, low-res book (fills the edges); fine book draws on top
  levels: [number, number][]; // [price, usd] bids and asks together
  /** How long the frame covers, when it is an average over a whole candle. */
  span?: number;
}

/**
 * One frame per candle: the average resting size at each price over that candle.
 * History mixes 15-minute, 1-minute and 1-second frames; drawn as they come, the
 * recent part turns into speckle beside the calm older part.
 */
export function framesPerCandle(frames: HeatFrame[], ms: number): HeatFrame[] {
  const groups = new Map<string, HeatFrame[]>();
  for (const f of frames) {
    if (!f.levels.length) continue;
    const key = `${f.coarse ? 1 : 0}|${f.tick}|${Math.floor(f.t / ms)}`;
    const g = groups.get(key);
    if (g) g.push(f); else groups.set(key, [f]);
  }
  const out: HeatFrame[] = [];
  for (const g of groups.values()) {
    const f0 = g[0];
    const t = Math.floor(f0.t / ms) * ms;
    if (g.length === 1) { out.push({ ...f0, t, span: ms }); continue; }
    const sum = new Map<number, number>();
    const spans: [number, number][] = [];
    for (const f of g) {
      let lo = Infinity, hi = -Infinity;
      for (const [px, u] of f.levels) {
        const k = Math.round(px / f.tick);
        sum.set(k, (sum.get(k) ?? 0) + u);
        if (k < lo) lo = k;
        if (k > hi) hi = k;
      }
      spans.push([lo, hi]);
    }
    // Averaged over the frames that could see the price, and only where at least a
    // fifth of them could: the book's reach moves with price.
    const levels: [number, number][] = [];
    for (const [k, u] of sum) {
      let n = 0;
      for (const [lo, hi] of spans) if (k >= lo && k <= hi) n++;
      if (n >= g.length * 0.2) levels.push([Number((k * f0.tick).toPrecision(10)), u / n]);
    }
    out.push({ ...f0, t, span: ms, levels });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Robust scale for heat intensity: a high percentile of cell sizes. */
export function heatScale(frames: HeatFrame[], pct = 0.95): number {
  const vals: number[] = [];
  for (const f of frames) for (const [, u] of f.levels) vals.push(u);
  if (!vals.length) return 1;
  vals.sort((a, b) => a - b);
  return vals[Math.min(vals.length - 1, Math.floor(vals.length * pct))] || vals[vals.length - 1] || 1;
}

/** Heat colour: deep blue → cyan → yellow → white (Bookmap-style), alpha grows with size. */
export function heatColor(x: number): string {
  const v = Math.max(0, Math.min(1, x));
  const stops: [number, number, number, number][] = [
    [0, 20, 40, 90],
    [0.35, 0, 140, 200],
    [0.65, 40, 220, 200],
    [0.85, 250, 220, 60],
    [1, 255, 255, 235],
  ];
  let i = 0;
  while (i < stops.length - 2 && v > stops[i + 1][0]) i++;
  const [a, ar, ag, ab] = stops[i];
  const [b, br, bg, bb] = stops[i + 1];
  const f = (v - a) / (b - a || 1);
  const r = Math.round(ar + (br - ar) * f);
  const g = Math.round(ag + (bg - ag) * f);
  const bl = Math.round(ab + (bb - ab) * f);
  // Most of the book should stay dark; only real walls glow.
  const alpha = 0.04 + 0.86 * Math.pow(v, 1.3);
  return `rgba(${r},${g},${bl},${alpha.toFixed(3)})`;
}
