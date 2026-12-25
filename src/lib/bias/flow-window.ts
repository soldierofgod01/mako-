// ════════════════════════════════════════════════════════════════
// Flow windows without a warm-up: buying vs selling over the last 5m / 15m / 1h, from the 24/7
// recorders' 1-minute bars plus this tab's live trades for the minutes they haven't saved yet
// (they run 1–2.5 min behind). Pure functions, no React.
// ════════════════════════════════════════════════════════════════
import { fmtUsd, type BiasResult, type CtxSample, type Horizon, type Trade } from "@/lib/bias/engine";

const MIN = 60_000;
/** Right after opening, the minutes between the recorders' last save and this tab's first trade are
 *  unknown. The window then reaches back this much further instead of coming up short. */
const MAX_SHIFT_MS = 4 * MIN;
/** Fewer trades than this in a window say nothing about who's in control (same rule as the engine). */
export const MIN_TRADES = 30;

/** /api/flow/recent. A minute is listed only if a recorder was running; zeros = nobody traded. */
export interface FlowRecent {
  coin: string;
  minutes: [t: number, buy: number, sell: number, trades: number][];
  oi: [t: number, px: number, oi: number, fundingHourly: number][];
}
export interface FlowSum { buy: number; sell: number; n: number; coveredMs: number }

/** `liveSince`: this tab has every trade from then on (Infinity while disconnected). */
export function flowWindow(rec: FlowRecent["minutes"], trades: Trade[], liveSince: number, now: number, winMs: number): FlowSum {
  const by = new Map(rec.map((r) => [r[0], r]));
  const lastRec = rec.length ? Math.max(...by.keys()) + MIN : 0;
  const out: FlowSum = { buy: 0, sell: 0, n: 0, coveredMs: 0 };
  const addLive = (from: number, to: number) => {
    for (let i = trades.length - 1; i >= 0 && trades[i].t >= from; i--) {
      const tr = trades[i];
      if (tr.t >= to) continue;
      if (tr.side === 1) out.buy += tr.usd; else out.sell += tr.usd;
      out.n++;
    }
    out.coveredMs += to - from;
  };
  // 1. The newest stretch, live only.
  const liveFrom = Math.max(liveSince, lastRec, now - winMs);
  if (liveFrom < now) addLive(liveFrom, now + MIN); // + a minute: trade clocks can run slightly ahead
  out.coveredMs = Math.max(0, Math.min(winMs, now - liveFrom));
  // 2. Recorded minutes, newest first, until the window is full. The oldest one is cut
  //    at the exact time when this tab saw it, and counted pro rata when it didn't.
  if (lastRec) {
    const floor = now - winMs - MAX_SHIFT_MS;
    for (let m = lastRec - MIN; m + MIN > floor && out.coveredMs < winMs; m -= MIN) {
      const end = Math.min(m + MIN, now);
      const len = Math.min(end - m, winMs - out.coveredMs);
      const r = by.get(m);
      if (len < MIN && m >= liveSince) addLive(end - len, end); // the tab saw this minute: exact
      else if (r) {
        const k = len / MIN;
        out.buy += r[1] * k; out.sell += r[2] * k; out.n += r[3] * k;
        out.coveredMs += len;
      } else if (m >= liveSince) addLive(end - len, end); // recorder gap this tab was open for
    }
  }
  return out;
}

const lbl = (ms: number) => (ms >= 60 * MIN ? `${ms / (60 * MIN)}h` : `${ms / MIN}m`);

/** Put the gap-free window into the read's delta signal (what the flow card and tiles show). */
export function withFlow(b: BiasResult, h: Horizon, sum: (winMs: number) => FlowSum): BiasResult {
  const w = sum(h.longMs);
  if (w.coveredMs < MIN) return b;
  const flow = { min: w.coveredMs / MIN, full: w.coveredMs >= h.longMs - 1000, n: Math.round(w.n) };
  const total = w.buy + w.sell;
  const enough = w.n >= MIN_TRADES && total > 0;
  const net = w.buy - w.sell;
  const ratio = total > 0 ? net / total : 0;
  const s5 = sum(h.shortMs);
  const who = ratio > 0.05 ? "Buyers are lifting offers" : ratio < -0.05 ? "Sellers are hitting bids" : "Aggression is balanced";
  return {
    ...b,
    flow,
    signals: b.signals.map((s) => s.id !== "delta" ? s : enough
      ? {
          ...s,
          available: true,
          why: undefined,
          score: s.available ? s.score : Math.max(-1, Math.min(1, ratio / 0.3)),
          meta: { ratio, net, total },
          value: `${fmtUsd(s5.buy - s5.sell)} ${lbl(h.shortMs)} · ${fmtUsd(net)} ${lbl(h.longMs)}`,
          read: `${who} — ${Math.abs(Math.round(ratio * 100))}% net ${ratio >= 0 ? "buy" : "sell"} imbalance over ${lbl(h.longMs)}.`,
        }
      : { ...s, available: false, meta: undefined, why: `${flow.n ? `Only ${flow.n} trade${flow.n === 1 ? "" : "s"}` : "No trades"} in the last ${lbl(h.longMs)}, too few to say who is in control.` }),
  };
}

/** Recorded OI samples from before this tab opened, then its own. */
export function withRecordedOi(own: CtxSample[], rec: FlowRecent["oi"]): CtxSample[] {
  const first = own[0]?.t ?? Infinity;
  const old = rec.filter((r) => r[0] < first - 5_000).map(([t, markPx, oi, fundingHourly]) => ({ t, markPx, oi, fundingHourly }));
  return old.length ? [...old, ...own] : own;
}
