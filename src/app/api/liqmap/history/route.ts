// ═══════════════════════════════════════════════════════════════
// /api/liqmap/history?coin=BTC&from=<ms> — liquidation map frames (one per
// 5 min, biggest ~30 coins, kept 7 days) for the heatmap behind the candles.
// ═══════════════════════════════════════════════════════════════

import { NextResponse } from "next/server";
import { supabaseSelect } from "@/lib/track/supabase";
import type { LiqHeatFrame } from "@/lib/liqmap/liqmap";

export const dynamic = "force-dynamic";

const TTL = 60_000;
const MAX_SPAN = 7 * 24 * 60 * 60_000;
const g = globalThis as unknown as { __makoLiqHist?: Map<string, { at: number; body: unknown }> };
const cache = (g.__makoLiqHist ??= new Map());

export async function GET(req: Request) {
  const u = new URL(req.url);
  const coin = u.searchParams.get("coin");
  if (!coin || !/^[A-Za-z0-9]{1,20}$/.test(coin)) return NextResponse.json({ error: "Invalid coin" }, { status: 400 });
  const now = Date.now();
  // Round `from` to the hour so open tabs share one cache entry.
  const fromReq = Number(u.searchParams.get("from")) || now - 24 * 60 * 60_000;
  const from = Math.floor(Math.max(fromReq, now - MAX_SPAN) / 3_600_000) * 3_600_000;
  const key = `${coin}:${from}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < TTL) return NextResponse.json(hit.body);
  try {
    const rows = await supabaseSelect<{ t: string; data: Omit<LiqHeatFrame, "t"> }[]>(
      "liq_map_hist",
      `select=t,data&coin=eq.${encodeURIComponent(coin)}&t=gte.${new Date(from).toISOString()}&order=t.asc&limit=2100`
    );
    const frames: LiqHeatFrame[] = rows.map((r) => ({ t: Date.parse(r.t), ...r.data }));
    const body = { coin, from, frames };
    cache.set(key, { at: now, body });
    if (cache.size > 300) cache.clear();
    return NextResponse.json(body);
  } catch (err) {
    console.error("liqmap history error:", String(err).slice(0, 200));
    if (hit) return NextResponse.json(hit.body);
    return NextResponse.json({ error: "Failed to load liquidation history" }, { status: 502 });
  }
}
