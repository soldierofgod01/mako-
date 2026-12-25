// ════════════════════════════════════════════════════════════════
// Mako Bias engine — order-flow → directional bias for ONE coin.
//
// Pure functions only (no React, no network) so every rule can be unit
// tested. Inputs come from Hyperliquid:
//   • trades    — WS `trades` (side "B" = buyer was the aggressor/taker)
//   • book      — WS `l2Book` snapshots (aggregated levels)
//   • ctx       — REST `metaAndAssetCtxs` polled every ~15s (OI, funding)
//   • candles   — REST `candleSnapshot` 1m (volatility baseline only)
//
// HONEST LIMITS (surface these in the UI, don't hide them):
//   • Hyperliquid has no public historical tape → CVD, aggression and
//     whale prints are measured from the moment the tab opens.
//   • No OI history endpoint → OI change is also session-based.
//   • The weights below are reasoned starting points, NOT back-tested.
//     The bias log (see log.ts) exists to measure them on live data.
// ════════════════════════════════════════════════════════════════

import type { CoinCohorts } from "@/lib/cohorts/cohorts";

export interface Trade {
  t: number;      // ms
  px: number;
  sz: number;     // coin units
  usd: number;    // px * sz
  side: 1 | -1;   // +1 aggressive buy, -1 aggressive sell
}

export interface BookSample {
  t: number;
  imbalance: number; // (bidUsd - askUsd) / (bidUsd + askUsd) within band, [-1, 1]
  bidUsd: number;
  askUsd: number;
}

export interface CtxSample {
  t: number;
  markPx: number;
  oi: number;        // coin units
  fundingHourly: number;
}

export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export type SignalId =
  | "delta"
  | "absorption"
  | "book"
  | "oi"
  | "whales"
  | "cohort"
  | "crowding";

export interface Signal {
  id: SignalId;
  label: string;
  weight: number;
  available: boolean;
  score: number;      // [-1, 1]  + = bullish, − = bearish
  value: string;      // the measured number, formatted
  read: string;       // plain-English meaning
  why?: string;       // shown when unavailable
  pre?: number;       // score before the absorption discount (logged for re-tuning)
  /** Raw numbers for descriptive display (delta: net aggressive share of volume + net USD over the long window). */
  meta?: { ratio: number; net: number; total: number; capped?: boolean };
}

export interface BiasResult {
  score: number;          // [-100, 100]
  direction: "long" | "short" | "neutral";
  strength: "strong" | "moderate" | "weak";
  confidence: number;     // [0, 100] — magnitude × data coverage × agreement
  coverage: number;       // [0, 1] share of total weight that had data
  agreeing: number;       // signals pointing the same way as the bias
  opposing: number;
  signals: Signal[];
  summary: string;
  horizon: Horizon["id"];
  tapeMinutes: number;
  warmingUp: boolean;
  /** "recorder" = shown from the 24/7 recorder while this tab's tape warms up. */
  source?: "live" | "recorder";
  recorderAgeSec?: number;
  /** Minutes of the window covered by recorder + live trades, and trades in it (flow-window.ts). */
  flow?: { min: number; full: boolean; n: number };
}

// ─── Tunables ───────────────────────────────────────────────────
export const WEIGHTS: Record<SignalId, number> = {
  delta: 0.25,       // who is aggressing — the core of order flow
  absorption: 0.2,   // effort vs result — aggression that fails to move price
  oi: 0.2,           // is new money opening, or positions closing?
  whales: 0.12,      // direction of large aggressive prints
  book: 0.1,         // resting liquidity — spoofable, so time-averaged
  crowding: 0.08,    // funding extremes — contrarian modifier
  // Sharps vs donors showed no edge in its first 20h of grading (50.7% vs a
  // 51.9% base rate). Kept as context at 5% until the track record earns more.
  cohort: 0.05,
};

