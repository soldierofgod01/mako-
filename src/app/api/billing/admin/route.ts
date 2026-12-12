// ═══════════════════════════════════════════════════════════════
// /api/billing/admin — set plans by hand (MAKO_ADMIN_EMAILS only).
//   GET                         → recent accounts, payments, open checkouts
//   POST { email, plan, months | until, founder?, note? }
//        plan "free" revokes. months adds on top of any time left.
// ═══════════════════════════════════════════════════════════════
import { NextResponse } from "next/server";
import { clerkClient, currentUser } from "@clerk/nextjs/server";
import { db, isAdmin, mirrorToClerk } from "@/lib/billing/server";
import type { BillingState } from "@/lib/billing/plans";

export const dynamic = "force-dynamic";

type Row = { user_id: string; [k: string]: unknown };

async function guard() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!isAdmin(user)) return NextResponse.json({ error: "Admins only" }, { status: 403 });
  return null;
}

export async function GET() {
  const denied = await guard();
  if (denied) return denied;
  try {
    const r = await db<{ accounts: Row[]; payments: Row[]; open: Row[]; config: unknown }>("billing_admin_list", {});
    const ids = [...new Set([...r.accounts, ...r.payments, ...r.open].map((x) => x.user_id))].slice(0, 300);
    const emails: Record<string, string> = {};
    if (ids.length) {
      const list = await (await clerkClient()).users.getUserList({ userId: ids, limit: 300 });
      for (const u of list.data) emails[u.id] = u.primaryEmailAddress?.emailAddress ?? u.emailAddresses[0]?.emailAddress ?? "";
    }
    const withEmail = (rows: Row[]) => rows.map((x) => ({ ...x, email: emails[x.user_id] ?? "" }));
    return NextResponse.json({ accounts: withEmail(r.accounts), payments: withEmail(r.payments), open: withEmail(r.open), config: r.config }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("billing admin GET:", String(e).slice(0, 200));
    return NextResponse.json({ error: "Couldn't load billing" }, { status: 502 });
  }
}

export async function POST(req: Request) {
  const denied = await guard();
  if (denied) return denied;
  let body: { email?: string; plan?: string; months?: number; until?: string; founder?: boolean; note?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad JSON" }, { status: 400 }); }
  const email = String(body.email ?? "").trim().toLowerCase();
  const plan = body.plan;
  if (!email.includes("@")) return NextResponse.json({ error: "Enter the user's email" }, { status: 400 });
  if (plan !== "free" && plan !== "founder" && plan !== "pro") return NextResponse.json({ error: "Pick a plan" }, { status: 400 });
  try {
    const list = await (await clerkClient()).users.getUserList({ emailAddress: [email], limit: 2 });
    const target = list.data[0];
    if (!target) return NextResponse.json({ error: "No Mako account with that email. They need to sign in once first" }, { status: 404 });
    let until: string | null = null;
    if (plan !== "free") {
      if (body.until) {
        const t = Date.parse(body.until);
        if (!Number.isFinite(t) || t < Date.now()) return NextResponse.json({ error: "The end date must be in the future" }, { status: 400 });
        until = new Date(t).toISOString();
      } else {
        const months = Math.round(Number(body.months));
        if (!(months >= 1 && months <= 36)) return NextResponse.json({ error: "Months must be 1–36" }, { status: 400 });
        const cur = await db<BillingState>("billing_get", { p_user: target.id });
        const base = cur.plan !== "free" && cur.paid_until ? new Date(cur.paid_until) : new Date();
        base.setUTCMonth(base.getUTCMonth() + months);
        until = base.toISOString();
      }
    }
    const founder = plan === "free" ? false : typeof body.founder === "boolean" ? body.founder : null;
    const note = String(body.note ?? "").slice(0, 300) || null;
    const state = await db<BillingState>("billing_admin_set", { p_user: target.id, p_plan: plan, p_until: until, p_founder: founder, p_note: note });
    await mirrorToClerk(target.id, state);
    return NextResponse.json({ ok: true, email, state });
  } catch (e) {
    console.error("billing admin POST:", String(e).slice(0, 200));
    return NextResponse.json({ error: "Couldn't set the plan" }, { status: 502 });
  }
}
