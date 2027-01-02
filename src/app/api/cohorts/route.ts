// ═══════════════════════════════════════════════════════════════
// /api/cohorts?coin=BTC — Sharps vs Donors for one coin (Terminal tab).
// ═══════════════════════════════════════════════════════════════

import { after, NextResponse } from "next/server";
import { getCohortSnapshot } from "@/lib/cohorts/server";
import { requireApproved } from "@/lib/api-guard";
import { supabaseSelect } from "@/lib/track/supabase";
import type { CostEntry } from "@/lib/cohorts/cohorts";

/**
 * Entry prices from the ~10k-wallet recorder (row "e:<COIN>" in liq_map, every ~2 min).
 * Used for cost basis / key levels in place of the ~240 sharps+donors wallets when fresh.
 */
async function recorderEntries(coin: string): Promise<{ entries: CostEntry[]; positions: number; t: number } | null> {
  try {
    const rows = await supabaseSelect<{ data: { t: number; positions: number; entries: [number, number][] } }[]>(
      "liq_map", `select=data&coin=eq.${encodeURIComponent(`e:${coin}`)}`);
    const d = rows[0]?.data;
    if (!d?.entries?.length || Date.now() - d.t > 15 * 60_000) return null;
    return { entries: d.entries.map(([px, usd]) => [px, usd, 1] as CostEntry), positions: d.positions, t: d.t };
  } catch { return null; }
}

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const denied = await requireApproved();
  if (denied) return denied;
  const coin = new URL(req.url).searchParams.get("coin");
  if (!coin || !/^[A-Za-z0-9]{1,20}$/.test(coin)) {
    return NextResponse.json({ error: "Invalid coin" }, { status: 400 });
  }
  try {
    const [p, rec] = await Promise.all([getCohortSnapshot(after), recorderEntries(coin)]);
    return NextResponse.json({
      coin,
      updatedAt: p.at,
      tracked: { sharps: p.sharpsOk, donors: p.donorsOk },
      data: p.byCoin[coin] ?? null,
      // Own field, so the sharps/donors data (Terminal, divergence) is untouched.
      entries: rec?.entries ?? null,
      entriesFrom: rec ? { positions: rec.positions, t: rec.t } : null,
    });
  } catch (err) {
    console.error("Cohorts API error:", err);
    return NextResponse.json({ error: "Failed to load wallet cohorts" }, { status: 502 });
  }
}
