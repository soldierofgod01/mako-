// ════════════════════════════════════════════════════════════════
// Liquidation map — where tracked Hyperliquid wallets get force-closed.
//
// Built by the wallet recorder (recorder/wallets.ts) from ~10k wallets'
// live positions, written to Supabase `liq_map` (one row per coin,
// overwritten), read by /api/liqmap and drawn on the Terminal chart.
//
// HONEST LIMITS
//   • A large sample of wallets, not every wallet. `coverage` says how much
//     of the coin's open interest the sample holds.
//   • Cross-margin liquidation prices move as the account's other positions
//     win or lose; a wallet is re-read when it trades, otherwise every ~40 min
//     (biggest 500 every ~4 min).
// Pure functions only.
// ════════════════════════════════════════════════════════════════

/** Compact level: [price, long USD, short USD, sharps USD, wallets]. */
export type LiqRow = [number, number, number, number, number];

export interface LiqMapCoin {
  coin: string;
  t: number;            // ms, when built
  px: number;           // mark price when built
  wallets: number;      // tracked wallets with a position in this coin
  longUsd: number;      // tracked long notional
  shortUsd: number;     // tracked short notional
  mmUsd?: number;       // of long + short, held by market-maker / bot wallets
  coverage: number | null; // (long + short) / (2 × OI notional), 0..1
  levels: LiqRow[];     // sorted high → low price
}

export interface LiqMapMeta {
  t: number;
  universe: number;     // wallets tracked
  discovered: number;   // of which found from big trades
  reads1m: number;      // wallet reads in the last minute
  fresh5m: number;      // wallets read in the last 5 min
  sweepMin: number | null; // minutes for one full background pass
}

export interface LiqPoint { px: number; usd: number; long: boolean; sharp: boolean }

// Cluster width 0.1%: fine enough to bucket on the client at any zoom we use.
export const LIQ_BUCKET = 0.001;
export const LIQ_RANGE = 0.35;   // keep levels within ±35% of mark
export const LIQ_MAX_LEVELS = 400;

/** Bucket liquidation points on a log grid (0.1% steps) around the mark. */
export function bucketLiqs(points: LiqPoint[], mark: number): LiqRow[] {
  if (!(mark > 0)) return [];
  const step = Math.log1p(LIQ_BUCKET);
  const m = new Map<number, { px: number; l: number; s: number; sh: number; w: number }>();
  for (const p of points) {
    if (!(p.px > 0) || !(p.usd > 0)) continue;
    if (Math.abs(p.px - mark) / mark > LIQ_RANGE) continue;
    const k = Math.round(Math.log(p.px / mark) / step);
    const b = m.get(k) ?? { px: 0, l: 0, s: 0, sh: 0, w: 0 };
    b.px += p.px * p.usd;
    if (p.long) b.l += p.usd; else b.s += p.usd;
    if (p.sharp) b.sh += p.usd;
    b.w++;
    m.set(k, b);
  }
  let rows: LiqRow[] = [...m.values()].map((b) => {
    const tot = b.l + b.s;
    return [sig(b.px / tot), Math.round(b.l), Math.round(b.s), Math.round(b.sh), b.w];
  });
  if (rows.length > LIQ_MAX_LEVELS) {
    rows = rows.sort((a, b) => b[1] + b[2] - (a[1] + a[2])).slice(0, LIQ_MAX_LEVELS);
  }
  return rows.sort((a, b) => b[0] - a[0]);
}

function sig(x: number) { return Number(x.toPrecision(6)); }

/** Rows of the chart histogram: re-bucket levels into `n` equal price bands. */
export interface LiqBand { lo: number; hi: number; longUsd: number; shortUsd: number; sharpsUsd: number; wallets: number }

export function bandLevels(levels: LiqRow[], lo: number, hi: number, n: number): LiqBand[] {
  if (!(hi > lo) || n < 1) return [];
  const w = (hi - lo) / n;
  const out: LiqBand[] = Array.from({ length: n }, (_, i) => ({ lo: lo + i * w, hi: lo + (i + 1) * w, longUsd: 0, shortUsd: 0, sharpsUsd: 0, wallets: 0 }));
  for (const [px, l, s, sh, wl] of levels) {
    if (px < lo || px >= hi) continue;
    const b = out[Math.min(n - 1, Math.floor((px - lo) / w))];
    b.longUsd += l; b.shortUsd += s; b.sharpsUsd += sh; b.wallets += wl;
  }
  return out;
}

/**
 * The nearest meaningful cluster on each side of price: longs below (forced
 * sells), shorts above (forced buys). "Meaningful" = the biggest 0.5% band
 * within `maxDist` that holds at least `minShare` of that side's total.
 */
