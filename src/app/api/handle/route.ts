// ═══════════════════════════════════════════════════════════════
// /api/handle — unique @handles (see supabase/migrations/20261208_handles.sql).
//   GET                → { handle }            the signed-in user's handle
//   GET ?check=name    → { status }            ok | mine | invalid | reserved | taken | cooldown
//   POST { handle }    → { status, handle? }   claim or switch (old one held 7 days)
//   DELETE             → { status: "ok" }      drop the handle
// The user comes from the Clerk session; reserved handles are matched against
// the account's verified email, never anything the browser sends.
// ═══════════════════════════════════════════════════════════════

import { NextResponse } from "next/server";
import { requireApproved } from "@/lib/auth-guard";
import { auth, currentUser } from "@clerk/nextjs/server";
import { supabaseRpc } from "@/lib/track/supabase";

export const dynamic = "force-dynamic";

const TOKEN = process.env.MAKO_PREFS_TOKEN;
const NO_STORE = { "Cache-Control": "no-store" };

async function verifiedEmail(): Promise<string | null> {
  const u = await currentUser();
  const e = u?.emailAddresses.find((a) => a.id === u.primaryEmailAddressId) ?? u?.emailAddresses[0];
  return e && e.verification?.status === "verified" ? e.emailAddress.toLowerCase() : null;
}

const clean = (h: unknown) => (typeof h === "string" ? h.trim().replace(/^@/, "").toLowerCase().slice(0, 40) : "");

async function guard() {
  const { userId } = await auth();
  if (!userId) return { res: NextResponse.json({ error: "Sign in required" }, { status: 401 }) };
  if (!TOKEN) return { res: NextResponse.json({ error: "Handles not configured" }, { status: 503 }) };
  return { userId };
}

export async function GET(req: Request) {
  { const denied = await requireApproved(); if (denied) return denied; }
  const g = await guard();
  if (g.res) return g.res;
  const check = new URL(req.url).searchParams.get("check");
  try {
    if (check !== null) {
      const r = await supabaseRpc<{ status: string }>("handle_check", { p_token: TOKEN, p_user: g.userId, p_handle: clean(check), p_email: await verifiedEmail() });
      return NextResponse.json(r, { headers: NO_STORE });
    }
    const r = await supabaseRpc<{ handle: string | null }>("handle_get", { p_token: TOKEN, p_user: g.userId });
    return NextResponse.json({ handle: r.handle ?? null }, { headers: NO_STORE });
  } catch (e) {
    console.error("handle GET:", String(e).slice(0, 200));
    return NextResponse.json({ error: "Couldn't check handle" }, { status: 502 });
  }
}

export async function POST(req: Request) {
  { const denied = await requireApproved(); if (denied) return denied; }
  const g = await guard();
  if (g.res) return g.res;
  let body: { handle?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad JSON" }, { status: 400 }); }
  try {
    const r = await supabaseRpc<{ status: string; handle?: string }>("handle_claim", { p_token: TOKEN, p_user: g.userId, p_handle: clean(body.handle), p_email: await verifiedEmail() });
    return NextResponse.json(r, { status: r.status === "ok" ? 200 : 409, headers: NO_STORE });
  } catch (e) {
    console.error("handle POST:", String(e).slice(0, 200));
    return NextResponse.json({ error: "Couldn't save handle" }, { status: 502 });
  }
}

export async function DELETE() {
  { const denied = await requireApproved(); if (denied) return denied; }
  const g = await guard();
  if (g.res) return g.res;
  try {
    await supabaseRpc("handle_release", { p_token: TOKEN, p_user: g.userId });
    return NextResponse.json({ status: "ok" }, { headers: NO_STORE });
  } catch (e) {
    console.error("handle DELETE:", String(e).slice(0, 200));
    return NextResponse.json({ error: "Couldn't remove handle" }, { status: 502 });
  }
}
