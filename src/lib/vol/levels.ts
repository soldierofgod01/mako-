// ════════════════════════════════════════════════════════════════
// Options levels — one view shared by the Terminal chart indicator and the
// Volatility page card, so both always show the same numbers.
//   • Walls: BTC / ETH only (full Deribit chains). Thin USDC chains (SOL, HYPE…)
//     can put "the wall" on a single small position, so they're not shown.
//   • Expected move: ATM IV from the term structure where options exist,
//     otherwise 30-day realised vol (labelled as realised).
// ════════════════════════════════════════════════════════════════
import { expectedMoves, ivAtDays, type ExpectedMove, type StrikeGamma, type Wall, type WallScope } from "./options";
import type { VolState } from "./use-vol";

/** A ±1σ range anchored where its expiry cycle started (Deribit expiries are 08:00 UTC):
 *  "Today" = last 08:00 → next 08:00; "This week" = last Friday 08:00 → next Friday 08:00.
 *  Fixed for the cycle, so price can be seen breaking it (a range that follows price never breaks). */
export interface AnchoredRange {
  key: "1d" | "1w";
  label: string;
  start: number;
  end: number;
  anchor: number; // price at start
  iv: number;
  pct: number; // 1σ for the whole cycle, %
  lo: number;
  hi: number;
}

const H = 3_600_000, D = 24 * H;
export function cycleStart(now: number, key: "1d" | "1w"): number {
  let t = Math.floor((now - 8 * H) / D) * D + 8 * H; // last 08:00 UTC
  if (key === "1w") while (new Date(t).getUTCDay() !== 5) t -= D; // back to Friday
  return t;
}

/** Price at time t from 4h closes (the 4h candle ending at t). */
function priceAt(price: { t: number; c: number }[] | null, t: number): number | null {
  if (!price?.length) return null;
  const k = price.find((p) => p.t === t - 4 * H);
  return k ? k.c : null;
}

export function anchoredRanges(price: { t: number; c: number }[] | null, ivAt: (days: number) => number | null, now = Date.now()): AnchoredRange[] {
  const out: AnchoredRange[] = [];
  for (const [key, label, days] of [["1d", "Today", 1], ["1w", "This week", 7]] as const) {
    const start = cycleStart(now, key);
    const anchor = priceAt(price, start);
    const iv = ivAt(days);
    if (anchor == null || iv == null || !(iv > 0)) continue;
    const s = (iv / 100) * Math.sqrt(days / 365);
    out.push({ key, label, start, end: start + days * D, anchor, iv, pct: s * 100, lo: anchor * Math.exp(-s), hi: anchor * Math.exp(s) });
  }
  return out;
}

type LiveWall = Pick<Wall, "strike" | "gamma" | "share">;

/** The wall for where price is NOW. The chain refreshes once a minute; when price crosses a wall in between,
 *  the next one takes over at once instead of the level disappearing. Same pick as wallsFor at the chain's own price. */
export function wallAt(strikes: StrikeGamma[], px: number, side: "call" | "put"): LiveWall | null {
  let best: StrikeGamma | null = null, tot = 0;
  for (const s of strikes) {
    tot += s[side];
    if (!(s[side] > 0) || (side === "call" ? s.strike <= px : s.strike >= px)) continue;
    if (!best || s[side] > best[side]) best = s;
  }
  return best ? { strike: best.strike, gamma: best[side], share: (best[side] / tot) * 100 } : null;
}

export interface LevelsView {
  spot: number;
  /** Where the expected move comes from. */
  source: "iv" | "rv";
  moves: ExpectedMove[];
  /** Today / this week, anchored at the expiry cycle start (falls back to nothing if no price history). */
  ranges: AnchoredRange[];
  call: LiveWall | null;
  put: LiveWall | null;
  /** Why walls aren't shown (null when they are). */
  wallsWhy: string | null;
  pain: { expiry: number; strike: number } | null;
}

export function levelsView(vol: VolState | undefined, livePx: number | null | undefined, scope: WallScope): LevelsView | null {
  if (!vol) return null;
  const s = vol.surface;
  // Right after a coin switch the live price can still be the old coin's; trust the chain then.
  const px = livePx && livePx > 0 && (!s || Math.abs(livePx - s.spot) / s.spot < 0.2) ? livePx : s?.spot ?? null;
  if (!px) return null;
  const rv30 = vol.rv?.d30 ?? null;
  const ivAt = (d: number) => (s ? ivAtDays(s.term, d) : rv30);
  const moves = s || rv30 != null ? expectedMoves(px, ivAt) : [];
  const ranges = s || rv30 != null ? anchoredRanges(vol.price, ivAt) : [];
  const full = vol.coverage === "full" && !!s;
  return {
    spot: px,
    source: s ? "iv" : "rv",
    moves,
    ranges,
    call: full ? wallAt(s!.strikes[scope], px, "call") : null,
    put: full ? wallAt(s!.strikes[scope], px, "put") : null,
    wallsWhy: full ? null : vol.coverage === "thin" ? `${vol.coin}'s option chain is too thin for reliable walls` : `no listed ${vol.coin} options`,
    pain: full ? s!.weeklyPain : null,
  };
}

export const pctFrom = (p: number, spot: number) => ((p - spot) / spot) * 100;
export const fmtPct = (x: number, dp = 1) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(dp)}%`;
export const fmtExpiry = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
