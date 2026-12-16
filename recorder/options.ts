// ════════════════════════════════════════════════════════════════
// Mako options-levels recorder — GitHub Actions, once an hour.
//
// Records what the Terminal's "Options levels" indicator and the Volatility
// card show (same math: src/lib/vol/options.ts), so we can later measure how
// often price touches a wall and whether it holds or breaks — before any read
// line claims walls "act as support". One row per coin per hour in
// public.opt_levels (see supabase/migrations/20261216_opt_levels.sql):
//   data = { spot, walls: {near, 30d, all}, pain, moves: [1d, 1w, 1m], atm30 }
// Walls are recorded for BTC / ETH only (full Deribit chains); the thin USDC
// chains (SOL, HYPE, XRP, AVAX, TRX) get expected moves only.
//
// Usage:  TRACK_TOKEN=… npx tsx recorder/options.ts
//         OPT_DRY_RUN=1 npx tsx recorder/options.ts   (logs, writes nothing)
// ════════════════════════════════════════════════════════════════

import { buildSurface, expectedMoves, ivAtDays, toRows, type DeribitSummary } from "../src/lib/vol/options";
import { supabaseRpc } from "../src/lib/track/supabase";

const DERIBIT = "https://www.deribit.com/api/v2/public";
const HL_INFO = process.env.HL_INFO_URL ?? "https://api.hyperliquid.xyz/info";
const DRY_RUN = process.env.OPT_DRY_RUN === "1";
const TOKEN = process.env.TRACK_TOKEN ?? "";

const CHAINS: { coin: string; currency: string; base: string; walls: boolean }[] = [
  { coin: "BTC", currency: "BTC", base: "BTC", walls: true },
  { coin: "ETH", currency: "ETH", base: "ETH", walls: true },
  ...["SOL", "HYPE", "XRP", "AVAX", "TRX"].map((c) => ({ coin: c, currency: "USDC", base: `${c}_USDC`, walls: false })),
];

const r = (x: number | null | undefined, dp = 2) => (x == null ? null : +x.toFixed(dp));

async function getJson<T>(url: string, init?: RequestInit, tries = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, init);
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 120)}`);
      return (await res.json()) as T;
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise((ok) => setTimeout(ok, 2000 * i));
    }
  }
}

export function buildRow(coin: string, base: string, walls: boolean, chain: DeribitSummary[], spot: number, now: number) {
  const s = buildSurface(toRows(chain, base), spot, now);
  if (!s) return null;
  const moves = expectedMoves(spot, (d) => ivAtDays(s.term, d)).map((m) => ({ k: m.key, iv: r(m.iv), pct: r(m.pct, 3), lo: r(m.lo, 6), hi: r(m.hi, 6) }));
  const w = (x: (typeof s.walls)["30d"]) => ({
    call: x.call ? { k: x.call.strike, g: Math.round(x.call.gamma), sh: r(x.call.share, 1), oi: Math.round(x.call.oiUsd) } : null,
    put: x.put ? { k: x.put.strike, g: Math.round(x.put.gamma), sh: r(x.put.share, 1), oi: Math.round(x.put.oiUsd) } : null,
  });
  return {
    coin,
    t: new Date(Math.floor(now / 3_600_000) * 3_600_000).toISOString(), // hour bucket; reruns overwrite
    data: {
      spot,
      atm30: r(s.atm30),
      moves,
      ...(walls ? { walls: { near: w(s.walls.near), "30d": w(s.walls["30d"]), all: w(s.walls.all) }, pain: s.weeklyPain ? { k: s.weeklyPain.strike, exp: new Date(s.weeklyPain.expiry).toISOString() } : null } : {}),
    },
  };
}

async function main() {
  if (!TOKEN && !DRY_RUN) throw new Error("TRACK_TOKEN missing");
  const now = Date.now();
  const mids = await getJson<Record<string, string>>(HL_INFO, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "allMids" }) });
  const books = new Map<string, DeribitSummary[]>();
  for (const cur of [...new Set(CHAINS.map((c) => c.currency))]) {
    try {
      const j = await getJson<{ result: DeribitSummary[] }>(`${DERIBIT}/get_book_summary_by_currency?currency=${cur}&kind=option`);
      books.set(cur, j.result);
      console.log(`deribit ${cur}: ${j.result.length} options`);
    } catch (e) {
      console.error(`deribit ${cur} failed:`, (e as Error).message);
    }
  }
  const rows = [];
  for (const c of CHAINS) {
    const spot = +mids[c.coin];
    const chain = books.get(c.currency);
    if (!(spot > 0) || !chain) { console.warn(`skip ${c.coin}: ${!(spot > 0) ? "no HL price" : "no chain"}`); continue; }
    const row = buildRow(c.coin, c.base, c.walls, chain, spot, now);
    if (!row) { console.warn(`skip ${c.coin}: chain too small`); continue; }
    rows.push(row);
    const d = row.data as { moves: { k: string; pct: number | null }[]; walls?: { "30d": { call: { k: number } | null; put: { k: number } | null } } };
    console.log(`${c.coin} spot=${spot} 1d=±${d.moves[0]?.pct}%${d.walls ? ` call=${d.walls["30d"].call?.k} put=${d.walls["30d"].put?.k}` : ""}`);
  }
  if (!rows.length) throw new Error("nothing recorded (Deribit unreachable?)");
  if (DRY_RUN) { console.log("DRY", JSON.stringify(rows[0]).slice(0, 600)); return; }
  const res = await supabaseRpc<{ rows: number }>("opt_levels_ingest", { p_token: TOKEN, p_rows: rows });
  console.log(`wrote ${res.rows} rows`);
}

// Only run when executed directly (tests import buildRow).
if (process.argv[1]?.endsWith("options.ts") && !process.env.OPT_NO_MAIN) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
