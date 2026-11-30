// Pure maths for the Terminal chart. No React, unit-tested.
import type { Candle, Trade } from "@/lib/bias/engine";

/** Session VWAP that resets at each UTC day. Typical price × volume. */
/** Daily (UTC) VWAP with its volume-weighted standard deviation for ±σ bands. */
export function vwapSeries(candles: Candle[]): { t: number; v: number; sd: number }[] {
  const out: { t: number; v: number; sd: number }[] = [];
  let day = -1;
  let pv = 0;
  let pv2 = 0;
  let vol = 0;
  for (const c of candles) {
    const d = Math.floor(c.t / 86_400_000);
    if (d !== day) { day = d; pv = 0; pv2 = 0; vol = 0; }
    const tp = (c.h + c.l + c.c) / 3;
    pv += tp * c.v;
    pv2 += tp * tp * c.v;
    vol += c.v;
    if (vol > 0) {
      const v = pv / vol;
      out.push({ t: c.t, v, sd: Math.sqrt(Math.max(0, pv2 / vol - v * v)) });
    }
  }
  return out;
}

export interface ProfileBin { lo: number; hi: number; vol: number; buy: number; sell: number }
export interface VolumeProfile {
  bins: ProfileBin[];
  poc: number;
  vah: number;
  val: number;
  total: number;
  /** Share of volume whose buy/sell split is measured (recorded aggressor flow) vs estimated from the candle. */
  measured: number;
}

/** Buy share of a candle without tape data: where it closed in its range (close-location value). */
function estBuyShare(c: Candle) {
  if (!(c.h > c.l)) return 0.5;
  return Math.min(1, Math.max(0, (c.c - c.l) / (c.h - c.l)));
}

/**
 * Volume profile from 1m candles: each candle's volume is spread evenly
 * across the price range it traded. An approximation (true profiles need
 * tick data), but standard for candle-based profiles. Value area = 70%.
 */
export function volumeProfile(
  candles: Candle[],
  nBins = 48,
  flow?: Map<number, { buy: number; sell: number }>,
  /** va = value-area share (0.7 = 70%); step = fixed row height in price (overrides nBins). */
  opt?: { va?: number; step?: number }
): VolumeProfile | null {
  const cs = candles.filter((c) => c.v > 0 && c.h >= c.l && c.l > 0);
  if (cs.length < 5) return null;
  let lo = Infinity, hi = -Infinity;
  for (const c of cs) { if (c.l < lo) lo = c.l; if (c.h > hi) hi = c.h; }
  if (!(hi > lo)) return null;
  let step = (hi - lo) / nBins;
  if (opt?.step && opt.step > 0) {
    // Fixed price per row, aligned to the step grid; capped so a tiny step can't make thousands of rows.
    step = Math.max(opt.step, (hi - lo) / 400);
    lo = Math.floor(lo / step) * step;
    nBins = Math.max(1, Math.ceil((hi - lo) / step - 1e-9));
  }
  const bins: ProfileBin[] = Array.from({ length: nBins }, (_, i) => ({ lo: lo + i * step, hi: lo + (i + 1) * step, vol: 0, buy: 0, sell: 0 }));
  let measuredVol = 0;
  for (const c of cs) {
    const f = flow?.get(c.t);
    const fTot = f ? f.buy + f.sell : 0;
    const bs = fTot > 0 ? f!.buy / fTot : estBuyShare(c);
    if (fTot > 0) measuredVol += c.v;
    const add = (i: number, v: number) => { bins[i].vol += v; bins[i].buy += v * bs; bins[i].sell += v * (1 - bs); };
    if (c.h === c.l) {
      add(Math.min(nBins - 1, Math.floor((c.c - lo) / step)), c.v);
      continue;
    }
    const a = Math.max(0, Math.floor((c.l - lo) / step));
    const b = Math.min(nBins - 1, Math.floor((c.h - lo) / step));
    for (let i = a; i <= b; i++) {
      const overlap = Math.min(c.h, bins[i].hi) - Math.max(c.l, bins[i].lo);
      if (overlap > 0) add(i, (c.v * overlap) / (c.h - c.l));
    }
  }
  const total = bins.reduce((s, b) => s + b.vol, 0);
  let pocI = 0;
  bins.forEach((b, i) => { if (b.vol > bins[pocI].vol) pocI = i; });
  // Value area: grow from POC toward the heavier neighbour until 70%.
  let up = pocI;
  let dn = pocI;
  let acc = bins[pocI].vol;
  const vaShare = Math.min(0.99, Math.max(0.05, opt?.va ?? 0.7));
  while (acc < total * vaShare && (up < nBins - 1 || dn > 0)) {
    const nu = up < nBins - 1 ? bins[up + 1].vol : -1;
    const nd = dn > 0 ? bins[dn - 1].vol : -1;
    if (nu >= nd) { up++; acc += nu; } else { dn--; acc += nd; }
  }
  return {
    bins,
    poc: (bins[pocI].lo + bins[pocI].hi) / 2,
    vah: bins[up].hi,
    val: bins[dn].lo,
    total,
    measured: total > 0 ? Math.min(1, measuredVol / cs.reduce((s, c) => s + c.v, 0)) : 0,
  };
}

