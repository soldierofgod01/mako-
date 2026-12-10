// /api/track/signals — grades of the Screener's preset screens (Squeeze setup,
// Crowded longs). Logged in Postgres on every 5-min market tick.
import { NextResponse } from "next/server";
import { requireApproved } from "@/lib/auth-guard";
import { supabaseRpc } from "@/lib/track/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  { const denied = await requireApproved(); if (denied) return denied; }
  try {
    return NextResponse.json(await supabaseRpc("signal_stats", {}));
  } catch (err) {
    console.error("signal stats error:", err);
    return NextResponse.json({ error: "Signal track record unavailable" }, { status: 502 });
  }
}