export const WARMUP_MINUTES = 3;
export const DELTA_WINDOW_MS = 15 * 60_000;
export const SHORT_WINDOW_MS = 5 * 60_000;
export const BOOK_WINDOW_MS = 5 * 60_000;

// ─── Horizons ──────────────────────────────────────────────────
// Same signals, different lookbacks. 15m is the primary read (and the one
// the track record logs). 5m = what's happening right now; 1h = the bigger
// picture. When they disagree, short-term flow is fighting the trend.
export interface Horizon {
  id: "5m" | "15m" | "1h";
  shortMs: number;       // recent delta window
  longMs: number;        // delta persistence / absorption / large prints
  bookMs: number;        // book imbalance averaging
  oiMs: number;          // OI-vs-price lookback
  minOiSpanMs: number;   // OI needs at least this much history
  minTapeMin: number;    // delta needs this much tape
  minAbsorbMin: number;  // absorption needs this much tape
  warmupMin: number;     // below this, the read is "warming up"
}
const MIN = 60_000;
export const H5: Horizon = { id: "5m", shortMs: 1 * MIN, longMs: 5 * MIN, bookMs: 2 * MIN, oiMs: 15 * MIN, minOiSpanMs: 3 * MIN, minTapeMin: 1, minAbsorbMin: 2, warmupMin: 2 };
export const H15: Horizon = { id: "15m", shortMs: 5 * MIN, longMs: 15 * MIN, bookMs: 5 * MIN, oiMs: 60 * MIN, minOiSpanMs: 5 * MIN, minTapeMin: 2, minAbsorbMin: 3, warmupMin: WARMUP_MINUTES };
export const H60: Horizon = { id: "1h", shortMs: 15 * MIN, longMs: 60 * MIN, bookMs: 15 * MIN, oiMs: 60 * MIN, minOiSpanMs: 20 * MIN, minTapeMin: 20, minAbsorbMin: 20, warmupMin: 20 };
export const HORIZONS = [H5, H15, H60] as const;
const lbl = (ms: number) => (ms >= 60 * MIN ? `${ms / (60 * MIN)}h` : `${ms / MIN}m`);
export const NEUTRAL_BAND = 20;   // |score| < 20 → neutral
export const STRONG_BAND = 45;

const clamp = (x: number, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, x));
const sign = (x: number) => (x > 0 ? 1 : x < 0 ? -1 : 0);

// ─── Helpers ────────────────────────────────────────────────────

/** Net aggressive USD and total USD for trades at/after `since`. */
export function deltaStats(trades: Trade[], since: number) {
  let buy = 0;
  let sell = 0;
  let n = 0;
  for (const tr of trades) {
    if (tr.t < since) continue;
    n++;
    if (tr.side === 1) buy += tr.usd;
    else sell += tr.usd;
  }
  const total = buy + sell;
  return { buy, sell, total, net: buy - sell, ratio: total > 0 ? (buy - sell) / total : 0, n };
}

/**
 * Exponentially-weighted aggressive delta: each trade counts with weight
 * 0.5^(age / halfLife). Old trades fade out instead of falling off the edge
 * of a hard window, so the read doesn't jump when a big print ages out.
 */
export function ewDelta(trades: Trade[], now: number, halfLifeMs: number) {
  let net = 0;
  let tot = 0;
  let n = 0;
  const horizon = now - halfLifeMs * 6; // beyond 6 half-lives weight < 1.6%
  for (let i = trades.length - 1; i >= 0; i--) {
    const tr = trades[i];
    if (tr.t < horizon) break;
    const w = Math.pow(0.5, Math.max(0, now - tr.t) / halfLifeMs);
    net += w * tr.side * tr.usd;
    tot += w * tr.usd;
    n++;
  }
  return { net, tot, ratio: tot > 0 ? net / tot : 0, n };
}

/** Smooth 0→1 ramp between a and b (no step edges). */
export const ramp = (x: number, a: number, b: number) => Math.max(0, Math.min(1, (x - a) / (b - a)));