/** Net aggressive USD per candle bucket, from the live tape. */
export function candleDelta(trades: Trade[], intervalMs: number): Map<number, { net: number; buy: number; sell: number }> {
  const m = new Map<number, { net: number; buy: number; sell: number }>();
  for (const t of trades) {
    const k = Math.floor(t.t / intervalMs) * intervalMs;
    const e = m.get(k) ?? { net: 0, buy: 0, sell: 0 };
    if (t.side === 1) e.buy += t.usd; else e.sell += t.usd;
    e.net = e.buy - e.sell;
    m.set(k, e);
  }
  return m;
}


/**
 * Absorption: strong aggressive flow that didn't move price. Per the Nov 2026
 * findings, strong delta (top 20% of |delta| over the window) with a flat bar
 * (|return| < 0.5σ of trailing returns) went against the aggressors ~59% of the
 * time over the next 15m. Closed bars only.
 */
export function absorptionMarks(
  candles: Candle[],
  delta: Map<number, number>,
  window = 200
): { t: number; side: 1 | -1 }[] {
  const out: { t: number; side: 1 | -1 }[] = [];
  const rets: number[] = [];
  const mags: number[] = [];
  for (let i = 0; i < candles.length - 1; i++) {
    const c = candles[i];
    const r = c.o > 0 ? (c.c - c.o) / c.o : 0;
    const d = delta.get(c.t);
    if (d != null && rets.length >= 30 && mags.length >= 30) {
      const w = rets.slice(-96);
      const mean = w.reduce((s, x) => s + x, 0) / w.length;
      const sd = Math.sqrt(w.reduce((s, x) => s + (x - mean) ** 2, 0) / (w.length - 1)) || 0;
      const m = mags.slice(-window).sort((a, b) => a - b);
      const p80 = m[Math.floor(m.length * 0.8)];
      if (sd > 0 && Math.abs(d) >= p80 && Math.abs(d) > 0 && Math.abs(r / sd) < 0.5) out.push({ t: c.t, side: d > 0 ? 1 : -1 });
    }
    rets.push(r);
    if (d != null) mags.push(Math.abs(d));
  }
  return out;
}

/** Heikin Ashi candles (standard formula; first bar seeds from the real open/close). */
export function heikinAshi(candles: Candle[]): Candle[] {
  const out: Candle[] = [];
  let po = 0, pc = 0;
  for (let i = 0; i < candles.length; i++) {
    const k = candles[i];
    const c = (k.o + k.h + k.l + k.c) / 4;
    const o = i === 0 ? (k.o + k.c) / 2 : (po + pc) / 2;
    out.push({ t: k.t, o, h: Math.max(k.h, o, c), l: Math.min(k.l, o, c), c, v: k.v });
    po = o; pc = c;
  }
  return out;
}
