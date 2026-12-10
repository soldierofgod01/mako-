// /api/screener/trails?w=1h|4h|24h — each coin's recent path for the
// Positioning map: positioning + price at evenly spaced recorder ticks across
// the window. Read from track_snapshots (written every 15 min by
// /api/track/tick; only coins with a real read — |positioning| ≥ 10 or a
// vs-mkt value — are stored, so quiet coins simply have no trail).
import { NextResponse } from "next/server";
import { requireApproved } from "@/lib/auth-guard";
import { supabaseSelect } from "@/lib/track/supabase";

export const dynamic = "force-dynamic";

const WINDOWS = {
  "1h": { span: 60, step: 15 },
  "4h": { span: 240, step: 30 },
  "24h": { span: 1440, step: 180 },
} as const;
type Win = keyof typeof WINDOWS;

interface Snap { t: string; coin: string; positioning: number; px: number }
export interface TrailPoint { t: number; pos: number; px: number }

export async function GET(req: Request) {
  { const denied = await requireApproved(); if (denied) return denied; }
  const w = (new URL(req.url).searchParams.get("w") ?? "4h") as Win;
  const cfg = WINDOWS[w] ?? WINDOWS["4h"];
  try {
    // Anchor on the latest stored tick (the cron can lag a minute or two).
    const last = await supabaseSelect<{ t: string }[]>("track_snapshots", "select=t&order=t.desc&limit=1");
    if (!last.length) return NextResponse.json({ window: w, trails: {} });
    const end = new Date(last[0].t).getTime();
    const times: string[] = [];
    for (let m = cfg.span; m >= 0; m -= cfg.step) times.push(new Date(end - m * 60_000).toISOString());
    const rows = await supabaseSelect<Snap[]>(
      "track_snapshots",
      `select=t,coin,positioning,px&t=in.(${times.map((t) => `"${t}"`).join(",")})&order=t.asc&limit=5000`
    );
    const trails: Record<string, TrailPoint[]> = {};
    for (const r of rows) {
      if (!(r.px > 0)) continue;
      (trails[r.coin] ??= []).push({ t: new Date(r.t).getTime(), pos: r.positioning, px: r.px });
    }
    return NextResponse.json(
      { window: w, end, trails },
      { headers: { "Vercel-CDN-Cache-Control": "s-maxage=60, stale-while-revalidate=300" } }
    );
  } catch (err) {
    console.error("trails error:", err);
    return NextResponse.json({ error: "Trails unavailable" }, { status: 502 });
  }
}