/** Price at (or just after) a time, from the trade tape. */
export function priceAt(trades: Trade[], t: number): number | null {
  for (const tr of trades) if (tr.t >= t) return tr.px;
  return null;
}

/** Std-dev of 1-minute log returns from candles. */
export function oneMinuteVol(candles: Candle[]): number {
  if (candles.length < 10) return 0;
  const rets: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const a = candles[i - 1].c;
    const b = candles[i].c;
    if (a > 0 && b > 0) rets.push(Math.log(b / a));
  }
  if (rets.length < 5) return 0;
  const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
  const v = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (rets.length - 1);
  return Math.sqrt(v);
}

/** Large-print threshold in USD, scaled to the market's 24h volume. */
export function whaleThreshold(volume24hUsd: number): number {
  // ~1/20,000th of daily volume, floor $25k, cap $2M.
  // BTC ($2B/day) → $100k; mid-cap ($50M/day) → $25k.
  return clamp(volume24hUsd / 20_000, 25_000, 2_000_000);
}

export function fmtUsd(x: number): string {
  const a = Math.abs(x);
  const s = x < 0 ? "−" : x > 0 ? "+" : "";
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(1)}K`;
  return `${s}$${a.toFixed(0)}`;
}

const pct = (x: number, d = 2) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(d)}%`;

// ─── Signals ────────────────────────────────────────────────────

export function deltaSignal(trades: Trade[], now: number, h: Horizon = H15): Signal {
  const base: Signal = { id: "delta", label: "Aggressive delta", weight: WEIGHTS.delta, available: false, score: 0, value: "—", read: "" };
  const d15 = deltaStats(trades, now - h.longMs);
  const d5 = deltaStats(trades, now - h.shortMs);
  const span = trades.length ? (now - trades[0].t) / 60_000 : 0;
  if (d15.n < 30 || span < h.minTapeMin) {
    return { ...base, why: `Collecting trades — needs ~${h.minTapeMin} min of tape (have ${Math.floor(span)}).` };
  }
  // Score from exponentially-weighted delta (half-life = half each window);
  // the hard-window numbers above are only for display.
  const ew = 0.5 * ewDelta(trades, now, h.shortMs / 2).ratio + 0.5 * ewDelta(trades, now, h.longMs / 2).ratio;
  const ratio = ew;
  // A 30% net imbalance of aggressive volume is a strong read.
  const score = clamp(ratio / 0.3);
  const who = ratio > 0.05 ? "Buyers are lifting offers" : ratio < -0.05 ? "Sellers are hitting bids" : "Aggression is balanced";
  return {
    ...base,
    available: true,
    score,
    meta: { ratio: d15.ratio, net: d15.net, total: d15.total },
    value: `${fmtUsd(d5.net)} ${lbl(h.shortMs)} · ${fmtUsd(d15.net)} ${lbl(h.longMs)}`,
    read: `${who} — ${Math.abs(Math.round(d15.ratio * 100))}% net ${d15.ratio >= 0 ? "buy" : "sell"} imbalance over ${lbl(h.longMs)}.`,
  };
}

/**
 * Absorption = effort vs result. Heavy one-sided aggression that does NOT
 * move price means a passive player is soaking it up — a reversal tell.
 * Only scores when aggression is meaningful AND price failed to follow.
 */
