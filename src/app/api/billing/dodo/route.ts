// ═══════════════════════════════════════════════════════════════
// /api/billing/dodo — Dodo Payments webhook (card subscriptions).
// Public (Dodo calls it, no Clerk session), so nothing is trusted until the
// Standard Webhooks signature checks out. Even then the body only tells us
// WHICH subscription changed: its status, product, next billing date and
// owner are re-read from Dodo's API, so a replayed or reordered event can't
// grant more than Dodo currently says.
//   subscription active → Pro until next billing date + 1 day grace
//   charge succeeded    → also logged once in billing_payments
//   on hold / failed / cancelled → status saved; Pro runs out by itself
// ═══════════════════════════════════════════════════════════════
import { NextResponse } from "next/server";
import { db, mirrorToClerk, queuePaymentEmail } from "@/lib/billing/server";
import { dodoConfigured, getSubscription, planForProduct, verifyWebhook } from "@/lib/billing/dodo";
import type { BillingState } from "@/lib/billing/plans";

export const dynamic = "force-dynamic";

const GRACE_MS = 24 * 3600 * 1000;

type Event = {
  type?: string;
  data?: {
    payload_type?: string;
    subscription_id?: string | null;
    payment_id?: string | null;
    total_amount?: number;
    currency?: string;
    status?: string;
    metadata?: Record<string, unknown> | null;
  };
};

export async function POST(req: Request) {
  if (!dodoConfigured()) return NextResponse.json({ error: "Card payments aren't set up" }, { status: 503 });
  const text = await req.text();
  const ok = verifyWebhook(text, {
    id: req.headers.get("webhook-id"),
    ts: req.headers.get("webhook-timestamp"),
    sig: req.headers.get("webhook-signature"),
  });
  if (!ok) {
    console.error("dodo webhook: bad signature", req.headers.get("webhook-id"));
    return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  }
  let ev: Event;
  try { ev = JSON.parse(text); } catch { return NextResponse.json({ error: "Bad JSON" }, { status: 400 }); }
  const type = String(ev.type ?? "");
  const d = ev.data ?? {};
  const subId = d.subscription_id ?? null;
  console.log("dodo webhook", { type, sub: subId, payment: d.payment_id ?? null, status: d.status ?? null });

  const relevant = type.startsWith("subscription.") || type === "payment.succeeded";
  if (!relevant || !subId) return NextResponse.json({ ok: true, ignored: type || "no type" });

  try {
    const sub = await getSubscription(subId);
    const what = planForProduct(sub.product_id);
    if (!what) return NextResponse.json({ ok: true, ignored: "not a Mako product" });
    const user = String(sub.metadata?.mako_user ?? d.metadata?.mako_user ?? "");
    if (!user) {
      console.error("dodo webhook: no mako_user on subscription", subId);
      return NextResponse.json({ ok: true, ignored: "no user" });
    }
    const next = Date.parse(sub.next_billing_date);
    const until = Number.isFinite(next) ? new Date(next + GRACE_MS).toISOString() : null;
    // Only payment.succeeded with money in it is a charge (subscription.renewed repeats
    // the payment id without an amount; a $0 card check at the start of a free period isn't one).
    const paidEvent = type === "payment.succeeded" && !!d.payment_id && typeof d.total_amount === "number" && d.total_amount > 0;
    const charge = paidEvent ? d : null;
    const amount = charge && typeof charge.total_amount === "number" && String(charge.currency ?? "").toUpperCase() === "USD" ? charge.total_amount / 100 : null;
    const r = await db<BillingState & { user_id?: string; credited?: boolean }>("billing_dodo_sync", {
      p_user: user,
      p_plan: what.plan,
      p_period: what.period,
      p_until: until,
      p_tx: charge ? `dodo:${charge.payment_id}` : null,
      p_amount: amount,
      p_customer: sub.customer?.customer_id ?? null,
      p_sub: sub.subscription_id,
      p_status: sub.status,
      p_cancel: !!sub.cancel_at_next_billing_date,
    });
    await mirrorToClerk(user, r).catch((e) => console.error("dodo webhook: clerk mirror failed", String(e).slice(0, 160)));
    // Also on webhook retries: the email log stops doubles.
    if (charge) queuePaymentEmail(`dodo:${charge.payment_id}`);
    return NextResponse.json({ ok: true, status: sub.status, until: r.paid_until });
  } catch (e) {
    // Dodo or the database is down: 500 so Dodo retries later.
    console.error("dodo webhook: failed", subId, String(e).slice(0, 200));
    return NextResponse.json({ error: "Couldn't sync" }, { status: 500 });
  }
}
