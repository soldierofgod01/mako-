// ════════════════════════════════════════════════════════════════
// Range regime — the Terminal's headline read (bias v2, Nov 2026).
//
// Answers ONE question with a measured edge: will the recent range break,
// or hold? It does NOT say which way. Direction tested at coin-flip on every
// input and timeframe we have (see project doc "terminal-accuracy-findings").
//
// Method (identical to the research, no lookahead):
//   rv    = sqrt(Σ r²) over the last N closed bars (log returns)
//   lrv   = mean of rv over the last 7N bars
//   comp  = ln(rv / lrv)              → < 0 means compressed / quiet
//   pct   = share of the trailing ~10 days of comp values below today's
//   P(break) = calibrated from pct (table below)
//   "break" = the next N bars trade more than 10% of the range beyond the
//             last N bars' high or low.
// Only CLOSED bars are used, so the read only changes when a bar closes.
//
// Calibration: HL candles, 20 coins, trailing-10d percentiles.
//   1h window (5m bars): 8–20 Nov 2026, n=5,760, base 73%.
//   4h window (15m bars): 6 Oct–20 Nov 2026, n=5,480, base 72%.
//   Same shape in both halves of the sample and on majors vs alts.
//   7-month 1h-bar test (fixed quintiles) showed the same effect.
// Part of the effect is mechanical (a narrow range is easier to exceed).
//
// v3 (2 Dec 2026), graded on 11 days of live recorder calls (21 Nov → 2 Dec,
// 20 coins, ~20k 4h / ~60k 1h reads; see "terminal-accuracy-findings" §8):
//   • Tables refit on live data. Old 4h table showed 41–54% for the widest
//     ranges; live they broke 58–65%. A "range holds" call never happens now.
//   • State = how quiet/loud the range is vs this coin's last 10 days
//     (compressed / normal / expanded), not a break call.
//   • Headline = expected next-window range as a band (25th–75th pct of
//     actual ÷ model, live: 0.71–1.33× on 4h, 0.69–1.25× on 1h).
//   • 4h band gets a half-strength time-of-day factor (US session windows run
//     bigger, evenings smaller; same sign in both halves, +2 pts in-band
//     out of sample). Tested and NOT added: last-hour vol, volume, OI change,
//     BTC vol, delta imbalance, breakout follow-through.
//   • Which edge goes first: pooled position-in-range table, scaled by the
//     break odds. Calibrated within ~6 pts live. Mostly mechanical — it says
//     which side's stops are closer, not where price trends.
// ════════════════════════════════════════════════════════════════

export interface RCandle { t: number; o: number; h: number; l: number; c: number }

export type RegimeId = "1h" | "4h";
export type RegimeState = "compressed" | "normal" | "expanded";

export interface RegimeConfig {
  id: RegimeId;
  interval: "5m" | "15m";
  barMs: number;
  n: number;              // bars per window
  lookbackBars: number;   // trailing percentile window (~10 days)
  /** ln(next window high-low / price) = b0 + b1·ln(rv) + b2·ln(lrv) */
  beta: [number, number, number];
  /** [percentile bin centre, P(break)] — isotonic (non-increasing). */
  table: [number, number][];
  base: number;
  /** 25th / 75th pct of (actual next range ÷ model) on live data. */
  band: [number, number];
  /** Apply the time-of-day factor to the band. */
  tod: boolean;
}

export const REGIME_1H: RegimeConfig = {
  id: "1h", interval: "5m", barMs: 300_000, n: 12, lookbackBars: 12 * 24 * 10,
  beta: [-0.6919, 0.495, 0.2679],
  // Live refit 21 Nov–2 Dec (n≈60k). Old: .88 .82 .82 .78 .72 .645 .645 .55
  table: [[0.05, 0.84], [0.15, 0.84], [0.25, 0.81], [0.4, 0.79], [0.6, 0.75], [0.75, 0.7], [0.85, 0.65], [0.95, 0.49]],
  base: 0.75,
  band: [0.69, 1.25],
  tod: false,
};

export const REGIME_4H: RegimeConfig = {
  id: "4h", interval: "15m", barMs: 900_000, n: 16, lookbackBars: 4 * 24 * 10,
  beta: [-0.0879, 0.3556, 0.5176],
  // Live refit 21 Nov–2 Dec (n≈20k). Old: .87 .83 .81 .78 .72 .64 .54 .41
  table: [[0.05, 0.87], [0.15, 0.82], [0.25, 0.8], [0.4, 0.75], [0.6, 0.66], [0.75, 0.66], [0.85, 0.65], [0.95, 0.58]],
  base: 0.72,
  band: [0.71, 1.33],
  tod: true,
};