export function absorptionSignal(trades: Trade[], candles: Candle[], now: number, h: Horizon = H15): Signal {
  const base: Signal = { id: "absorption", label: "Absorption", weight: WEIGHTS.absorption, available: false, score: 0, value: "—", read: "" };
  const span = trades.length ? (now - trades[0].t) / 60_000 : 0;
  const windowMin = Math.min(h.longMs / MIN, span);
  if (windowMin < h.minAbsorbMin) return { ...base, why: `Needs ~${h.minAbsorbMin} min of tape to compare effort vs result.` };
  const since = now - windowMin * 60_000;
  const d = deltaStats(trades, since);
  const p0 = priceAt(trades, since);
  const p1 = trades.length ? trades[trades.length - 1].px : null;
  const vol1m = oneMinuteVol(candles);
  if (!p0 || !p1 || vol1m <= 0 || d.n < 30) return { ...base, why: "Not enough data for a volatility baseline yet." };

  const ret = Math.log(p1 / p0);
  const z = ret / (vol1m * Math.sqrt(windowMin)); // price move in "expected moves"
  const effort = ewDelta(trades, now, (windowMin * MIN) / 2).ratio;

  // Continuous: effort fades in from 6% to 16% net, and the "price failed to
  // follow" factor ramps smoothly — no on/off thresholds that make it flicker.
  const followed = sign(z) === sign(effort) ? Math.abs(z) : -Math.abs(z);
  const effortK = ramp(Math.abs(effort), 0.06, 0.16) * clamp(Math.abs(effort) / 0.3, 0, 1);
  const failK = ramp(0.35 - followed, 0, 0.85);
  const score = -sign(effort) * clamp(effortK * failK, 0, 1);
  let read = "Price is responding normally to the aggression — no absorption.";
  if (Math.abs(score) >= 0.1) {
    read =
      effort > 0
        ? "Buyers are aggressing but price isn't lifting — passive sellers are absorbing it."
        : "Sellers are aggressing but price isn't dropping — passive buyers are absorbing it.";
  } else if (Math.abs(effort) < 0.06) {
    read = "Aggression too balanced to judge absorption.";
  }
  return {
    ...base,
    available: true,
    score,
    // Display the same hard-window net share the flow card shows (score still uses the smoothed effort).
    value: `${pct(ret * 100)} on ${d.ratio >= 0 ? "+" : "−"}${Math.abs(Math.round(d.ratio * 100))}% delta`,
    read,
  };
}

export function bookSignal(samples: BookSample[], now: number, h: Horizon = H15): Signal {
  const base: Signal = { id: "book", label: "Book imbalance", weight: WEIGHTS.book, available: false, score: 0, value: "—", read: "" };
  const recent = samples.filter((s) => s.t >= now - h.bookMs);
  if (recent.length < 10) return { ...base, why: "Sampling the order book…" };
  // Time-average to blunt spoofed walls that flash in and out.
  const avg = recent.reduce((s, x) => s + x.imbalance, 0) / recent.length;
  const score = clamp(avg / 0.4);
  const side = avg > 0.08 ? "Bids are stacked deeper than asks" : avg < -0.08 ? "Asks are stacked deeper than bids" : "Book is roughly balanced";
  return {
    ...base,
    available: true,
    score,
    value: `${avg >= 0 ? "+" : "−"}${Math.abs(Math.round(avg * 100))}% (${lbl(h.bookMs)} avg)`,
    read: `${side} within 0.5% of price. Resting orders can be pulled — treat as supporting evidence only.`,
  };
}

