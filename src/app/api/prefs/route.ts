// ═══════════════════════════════════════════════════════════════
// /api/prefs — the signed-in user's settings, synced across devices.
//   GET               → { data: { "mako:…": "<raw string>" }, updated_at }
//   PUT { set, del }  → merges set, removes del (per key, so two devices
//                       changing different settings don't clash)
// The user id comes from the Clerk session, never from the request body.
// Stored through token-checked Postgres functions (see
// supabase/migrations/20261206_user_prefs.sql). Without MAKO_PREFS_TOKEN the
// route answers 503 and the app keeps settings in the browser only.
// ═══════════════════════════════════════════════════════════════

import { NextResponse } from "next/server";
import { requireApproved } from "@/lib/auth-guard";
import { auth } from "@clerk/nextjs/server";
import { supabaseRpc } from "@/lib/track/supabase";

export const dynamic = "force-dynamic";

const TOKEN = process.env.MAKO_PREFS_TOKEN;
const KEY_RE = /^mako:[A-Za-z0-9:._-]{1,120}$/;
const MAX_BODY = 1_500_000;

export async function GET() {
  { const denied = await requireApproved(); if (denied) return denied; }
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!TOKEN) return NextResponse.json({ error: "Sync not configured" }, { status: 503 });
  try {
    const r = await supabaseRpc<{ data?: Record<string, string>; updated_at?: string }>("prefs_get", { p_token: TOKEN, p_user: userId });
    return NextResponse.json({ data: r.data ?? {}, updated_at: r.updated_at ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("prefs GET:", String(e).slice(0, 200));
    return NextResponse.json({ error: "Couldn't load settings" }, { status: 502 });
  }
}

export async function PUT(req: Request) {
  { const denied = await requireApproved(); if (denied) return denied; }
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!TOKEN) return NextResponse.json({ error: "Sync not configured" }, { status: 503 });
  const text = await req.text();
  if (text.length > MAX_BODY) return NextResponse.json({ error: "Too large" }, { status: 413 });
  let body: { set?: Record<string, unknown>; del?: unknown[] };
  try { body = JSON.parse(text); } catch { return NextResponse.json({ error: "Bad JSON" }, { status: 400 }); }
  const set: Record<string, string> = {};
  for (const [k, v] of Object.entries(body.set ?? {})) if (KEY_RE.test(k) && typeof v === "string") set[k] = v;
  const del = (Array.isArray(body.del) ? body.del : []).filter((k): k is string => typeof k === "string" && KEY_RE.test(k)).slice(0, 500);
  if (!Object.keys(set).length && !del.length) return NextResponse.json({ ok: true });
  try {
    await supabaseRpc("prefs_patch", { p_token: TOKEN, p_user: userId, p_set: set, p_del: del });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("prefs PUT:", String(e).slice(0, 200));
    return NextResponse.json({ error: "Couldn't save settings" }, { status: 502 });
  }
}
