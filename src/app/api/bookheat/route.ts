// ═══════════════════════════════════════════════════════════════
// /api/bookheat?coin=BTC&from=<ms> — recorded order-book heatmap frames
// (wallet recorder → Supabase book_heat). Top ~50 coins by volume.
// Last 6h at 1-min resolution, older (up to 7 days) at 15-min, so the
// response stays small; the live book takes over from where this ends.
// ═══════════════════════════════════════════════════════════════

import { NextResponse } from "next/server";
import { supabaseSelect } from "@/lib/track/supabase";
import { requireApproved } from "@/lib/api-guard";
import { readFrom } from "@/lib/api-params";

export const dynamic = "force-dynamic";

const FINE_SPAN = 6 * 60 * 60_000;
const MAX_SPAN = 7 * 24 * 60 * 60_000;
const TTL = 60_000;

type Lv = [number, number];
interface Row { t: string; res: string; data: { fineTick: number; coarseTick: number; fine: Lv[]; coarse: Lv[] } }
const g = globalThis as unknown as { __makoBookHeat?: Map<string, { at: number; body: unknown }> };
const cache = (g.__makoBookHeat ??= new Map());

export async function GET(req: Request) {
  const denied = await requireApproved();
  if (denied) return denied;
  const u = new URL(req.url);
  const coin = u.searchParams.get("coin") ?? "";
  if (!/^[A-Za-z0-9]{1,20}$/.test(coin)) return NextResponse.json({ error: "Invalid coin" }, { status: 400 });
  const now = Date.now();
  const fromReq = readFrom(u.searchParams.get("from"), now - FINE_SPAN, now);
  if (fromReq === null) return NextResponse.json({ error: "Invalid from" }, { status: 400 });
  const from = Math.floor(Math.max(fromReq, now - MAX_SPAN) / 900_000) * 900_000;
  const split = Math.max(from, Math.floor((now - FINE_SPAN) / 60_000) * 60_000);
  const key = `${coin}:${from}`;
  const hit = cache.get(key);
  if (hit && now - hit.at < TTL) return NextResponse.json(hit.body);
  try {
    const iso = (ms: number) => new Date(ms).toISOString();
    const [coarse, fine] = await Promise.all([
      split > from
        ? supabaseSelect<Row[]>("book_heat", `select=t,res,data&coin=eq.${coin}&res=eq.15m&t=gte.${iso(from)}&t=lt.${iso(split)}&order=t.asc&limit=700`)
        : Promise.resolve([] as Row[]),
      supabaseSelect<Row[]>("book_heat", `select=t,res,data&coin=eq.${coin}&res=eq.1m&t=gte.${iso(split)}&order=t.asc&limit=400`),
    ]);
    const frames = [...coarse, ...fine].map((r) => ({ t: Date.parse(r.t), res: r.res, ...r.data }));
    const body = { coin, from, frames };
    cache.set(key, { at: now, body });
    if (cache.size > 100) cache.clear();
    return NextResponse.json(body);
  } catch (err) {
    console.error("bookheat error:", String(err).slice(0, 200));
    if (hit) return NextResponse.json(hit.body);
    return NextResponse.json({ error: "Failed to load heatmap history" }, { status: 502 });
  }
}