export function oiSignal(ctx: CtxSample[], now: number, h: Horizon = H15): Signal {
  const base: Signal = { id: "oi", label: "Open interest vs price", weight: WEIGHTS.oi, available: false, score: 0, value: "—", read: "" };
  const need = `Tracking OI — needs ~${h.minOiSpanMs / MIN} min of samples.`;
  if (ctx.length < 2) return { ...base, why: need };
  const windowStart = now - h.oiMs;
  const inWin = ctx.filter((c) => c.t >= windowStart);
  const first = inWin[0];
  const last = inWin[inWin.length - 1];
  if (!first || !last || last.t - first.t < h.minOiSpanMs) {
    return { ...base, why: need };
  }
  const dOi = ((last.oi - first.oi) / first.oi) * 100;
  const dPx = ((last.markPx - first.markPx) / first.markPx) * 100;
  const mins = Math.round((last.t - first.t) / 60_000);
  // Magnitude: 1% OI change in under an hour is meaningful, 3% is large.
  const mag = clamp(Math.abs(dOi) / 2, 0, 1);
  const pxMoved = Math.abs(dPx) >= 0.1;

  let score = 0;
  let read = "OI and price are flat — no clear positioning shift.";
  if (Math.abs(dOi) < 0.25) {
    read = "OI barely changed — moves are not being driven by new positions.";
  } else if (!pxMoved) {
    read = dOi > 0
      ? "OI is building while price goes nowhere — positions loading up, direction unresolved."
      : "OI is draining with price flat — positions are closing.";
  } else if (dPx > 0 && dOi > 0) {
    score = mag;
    read = "Price up with rising OI — new longs are opening.";
  } else if (dPx > 0 && dOi < 0) {
    score = 0.35 * mag;
    read = "Price up with falling OI — shorts are covering.";
  } else if (dPx < 0 && dOi > 0) {
    score = -mag;
    read = "Price down with rising OI — new shorts are opening.";
  } else {
    score = -0.35 * mag;
    read = "Price down with falling OI — longs are closing or being liquidated.";
  }
  return { ...base, available: true, score, value: `OI ${pct(dOi)} · px ${pct(dPx)} (${mins}m)`, read };
}

export function whaleSignal(trades: Trade[], now: number, threshold: number, h: Horizon = H15): Signal {
  const base: Signal = { id: "whales", label: "Large prints", weight: WEIGHTS.whales, available: false, score: 0, value: "—", read: "" };
  const span = trades.length ? (now - trades[0].t) / 60_000 : 0;
  if (span < h.minTapeMin) {
    return { ...base, why: `Watching for large prints (≥ ${fmtUsd(threshold).replace("+", "")}).` };
  }
  // Recency-weighted, and "no large prints" is a valid neutral read — the
  // signal no longer switches on/off as prints enter and leave the window.
  const hl = h.longMs / 2;
  let net = 0;
  let total = 0;
  let count = 0;
  for (let i = trades.length - 1; i >= 0; i--) {
    const t = trades[i];
    if (t.t < now - h.longMs * 2) break;
    if (t.usd < threshold) continue;
    const w = Math.pow(0.5, Math.max(0, now - t.t) / hl);
    net += w * t.side * t.usd;
    total += w * t.usd;
    if (t.t >= now - h.longMs) count++;
  }
  const ratio = total > 0 ? net / total : 0;
  // Few prints → shrink smoothly toward 0 (≈full weight from ~8 prints).
  const confidence = clamp(total / (threshold * 8), 0, 1);
  const score = clamp((ratio / 0.5) * confidence);
  return {
    ...base,
    available: true,
    score,
    value: count ? `${count} prints · net ${fmtUsd(net)}` : "none",
    read: count === 0
      ? "No large prints recently — size is quiet."
      : ratio > 0.2
        ? "Size is buying aggressively — large players are on the bid."
        : ratio < -0.2
          ? "Size is selling aggressively — large players are on the offer."
          : "Large prints are mixed — no clear side from size.",
  };
}

export function crowdingSignal(ctx: CtxSample[]): Signal {
  const base: Signal = { id: "crowding", label: "Funding crowding", weight: WEIGHTS.crowding, available: false, score: 0, value: "—", read: "" };
  const last = ctx[ctx.length - 1];
  if (!last) return { ...base, why: "Loading funding…" };
  const f8h = last.fundingHourly * 8 * 100; // % per 8h. HL baseline ≈ 0.01%.
  let score = 0;
  let read = "Funding is near baseline — no crowding.";
  if (f8h > 0.03) {
    score = -clamp((f8h - 0.03) / 0.07, 0, 1);
    read = "Longs are paying shorts above baseline — the long side is crowded.";
  } else if (f8h < -0.01) {
    score = clamp((-f8h - 0.01) / 0.05, 0, 1);
    read = "Shorts are paying longs — the short side is crowded.";
  }
  return { ...base, available: true, score, value: `${f8h >= 0 ? "+" : "−"}${Math.abs(f8h).toFixed(4)}% / 8h`, read };
}