export const REGIMES = [REGIME_1H, REGIME_4H] as const;

/** Bars needed for a full read (percentile history + lrv + window). */
export const barsNeeded = (cfg: RegimeConfig) => cfg.lookbackBars + cfg.n * 8 + 2;

export interface RegimeRead {
  id: RegimeId;
  state: RegimeState;
  pBreak: number;          // 0..1
  base: number;
  pct: number;             // 0..1, trailing percentile of comp
  comp: number;
  rangeHi: number;
  rangeLo: number;
  pos: number;             // where last close sits in the range, 0..1
  expRangePct: number;     // model next-window high-low, % of price (logged; no time-of-day)
  bandLo: number;          // headline band, % of price (time-of-day adjusted on 4h)
  bandHi: number;
  usualPct: number;        // model range at this coin's normal vol (rv = lrv), % of price
  pUp: number;             // P(upper edge taken out), 0..1
  pDown: number;           // P(lower edge taken out), 0..1
  pAny: number;            // P(either edge taken out), position-aware, 0..1
  lastClose: number;
  asOf: number;            // close time of the last closed bar
  nextAt: number;          // when the read can next change
  historyBars: number;     // percentile sample size actually used
  thin: boolean;           // < half the lookback available → less reliable
}

export function interp(table: [number, number][], x: number): number {
  if (x <= table[0][0]) return table[0][1];
  for (let i = 1; i < table.length; i++) {
    const [x1, y1] = table[i];
    const [x0, y0] = table[i - 1];
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return table[table.length - 1][1];
}

/** State from the compression percentile (how quiet vs this coin's last 10 days). */
export function stateFor(pct: number): RegimeState {
  if (pct < 0.3) return "compressed";
  if (pct >= 0.7) return "expanded";
  return "normal";
}

export const STATE_COPY: Record<RegimeState, { title: string; line: string }> = {
  // States come from recent volatility vs this coin's last 10 days — not from how wide the range is
  // (a steady trend can draw a wide range on quiet volatility).
  compressed: { title: "Breakout likely", line: "Volatility is low for this coin. Edges usually get taken out, and breaks tend to run." },
  normal: { title: "Normal", line: "Usual volatility for this coin." },
  expanded: { title: "Expanded", line: "Volatility is high for this coin. The next range is usually narrower, but moves stay large." },
};

/**
 * 4h only: P(price runs ≥ ½ the range's width past an edge in the next 4h), by state.
 * Live 21 Nov–2 Dec, same in both halves: compressed 49/49%, normal 30/42%,
 * expanded 27/25%; all reads 37%. Range-relative, so it's what a breakout
 * trader sizes targets/stops on — in % of price the moves stay small.
 */
export const RUN_HALF_4H: Record<RegimeState, number> = { compressed: 0.49, normal: 0.36, expanded: 0.26 };
export const RUN_HALF_4H_BASE = 0.37;

/**
 * Time-of-day factor on the 4h band, by the UTC hour the window starts.
 * Live residuals (21 Nov–2 Dec), 4h buckets, applied at half strength.
 * 12–16 UTC covers the US open (+), 16–20 UTC the US afternoon/evening (−).
 */
const TOD_4H = [0.96, 0.97, 1.06, 1.11, 0.91, 0.98];
export function todFactor(t: number): number {
  return TOD_4H[Math.floor(new Date(t).getUTCHours() / 4)] ?? 1;
}

/** Pooled 4h: share of windows where each edge was taken out, by position in range (0 = at low). */
const EDGE_UP: [number, number][] = [[0.1, 0.165], [0.3, 0.235], [0.5, 0.33], [0.7, 0.47], [0.9, 0.685]];
const EDGE_DN: [number, number][] = [[0.1, 0.735], [0.3, 0.535], [0.5, 0.385], [0.7, 0.27], [0.9, 0.14]];
/** Both edges taken out in the same window: ~6–9% of 4h windows live (pooled). */
const EDGE_BOTH = 0.07;
export function edgeOdds(pos: number, pBreak: number, base: number): { up: number; down: number; any: number } {
  const k = pBreak / base;
  const x = Math.max(0, Math.min(1, pos));
  const up = Math.min(0.97, interpAsc(EDGE_UP, x) * k);
  const down = Math.min(0.97, interpAsc(EDGE_DN, x) * k);
  // Either edge, from the per-side odds so the tile and the range bar agree.
  // Price near an edge raises it (live: ~83% near an edge vs ~63% mid-range).
  return { up, down, any: Math.min(0.97, up + down - Math.min(up, down, EDGE_BOTH * k)) };
}
function interpAsc(t: [number, number][], x: number): number {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (x <= t[i][0]) return t[i - 1][1] + ((t[i][1] - t[i - 1][1]) * (x - t[i - 1][0])) / (t[i][0] - t[i - 1][0]);
  return t[t.length - 1][1];
}

/**
 * Compute the regime from candles (ascending by t, bar open times).
 * A bar counts only once it has closed by `now`.
 */
export function computeRegime(candles: RCandle[], cfg: RegimeConfig, now: number): RegimeRead | null {
  const closed = candles.filter((k) => k.t + cfg.barMs <= now && k.c > 0 && k.h > 0 && k.l > 0);
  const N = cfg.n;
  if (closed.length < N * 8 + 2) return null;

  // log returns, r[i] = ln(c[i]/c[i-1]) for i ≥ 1
  const len = closed.length;
  const r = new Float64Array(len);
  for (let i = 1; i < len; i++) r[i] = Math.log(closed[i].c / closed[i - 1].c);

  // rolling rv over N returns ending at i (needs i ≥ N)
  const rv = new Float64Array(len).fill(NaN);
  let ss = 0;
  for (let i = 1; i < len; i++) {
    ss += r[i] * r[i];
    if (i > N) ss -= r[i - N] * r[i - N];
    if (i >= N) rv[i] = Math.sqrt(Math.max(ss, 0));
  }
  // lrv = mean of rv over last 7N values ending at i
  const W = 7 * N;
  const lrv = new Float64Array(len).fill(NaN);
  let sum = 0;
  let cnt = 0;
  for (let i = 0; i < len; i++) {
    if (!Number.isNaN(rv[i])) { sum += rv[i]; cnt++; }
    if (i - W >= 0 && !Number.isNaN(rv[i - W])) { sum -= rv[i - W]; cnt--; }
    if (cnt === W) lrv[i] = sum / W;
  }
  const comp = new Float64Array(len).fill(NaN);
  for (let i = 0; i < len; i++) if (rv[i] > 0 && lrv[i] > 0) comp[i] = Math.log(rv[i] / lrv[i]);

  const last = len - 1;
  const cNow = comp[last];
  if (!Number.isFinite(cNow)) return null;
  // trailing percentile over the previous (lookbackBars − 1) comp values
  let below = 0;
  let total = 0;
  for (let i = Math.max(0, last - cfg.lookbackBars + 1); i < last; i++) {
    const v = comp[i];
    if (!Number.isFinite(v)) continue;
    total++;
    if (v < cNow) below++;
  }
  if (total < 50) return null;
  const pct = below / total;
  const pBreak = interp(cfg.table, pct);

  let hi = -Infinity;
  let lo = Infinity;
  for (let i = len - N; i < len; i++) { hi = Math.max(hi, closed[i].h); lo = Math.min(lo, closed[i].l); }
  const lastClose = closed[last].c;
  const [b0, b1, b2] = cfg.beta;
  const expRange = Math.exp(b0 + b1 * Math.log(rv[last]) + b2 * Math.log(lrv[last]));
  const asOf = closed[last].t + cfg.barMs;
  const pos = hi > lo ? (lastClose - lo) / (hi - lo) : 0.5;
  const mid = expRange * 100 * (cfg.tod ? todFactor(asOf) : 1);
  const edges = edgeOdds(pos, pBreak, cfg.base);

  return {
    id: cfg.id,
    state: stateFor(pct),
    pBreak,
    base: cfg.base,
    pct,
    comp: cNow,
    rangeHi: hi,
    rangeLo: lo,
    pos,
    expRangePct: expRange * 100,
    bandLo: mid * cfg.band[0],
    bandHi: mid * cfg.band[1],
    usualPct: Math.exp(b0 + (b1 + b2) * Math.log(lrv[last])) * 100,
    pUp: edges.up,
    pDown: edges.down,
    pAny: edges.any,
    lastClose,
    asOf,
    nextAt: asOf + cfg.barMs,
    historyBars: total,
    thin: total < (cfg.lookbackBars - 1) / 2,
  };
}
