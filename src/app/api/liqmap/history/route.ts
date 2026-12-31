// ═══════════════════════════════════════════════════════════════
// /api/liqmap/history?coin=BTC&from=<ms> — liquidation map frames (one per
// 5 min, biggest ~30 coins, kept 7 days) for the heatmap behind the candles.
// ═══════════════════════════════════════════════════════════════

import { NextResponse } from "next/server";
import { supabaseRpc, supabaseSelect } from "@/lib/track/supabase";
import { coarsenHeat, type LiqHeatFrame } from "@/lib/liqmap/liqmap";
import { requireApproved } from "@/lib/api-guard";
import { readFrom } from "@/lib/api-params";

export const dynamic = "force-dynamic";

const TTL = 60_000;
const MAX_SPAN = 7 * 24 * 60 * 60_000;
const g = globalThis as unknown as { __makoLiqHist?: Map<string, { at: number; body: unknown }> };
const cache = (g.__makoLiqHist ??= new Map());

export async function GET(req: Request) {
  const denied = await requireApproved();
  if (denied) return denied;
  const u = new URL(req.url);
  const coin = u.searchParams.get("coin");
  if (!coin || !/^[A-Za-z0-9]{1,20}$/.test(coin)) return NextResponse.json({ error: "Invalid coin" }, { status: 400 });
  const now = Date.now();
  // Round `from` to the hour so open tabs share one cache entry.
  const fromReq = readFrom(u.searchParams.get("from"), now - 24 * 60 * 60_000, now);
  if (fromReq === null) return NextResponse.json({ error: "Invalid from" }, { status: 400 });
  const from = Math.floor(Math.max(fromReq, now - MAX_SPAN) / 3_600_000) * 3_600_000;
  const key = `${coin}:${from}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < TTL) return NextResponse.json(hit.body);
  try {
    // Size the detail by the history that exists, not the range asked for
    // (a 7-day request on a coin with 16h recorded should get full detail).
    const first = await supabaseSelect<{ t: string }[]>("liq_map_hist", `select=t&coin=eq.${encodeURIComponent(coin)}&t=gte.${new Date(from).toISOString()}&order=t.asc&limit=1`);
    if (!first.length) { const body = { coin, from, frames: [] }; cache.set(key, { at: now, body }); return NextResponse.json(body); }
    const start = Math.max(from, Date.parse(first[0].t));
    // One frame per `every` minutes, chosen in the database (~400 frames max).
    const spanMin = (now - start) / 60_000;
    const every = [5, 10, 15, 30, 60].find((m) => spanMin / m <= 400) ?? 60;
    const rows = await supabaseRpc<{ t: string; data: Omit<LiqHeatFrame, "t"> }[]>("liq_hist_get", {
      p_coin: coin, p_from: new Date(from).toISOString(), p_every_min: every,
    });
    let frames: LiqHeatFrame[] = rows.map((r) => ({ t: Date.parse(r.t), ...r.data }));
    // Rows widened on multi-day spans (the chart can't show $13 rows at that zoom anyway).
    const spanH = (now - start) / 3_600_000;
    // Target row width (fraction of price) for the span; frames already at least that wide stay as they are.
    const target = spanH > 72 ? 0.0024 : spanH > 24 ? 0.0012 : spanH > 8 ? 0.0006 : 0;
    if (target > 0) frames = frames.map((f) => coarsenHeat(f, Math.floor((f.px * target) / f.step)));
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