/**
 * Sharps vs Donors. Positive when the best traders are net longer than the
 * worst ones. Slow-moving (minutes–hours), so it's context for the flow,
 * not a trigger. Damped when few wallets hold the coin or one dominates.
 */
export function cohortSignal(c: CoinCohorts | null | undefined, loaded: boolean): Signal {
  const base: Signal = { id: "cohort", label: "Sharps vs donors", weight: WEIGHTS.cohort, available: false, score: 0, value: "—", read: "" };
  if (!loaded) return { ...base, why: "Loading wallet cohorts…" };
  const nS = c ? c.sharps.longWallets + c.sharps.shortWallets : 0;
  const nD = c ? c.donors.longWallets + c.donors.shortWallets : 0;
  if (!c || nS < 3) {
    return { ...base, why: `Only ${nS} tracked sharp wallet${nS === 1 ? "" : "s"} hold this coin — too few to read.` };
  }
  const sPct = Math.round(c.sharps.net * 100);
  const dPct = Math.round(c.donors.net * 100);
  const lean = (p: number) => (p > 10 ? `${p}% net long` : p < -10 ? `${-p}% net short` : "flat");

  let raw: number;
  let read: string;
  if (nD >= 3) {
    // tanh, not a hard clamp: −62 and −95 must not read identically.
    raw = Math.tanh(c.divergence / 45);
    const agree = Math.sign(c.sharps.net) === Math.sign(c.donors.net) && Math.abs(c.divergence) < 20;
    read = agree
      ? `Sharps (${lean(sPct)}) and donors (${lean(dPct)}) lean the same way — no edge from who's on which side.`
      : `Sharps are ${lean(sPct)}, donors are ${lean(dPct)}. ${c.divergence > 0 ? "The winners are longer than the losers." : "The winners are shorter than the losers."}`;
  } else {
    raw = clamp(c.sharps.net / 0.6) * 0.6; // no donor read — half-strength
    read = `Sharps are ${lean(sPct)}; too few donors hold it to compare.`;
  }
  let k = Math.min(1, nS / 8) * (nD >= 5 ? 1 : 0.8);
  if (c.sharps.topShare > 0.6) {
    k *= 0.5;
    read += " One wallet is most of the sharp exposure — treat with caution.";
  }
  return {
    ...base,
    available: true,
    score: clamp(raw * k),
    value: `div ${c.divergence > 0 ? "+" : ""}${c.divergence} · ${nS} sharps · ${nD} donors`,
    read,
  };
}

// ─── Aggregate ──────────────────────────────────────────────────

export interface EngineInput {
  trades: Trade[];
  book: BookSample[];
  ctx: CtxSample[];
  candles: Candle[];
  volume24hUsd: number;
  now: number;
  cohort?: CoinCohorts | null;
  cohortLoaded?: boolean;
}

