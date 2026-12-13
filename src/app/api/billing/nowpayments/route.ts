// ═══════════════════════════════════════════════════════════════
// /api/billing/nowpayments — NOWPayments IPN (payment status webhook).
// Public (no Clerk session: NOWPayments calls it), so nothing is trusted
// until the HMAC signature checks out. Pro is credited only on "finished",
// for the intent in order_id, and only if the USD price covers the intent
// (the database re-checks the amount and ignores repeats of the same payment).
// ═══════════════════════════════════════════════════════════════
import { NextResponse } from "next/server";
import { db, mirrorToClerk, queuePaymentEmail } from "@/lib/billing/server";
import { verifyIpn, type Ipn } from "@/lib/billing/nowpayments";
import type { BillingState } from "@/lib/billing/plans";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const text = await req.text();
  let body: Ipn & Record<string, unknown>;
  try { body = JSON.parse(text); } catch { return NextResponse.json({ error: "Bad JSON" }, { status: 400 }); }
  if (!verifyIpn(text, body, req.headers.get("x-nowpayments-sig"))) {
    console.error("nowpayments ipn: bad signature", String(body.payment_id ?? ""));
    return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  }
  const status = String(body.payment_status ?? "");
  const intent = String(body.order_id ?? "");
  console.log("nowpayments ipn", { status, intent, payment: body.payment_id, paid: body.actually_paid, cur: body.pay_currency });
  if (status !== "finished") return NextResponse.json({ ok: true, ignored: status });
  if (!UUID_RE.test(intent) || String(body.price_currency ?? "").toLowerCase() !== "usd") {
    return NextResponse.json({ ok: true, ignored: "not a Mako order" });
  }
  try {
    const tx = `np:${body.payment_id}`;
    const r = await db<BillingState & { user_id?: string }>("billing_pay", {
      p_intent: intent,
      p_tx: tx,
      p_payer: null,
      p_amount: Number(body.price_amount),
    });
    if (r.credited && r.user_id) await mirrorToClerk(r.user_id, r);
    // On a webhook retry the payment is already recorded (credited is false),
    // but the email may not have gone out; the email log stops doubles.
    if (r.user_id) queuePaymentEmail(tx);
    return NextResponse.json({ ok: true, credited: !!r.credited });
  } catch (e) {
    const msg = String(e);
    console.error("nowpayments ipn: credit failed", intent, msg.slice(0, 200));
    // Final answers (short pay, unknown or already-paid order): don't make NOWPayments retry.
    // Anything else (DB down) → 500 so it retries later.
    if (/underpaid|intent closed|no intent/.test(msg)) return NextResponse.json({ ok: true, ignored: "rejected" });
    return NextResponse.json({ error: "Couldn't credit" }, { status: 500 });
  }
}
