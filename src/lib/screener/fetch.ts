import type { ScreenerRow } from "@/lib/screener/build";
import type { MarketStance } from "@/lib/bias/scan";

export interface ScreenerResp {
  rows: ScreenerRow[];
  historyMinutes: number;
  market: MarketStance;
  fetchedAt: number;
}

export const SCREENER_KEY = ["screener-v3"];

export async function fetchScreener(): Promise<ScreenerResp> {
  const r = await fetch("/api/screener");
  if (r.ok) return r.json();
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
  return r2.json();
}