export function computeBias(input: EngineInput, h: Horizon = H15): BiasResult {
  const { trades, book, ctx, candles, volume24hUsd, now, cohort, cohortLoaded = false } = input;
  const signals: Signal[] = [
    deltaSignal(trades, now, h),
    absorptionSignal(trades, candles, now, h),
    oiSignal(ctx, now, h),
    cohortSignal(cohort, cohortLoaded),
    whaleSignal(trades, now, whaleThreshold(volume24hUsd), h),
    bookSignal(book, now, h),
    crowdingSignal(ctx),
  ];

  // Absorption overrides aggression. If buyers are hammering offers and
  // price won't lift, that buying is the trapped side — it is NOT bullish
  // evidence. Discount delta and large prints by how strong the absorption is
  // (only when they point the same way as the failed effort).
  const absorb = signals.find((s) => s.id === "absorption");
  if (absorb?.available && Math.abs(absorb.score) >= 0.3) {
    const k = 1 - Math.min(1, Math.abs(absorb.score));
    for (const s of signals) {
      if ((s.id === "delta" || s.id === "whales") && s.available && sign(s.score) === -sign(absorb.score)) {
        s.pre = s.score;
        s.score *= k;
        s.read += " Price isn't following this aggression.";
      }
    }
  }

  const totalW = signals.reduce((s, x) => s + x.weight, 0);
  const avail = signals.filter((s) => s.available);
  const availW = avail.reduce((s, x) => s + x.weight, 0);
  const coverage = totalW > 0 ? availW / totalW : 0;

  // Missing signals count as 0 over the FULL weight. No re-normalising over
  // whatever happens to be available — that made the score jump every time a
  // signal switched on or off. Partial data simply can't reach full strength.
  const raw = totalW > 0 ? avail.reduce((s, x) => s + x.weight * x.score, 0) / totalW : 0;
  // Below half coverage, damp further so a lone slow signal can't make a call.
  const score = Math.round(clamp(raw * Math.min(1, coverage / 0.5)) * 100);

  const direction: BiasResult["direction"] =
    score >= NEUTRAL_BAND ? "long" : score <= -NEUTRAL_BAND ? "short" : "neutral";
  const strength: BiasResult["strength"] =
    Math.abs(score) >= STRONG_BAND ? "strong" : Math.abs(score) >= NEUTRAL_BAND ? "moderate" : "weak";

  const dir = sign(score);
  const agreeing = avail.filter((s) => dir !== 0 && sign(s.score) === dir && Math.abs(s.score) >= 0.15).length;
  const opposing = avail.filter((s) => dir !== 0 && sign(s.score) === -dir && Math.abs(s.score) >= 0.15).length;
  const agreement = agreeing + opposing > 0 ? agreeing / (agreeing + opposing) : 0;
  const confidence = Math.round(clamp(Math.abs(score) / 60, 0, 1) * coverage * (0.5 + 0.5 * agreement) * 100);

  const tapeMinutes = trades.length ? (now - trades[0].t) / 60_000 : 0;
  const warmingUp = tapeMinutes < h.warmupMin;

  return {
    score,
    direction,
    strength,
    confidence,
    coverage,
    agreeing,
    opposing,
    signals,
    summary: buildSummary(direction, avail),
    horizon: h.id,
    tapeMinutes,
    warmingUp,
  };
}

export function buildSummary(direction: BiasResult["direction"], avail: Signal[]): string {
  const availW = avail.reduce((s, x) => s + x.weight, 0);
  if (avail.length === 0 || availW < 0.5) return "Reading the tape — not enough data for a bias yet.";
  const ranked = [...avail]
    .filter((s) => Math.abs(s.score) >= 0.15)
    .sort((a, b) => Math.abs(b.weight * b.score) - Math.abs(a.weight * a.score));
  if (direction === "neutral") {
    if (ranked.length >= 2 && sign(ranked[0].score) !== sign(ranked[1].score)) {
      return `Mixed: ${lower(ranked[0].label)} and ${lower(ranked[1].label)} disagree.`;
    }
    return "Flow is balanced — no side has control.";
  }
  const lead = ranked.filter((s) => sign(s.score) === (direction === "long" ? 1 : -1)).slice(0, 2);
  const against = ranked.find((s) => sign(s.score) === (direction === "long" ? -1 : 1));
  const side = direction === "long" ? "Buyers" : "Sellers";
  let out = `${side} more aggressive`;
  if (lead.length) out += `, led by ${lead.map((s) => lower(s.label)).join(" and ")}`;
  out += ".";
  if (against) out += ` Watch ${lower(against.label)} — it's leaning the other way.`;
  return out;
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
