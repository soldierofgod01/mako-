// ════════════════════════════════════════════════════════════════
// Options levels — one view shared by the Terminal chart indicator and the
// Volatility page card, so both always show the same numbers.
//   • Walls: BTC / ETH only (full Deribit chains). Thin USDC chains (SOL, HYPE…)
//     can put "the wall" on a single small position, so they're not shown.
//   • Expected move: ATM IV from the term structure where options exist,
//     otherwise 30-day realised vol (labelled as realised).
// ════════════════════════════════════════════════════════════════
import { expectedMoves, ivAtDays, type ExpectedMove, type Wall, type WallScope } from "./options";
import type { VolState } from "./use-vol";

export interface LevelsView {
  spot: number;
  /** Where the expected move comes from. */
  source: "iv" | "rv";
  moves: ExpectedMove[];
  call: Wall | null;
  put: Wall | null;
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
  const moves = s ? expectedMoves(px, (d) => ivAtDays(s.term, d)) : rv30 != null ? expectedMoves(px, () => rv30) : [];
  const full = vol.coverage === "full" && !!s;
  const w = full ? s!.walls[scope] : null;
  return {
    spot: px,
    source: s ? "iv" : "rv",
    moves,
    // A wall the live price has already crossed since the last chain refresh isn't "above" / "below" any more.
    call: w?.call && w.call.strike > px ? w.call : null,
    put: w?.put && w.put.strike < px ? w.put : null,
    wallsWhy: full ? null : vol.coverage === "thin" ? `${vol.coin}'s option chain is too thin for reliable walls` : `no listed ${vol.coin} options`,
    pain: full ? s!.weeklyPain : null,
  };
}

export const pctFrom = (p: number, spot: number) => ((p - spot) / spot) * 100;
export const fmtPct = (x: number, dp = 1) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(dp)}%`;
export const fmtExpiry = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
