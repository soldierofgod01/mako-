// ═══════════════════════════════════════════════════════════════
// /api/regime?coin=BTC — the Bias card's range regime (1h + 4h reads).
// Computed here, not in the browser, so the model stays on the server and
// Pro coins can be locked: free accounts get the full read for BTC only;
// on other coins they get just the state name (for the locked teaser).
// Candles and reads are cached per coin until the next 5-minute close.
// ═══════════════════════════════════════════════════════════════
import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { barsNeeded, computeRegime, REGIME_1H, REGIME_4H, type RCandle, type RegimeConfig, type RegimeRead } from "@/lib/bias/regime";
import { hasProAccess } from "@/lib/billing/server";

export const dynamic = "force-dynamic";

const HL_INFO = "https://api.hyperliquid.xyz/info";
const FREE_COINS = new Set(["BTC"]);

async function candles(coin: string, cfg: RegimeConfig): Promise<RCandle[]> {
  const now = Date.now();
  const startTime = now - (barsNeeded(cfg) + 20) * cfg.barMs;
  const r = await fetch(HL_INFO, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "candleSnapshot", req: { coin, interval: cfg.interval, startTime, endTime: now } }),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`HL ${r.status}`);
  const raw = (await r.json()) as { t: number; o: string; h: string; l: string; c: string }[];
  return (Array.isArray(raw) ? raw : []).map((k) => ({ t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c }));
}

type Reads = { h1: RegimeRead | null; h4: RegimeRead | null };
const cache = new Map<string, { at: number; until: number; reads: Promise<Reads> }>();
const next5m = () => Date.now() + 300_000 - (Date.now() % 300_000) + 4_000;

function readsFor(coin: string): Promise<Reads> {
  const hit = cache.get(coin);
  if (hit && Date.now() < hit.until) return hit.reads;
  const reads = Promise.all([candles(coin, REGIME_1H), candles(coin, REGIME_4H)]).then(([k5, k15]) => {
    const now = Date.now();
    return { h1: computeRegime(k5, REGIME_1H, now), h4: computeRegime(k15, REGIME_4H, now) };
  });
  cache.set(coin, { at: Date.now(), until: next5m(), reads });
  reads.catch(() => cache.delete(coin));
  if (cache.size > 400) cache.clear();
  return reads;
}

export async function GET(req: Request) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const coin = new URL(req.url).searchParams.get("coin") ?? "";
  if (!/^[A-Za-z0-9]{1,20}$/.test(coin)) return NextResponse.json({ error: "Invalid coin" }, { status: 400 });
  try {
    const reads = await readsFor(coin);
    const open = FREE_COINS.has(coin.toUpperCase()) || (await hasProAccess(userId));
    if (open) return NextResponse.json({ locked: false, ...reads }, { headers: { "Cache-Control": "private, no-store" } });
    return NextResponse.json(
      { locked: true, h1: null, h4: null, state4h: reads.h4?.state ?? null, state1h: reads.h1?.state ?? null },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (e) {
    console.error("regime:", coin, String(e).slice(0, 160));
    return NextResponse.json({ error: "Couldn't load candles" }, { status: 502 });
  }
}
