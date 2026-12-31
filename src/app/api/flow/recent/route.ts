// /api/flow/recent?coin=BTC — the last ~70 minutes the 24/7 recorders saved for one coin:
// 1-min buy / sell volume and 5-min open interest. Lets the Terminal's flow card show full
// 5m / 15m / 1h windows the moment a coin opens (lib/bias/flow-window.ts).
import { NextResponse } from "next/server";
import { supabaseRpc } from "@/lib/track/supabase";
import { requireApproved } from "@/lib/api-guard";
import type { FlowRecent } from "@/lib/bias/flow-window";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = await requireApproved();
  if (denied) return denied;
  const coin = new URL(req.url).searchParams.get("coin") ?? "";
  if (!/^[A-Za-z0-9:]{1,20}$/.test(coin)) return NextResponse.json({ error: "bad request" }, { status: 400 });
  try {
    const d = await supabaseRpc<Omit<FlowRecent, "coin">>("flow_recent", { p_coin: coin });
    return NextResponse.json({ coin, ...d });
  } catch (err) {
    console.error("flow recent error:", err);
    return NextResponse.json({ error: "unavailable" }, { status: 502 });
  }
}
