// ═══════════════════════════════════════════════════════════════
// /api/liqmap?coin=BTC — the latest liquidation map for one coin, written by
// the wallet recorder (recorder/wallets.ts) every ~2 min. Read from Supabase
// with a 30s per-instance cache (every open Terminal polls this).
// ═══════════════════════════════════════════════════════════════

import { NextResponse } from "next/server";
import { requireApproved } from "@/lib/auth-guard";
import { supabaseSelect } from "@/lib/track/supabase";
import type { LiqMapCoin, LiqMapMeta } from "@/lib/liqmap/liqmap";

export const dynamic = "force-dynamic";

const TTL = 30_000;
const g = globalThis as unknown as { __makoLiq?: Map<string, { at: number; body: unknown }> };
const cache = (g.__makoLiq ??= new Map());

export async function GET(req: Request) {
  { const denied = await requireApproved(); if (denied) return denied; }
  const coin = new URL(req.url).searchParams.get("coin");
  if (!coin || !/^[A-Za-z0-9]{1,20}$/.test(coin)) {
    return NextResponse.json({ error: "Invalid coin" }, { status: 400 });
  }
  const hit = cache.get(coin);
  if (hit && Date.now() - hit.at < TTL) return NextResponse.json(hit.body);
  try {
    const rows = await supabaseSelect<{ coin: string; data: unknown }[]>(
      "liq_map",
      `select=coin,data&coin=in.(${encodeURIComponent(coin)},__meta)`
    );
    const map = (rows.find((r) => r.coin === coin)?.data ?? null) as LiqMapCoin | null;
    const meta = (rows.find((r) => r.coin === "__meta")?.data ?? null) as LiqMapMeta | null;
    // Older than 15 min = the recorder is down; say so rather than draw stale levels.
    const stale = !meta || Date.now() - meta.t > 15 * 60_000;
    const body = { coin, map: stale ? null : map, meta, stale };
    cache.set(coin, { at: Date.now(), body });
    if (cache.size > 500) cache.clear();
    return NextResponse.json(body);
  } catch (err) {
    console.error("liqmap API error:", String(err).slice(0, 200));
    if (hit) return NextResponse.json(hit.body);
    return NextResponse.json({ error: "Failed to load liquidation map" }, { status: 502 });
  }
}
