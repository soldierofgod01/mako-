// /api/screener/trails?w=1h|4h|24h — each coin's recent path for the
// Positioning map: positioning + price at evenly spaced recorder ticks across
// the window. Read from track_snapshots (written every 15 min by
// /api/track/tick; only coins with a real read — |positioning| ≥ 10 or a
// vs-mkt value — are stored, so quiet coins simply have no trail).
import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { supabaseSelect } from "@/lib/track/supabase";
import { hasProAccess } from "@/lib/billing/server";

export const dynamic = "force-dynamic";

const WINDOWS = {
  "1h": { span: 60, step: 15 },
  "4h": { span: 240, step: 30 },
  "24h": { span: 1440, step: 180 },
} as const;
type Win = keyof typeof WINDOWS;

interface Snap { t: string; coin: string; positioning: number; px: number }
export interface TrailPoint { t: number; pos: number; px: number }

// Shared result per window for 60s (was CDN-cached; a CDN copy would skip the Pro check).
const memo = new Map<string, { at: number; body: unknown }>();

export async function GET(req: Request) {
  // Positioning map is Pro.
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!(await hasProAccess(userId))) return NextResponse.json({ error: "Mako Pro required", locked: true }, { status: 402 });
  // Only the three windows: any other value would add a cache entry and a database read of its own.
  const raw = new URL(req.url).searchParams.get("w") ?? "4h";
  if (!Object.hasOwn(WINDOWS, raw)) return NextResponse.json({ error: "Invalid window" }, { status: 400 });
  const w = raw as Win;
  const cfg = WINDOWS[w];
  const hit = memo.get(w);
  if (hit && Date.now() - hit.at < 60_000) return NextResponse.json(hit.body, { headers: { "Cache-Control": "private, no-store" } });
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
    const body = { window: w, end, trails };
    memo.set(w, { at: Date.now(), body });
    return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("trails error:", err);
    return NextResponse.json({ error: "Trails unavailable" }, { status: 502 });
  }
}
