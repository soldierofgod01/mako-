import type { ScreenerRow } from "@/lib/screener/build";
import type { MarketStance } from "@/lib/bias/scan";

export interface ScreenerResp {
  rows: ScreenerRow[];
  historyMinutes: number;
  market: MarketStance;
  fetchedAt: number;
  /** The server hadn't read the tracked wallets yet: positioning and liquidation columns are empty. */
  partial?: boolean;
}

/** Kept this long after leaving the Screener, so coming back shows the table at once (and refreshes it). */
export const SCREENER_KEEP_MS = 30 * 60_000;
const OLD_MS = 45_000;
/** Ask again soon after a partial or old table, otherwise every 30s. */
export function screenerRefetchMs(d: ScreenerResp | undefined): number {
  if (d?.partial || (d && Date.now() - d.fetchedAt > OLD_MS)) return 3_000;
  return d?.historyMinutes === 0 ? 5_000 : 30_000;
}

let lastFull: ScreenerResp | null = null;
/** A partial table after a full one keeps the wallet columns it already had. */
export function withWallets(d: ScreenerResp): ScreenerResp {
  if (!d.partial) { lastFull = d; return d; }
  if (!lastFull || d.fetchedAt - lastFull.fetchedAt > 10 * 60_000) return d;
  const was = new Map(lastFull.rows.map((r) => [r.coin, r]));
  return {
    ...d,
    partial: false,
    market: lastFull.market,
    rows: d.rows.map((r) => {
      const w = was.get(r.coin);
      if (!w) return r;
      const { sharpsNet, sharpsN, donorsNet, donorsN, divergence, relative, positioning, liqDistPct, liqUsd, liqSide } = w;
      return { ...r, sharpsNet, sharpsN, donorsNet, donorsN, divergence, relative, positioning, liqDistPct, liqUsd, liqSide };
    }),
  };
}

export const SCREENER_KEY = ["screener-v3"];

export async function fetchScreener(): Promise<ScreenerResp> {
  const r = await fetch("/api/screener");
  if (r.ok) return withWallets(await r.json());
  // Over the rate limit: the fallback below would only add another request.
  if (r.status === 429) throw new Error("screener rate limited");
  // Server couldn't reach Hyperliquid (usually HL rate-limiting Vercel's
  // shared IPs). Fetch the market list from this browser and let the
  // server build the rest from it.
  const hl = await fetch("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "metaAndAssetCtxs" }),
  });
  if (!hl.ok) throw new Error("screener");
  const r2 = await fetch("/api/screener", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: await hl.text(),
  });
  if (!r2.ok) throw new Error("screener");
  return withWallets(await r2.json());
}
