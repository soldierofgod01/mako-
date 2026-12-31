// ════════════════════════════════════════════════════════════════
// Options-levels recording — shared by /api/track/options (called hourly by
// Supabase pg_cron, the main path) and recorder/options.ts (GitHub Actions,
// backup; GitHub only ran its hourly schedule every 4–6h in Dec 2026).
// One row per coin per hour in public.opt_levels (upsert, so two writers in the
// same hour just overwrite): data = { spot, atm30, moves[1d,1w,1m], walls{near,30d,all}, pain }.
// Walls / pain for BTC and ETH only (full Deribit chains); thin USDC chains get moves only.
// ════════════════════════════════════════════════════════════════
import { buildSurface, expectedMoves, ivAtDays, toRows, type DeribitSummary, type Walls } from "./options";

const DERIBIT = "https://www.deribit.com/api/v2/public";
const HL_INFO = "https://api.hyperliquid.xyz/info";

export const OPT_CHAINS: { coin: string; currency: string; base: string; walls: boolean }[] = [
  { coin: "BTC", currency: "BTC", base: "BTC", walls: true },
  { coin: "ETH", currency: "ETH", base: "ETH", walls: true },
  ...["SOL", "HYPE", "XRP", "AVAX", "TRX"].map((c) => ({ coin: c, currency: "USDC", base: `${c}_USDC`, walls: false })),
];

const r = (x: number | null | undefined, dp = 2) => (x == null ? null : +x.toFixed(dp));

async function getJson<T>(url: string, init?: RequestInit, tries = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { ...init, cache: "no-store" });
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 120)}`);
      return (await res.json()) as T;
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise((ok) => setTimeout(ok, 1500 * i));
    }
  }
}

export interface OptRow { coin: string; t: string; data: Record<string, unknown> }

export function buildOptRow(coin: string, base: string, walls: boolean, chain: DeribitSummary[], spot: number, now: number): OptRow | null {
  const s = buildSurface(toRows(chain, base), spot, now);
  if (!s) return null;
  const moves = expectedMoves(spot, (d) => ivAtDays(s.term, d)).map((m) => ({ k: m.key, iv: r(m.iv), pct: r(m.pct, 3), lo: r(m.lo, 6), hi: r(m.hi, 6) }));
  const w = (x: Walls) => ({
    call: x.call ? { k: x.call.strike, g: Math.round(x.call.gamma), sh: r(x.call.share, 1), oi: Math.round(x.call.oiUsd) } : null,
    put: x.put ? { k: x.put.strike, g: Math.round(x.put.gamma), sh: r(x.put.share, 1), oi: Math.round(x.put.oiUsd) } : null,
  });
  return {
    coin,
    t: new Date(Math.floor(now / 3_600_000) * 3_600_000).toISOString(), // hour bucket
    data: {
      spot,
      atm30: r(s.atm30),
      moves,
      ...(walls ? { walls: { near: w(s.walls.near), "30d": w(s.walls["30d"]), all: w(s.walls.all) }, pain: s.weeklyPain ? { k: s.weeklyPain.strike, exp: new Date(s.weeklyPain.expiry).toISOString() } : null } : {}),
    },
  };
}

/** Fetch Hyperliquid mids + Deribit chains and build this hour's rows. Logs go to `log`. */
export async function collectOptRows(now = Date.now(), log: (m: string) => void = () => {}): Promise<OptRow[]> {
  const mids = await getJson<Record<string, string>>(HL_INFO, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "allMids" }) });
  const books = new Map<string, DeribitSummary[]>();
  await Promise.all([...new Set(OPT_CHAINS.map((c) => c.currency))].map(async (cur) => {
    try {
      const j = await getJson<{ result: DeribitSummary[] }>(`${DERIBIT}/get_book_summary_by_currency?currency=${cur}&kind=option`);
      books.set(cur, j.result);
      log(`deribit ${cur}: ${j.result.length} options`);
    } catch (e) {
      log(`deribit ${cur} failed: ${(e as Error).message}`);
    }
  }));
  const rows: OptRow[] = [];
  for (const c of OPT_CHAINS) {
    const spot = +mids[c.coin];
    const chain = books.get(c.currency);
    if (!(spot > 0) || !chain) { log(`skip ${c.coin}: ${!(spot > 0) ? "no HL price" : "no chain"}`); continue; }
    const row = buildOptRow(c.coin, c.base, c.walls, chain, spot, now);
    if (row) rows.push(row); else log(`skip ${c.coin}: chain too small`);
  }
  return rows;
}