export interface LiqNearest { px: number; usd: number; dist: number }
export function nearestClusters(levels: LiqRow[], price: number, maxDist = 0.1, minShare = 0.08): { below: LiqNearest | null; above: LiqNearest | null } {
  if (!(price > 0)) return { below: null, above: null };
  const pick = (side: "below" | "above"): LiqNearest | null => {
    const rows = levels.filter(([px]) => side === "below" ? px < price && (price - px) / price <= maxDist : px > price && (px - price) / price <= maxDist);
    const usdOf = (r: LiqRow) => side === "below" ? r[1] : r[2];
    const total = rows.reduce((s, r) => s + usdOf(r), 0);
    if (total <= 0) return null;
    // Sweep 0.5% windows outward from price; take the first that clears minShare.
    const bands = new Map<number, { usd: number; wpx: number }>();
    for (const r of rows) {
      const k = Math.floor(Math.abs(r[0] - price) / price / 0.005);
      const b = bands.get(k) ?? { usd: 0, wpx: 0 };
      b.usd += usdOf(r); b.wpx += r[0] * usdOf(r);
      bands.set(k, b);
    }
    const ks = [...bands.keys()].sort((a, b) => a - b);
    for (const k of ks) {
      const b = bands.get(k)!;
      if (b.usd / total >= minShare && b.usd > 0) {
        const px = b.wpx / b.usd;
        return { px, usd: b.usd, dist: (px - price) / price };
      }
    }
    return null;
  };
  return { below: pick("below"), above: pick("above") };
}

// ─── History (heatmap over time) ─────────────────────────────────
// Every 5 min the recorder stores the map for every coin with $1M+ tracked:
// 0.03% rows (≈$13 on BTC at 45k) within ±20% of mark, built straight from the
// wallets' liquidation prices. [price, long USD, short USD].
export type HeatRow = [number, number, number];
export interface LiqHeatFrame { t: number; px: number; step: number; rows: HeatRow[] }
export const HEAT_BUCKET = 0.0003;
export const HEAT_RANGE = 0.2;

export function heatRows(levels: LiqRow[], mark: number): { step: number; rows: HeatRow[] } {
  const step = Number((mark * HEAT_BUCKET).toPrecision(3));
  if (!(step > 0)) return { step: 0, rows: [] };
  const m = new Map<number, HeatRow>();
  for (const [px, l, s] of levels) {
    if (Math.abs(px - mark) / mark > HEAT_RANGE) continue;
    const k = Math.round(px / step);
    const r = m.get(k) ?? [Number((k * step).toPrecision(6)), 0, 0];
    r[1] += l; r[2] += s;
    m.set(k, r);
  }
  return { step, rows: [...m.values()].filter((r) => r[1] + r[2] >= 1).sort((a, b) => b[0] - a[0]) };
}

/** Heat rows straight from liquidation points (finer than the 0.1% map levels). */
/**
 * Row width for a coin: ~0.03% of price rounded to a 1/2/2.5/5×10ⁿ step ($10 on BTC at 45k,
 * $0.5 on ETH at 1.5k). Fixed steps keep the grid still as price drifts, so a level stays on
 * the same row frame after frame (a % of the live price made the streaks wiggle).
 */
export function heatStep(mark: number): number {
  const raw = mark * HEAT_BUCKET;
  if (!(raw > 0)) return 0;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / mag;
  const nice = n < 1.5 ? 1 : n < 2.25 ? 2 : n < 3.5 ? 2.5 : n < 7.5 ? 5 : 10;
  return Number((nice * mag).toPrecision(3));
}

export function heatRowsFromPoints(points: LiqPoint[], mark: number): { step: number; rows: HeatRow[] } {
  const step = heatStep(mark);
  if (!(step > 0)) return { step: 0, rows: [] };
  const m = new Map<number, HeatRow>();
  for (const p of points) {
    if (!(p.px > 0) || !(p.usd > 0) || Math.abs(p.px - mark) / mark > HEAT_RANGE) continue;
    const k = Math.round(p.px / step);
    const r = m.get(k) ?? [Number((k * step).toPrecision(7)), 0, 0];
    if (p.long) r[1] += p.usd; else r[2] += p.usd;
    m.set(k, r);
  }
  const rows = [...m.values()].map((r) => [r[0], Math.round(r[1]), Math.round(r[2])] as HeatRow).filter((r) => r[1] + r[2] >= 1);
  return { step, rows: rows.sort((a, b) => b[0] - a[0]) };
}

/** Merge rows `factor` at a time (for long ranges: fewer, wider rows). */
export function coarsenHeat(f: LiqHeatFrame, factor: number): LiqHeatFrame {
  if (factor <= 1) return f;
  const step = f.step * factor;
  const m = new Map<number, HeatRow>();
  for (const [px, l, s] of f.rows) {
    const k = Math.round(px / step);
    const r = m.get(k) ?? [Number((k * step).toPrecision(7)), 0, 0];
    r[1] += l; r[2] += s;
    m.set(k, r);
  }
  return { ...f, step, rows: [...m.values()] };
}

/**
 * Drop levels price has traded through since the snapshot: those positions
 * are already liquidated. Longs (below the snapshot price) go if price fell to
 * them; shorts (above) go if price rose to them.
 */
export function dropTraded(levels: LiqRow[], snapPx: number, lowSince: number, highSince: number): LiqRow[] {
  if (!(snapPx > 0)) return levels;
  return levels.filter(([px]) => (px < snapPx ? !(lowSince <= px) : !(highSince >= px)));
}
