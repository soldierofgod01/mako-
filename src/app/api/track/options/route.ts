// ═══════════════════════════════════════════════════════════════
// /api/track/options — called hourly by Supabase pg_cron (job "mako-options-tick").
// Records options levels (walls, max pain, ±1σ moves) to public.opt_levels.
// Protected by the shared track token; the database function re-checks it.
// Logic in src/lib/vol/record.ts (also used by the GitHub backup recorder).
// ═══════════════════════════════════════════════════════════════
import { NextResponse } from "next/server";
import { cronToken } from "@/lib/track/cron-auth";
import { collectOptRows } from "@/lib/vol/record";
import { supabaseRpc } from "@/lib/track/supabase";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const token = await cronToken(req);
  if (!token) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const log: string[] = [];
  try {
    const rows = await collectOptRows(Date.now(), (m) => log.push(m));
    if (!rows.length) throw new Error("nothing to record (Deribit unreachable?)");
    const res = await supabaseRpc<{ rows: number }>("opt_levels_ingest", { p_token: token, p_rows: rows });
    return NextResponse.json({ ok: true, rows: res.rows, log });
  } catch (e) {
    console.error("[track/options]", (e as Error).message, log.join(" | "));
    return NextResponse.json({ ok: false, error: (e as Error).message, log }, { status: 500 });
  }
}
