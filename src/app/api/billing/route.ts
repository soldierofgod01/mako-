// ═══════════════════════════════════════════════════════════════
// /api/billing — the signed-in user's plan and USDC checkout.
//   GET                                   → state (checks the open payment first)
//   POST { action: "create", network, payer, period }  → start a payment
//        network "np" = NOWPayments hosted checkout (no payer needed; the
//        response's intent.ext_url is the page to send the user to)
//   POST { action: "cancel" }                            → drop the open payment
//   POST { action: "card", period }   → Dodo card checkout (auto-renewing);
//        response { url } is Dodo's hosted page
//   POST { action: "portal" }         → { url } of Dodo's billing portal
//        (change card, cancel, invoices) for a card subscriber
// Prices and the founder/pro decision come from the database, never the
// request. The user id comes from the Clerk session.
// ═══════════════════════════════════════════════════════════════
import { NextResponse } from "next/server";
import { auth, currentUser } from "@clerk/nextjs/server";
import { billingConfigured, checkPayment, db, isAdmin, mirrorToClerk } from "@/lib/billing/server";
import { arbStartBlock } from "@/lib/billing/detect";
import { createInvoice, nowpaymentsConfigured } from "@/lib/billing/nowpayments";
import { createCheckout, dodoConfigured, portalLink, productFor } from "@/lib/billing/dodo";
import { PAY_ADDRESS, type BillingState } from "@/lib/billing/plans";
import { overLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const ADDR_RE = /^0x[0-9a-fA-F]{40}$/;
const noStore = { "Cache-Control": "no-store" };

async function respond(state: BillingState, admin: boolean) {
  // Card checkout shows only when Dodo is set up for this environment and both of the
  // user's products exist (live has no keys or product ids until Dodo approves).
  const card_enabled = dodoConfigured() && !!productFor(state.offer, "month") && !!productFor(state.offer, "year");
  return NextResponse.json({ ...state, pay_to: PAY_ADDRESS, admin, card_enabled }, { headers: noStore });
}

export async function GET() {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!billingConfigured()) return NextResponse.json({ error: "Billing not configured" }, { status: 503 });
  const user = await currentUser();
  try {
    let state = await db<BillingState>("billing_get", { p_user: userId });
    if (state.intent) {
      try { state = await checkPayment(userId, state); } catch (e) { console.error("billing check:", String(e).slice(0, 200)); }
    }
    // Keep Clerk in step if a plan was changed in the database directly.
    const meta = (user?.publicMetadata ?? {}) as { plan?: unknown; plan_until?: unknown };
    const want = state.plan !== "free" ? state.plan : null;
    if ((meta.plan ?? null) !== want || (want && meta.plan_until !== state.paid_until)) {
      await mirrorToClerk(userId, state).catch(() => {});
    }
    return respond(state, !!user && isAdmin(user));
  } catch (e) {
    console.error("billing GET:", String(e).slice(0, 200));
    return NextResponse.json({ error: "Couldn't load your plan" }, { status: 502 });
  }
}

export async function POST(req: Request) {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!billingConfigured()) return NextResponse.json({ error: "Billing not configured" }, { status: 503 });
  let body: { action?: string; network?: string; payer?: string; period?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad JSON" }, { status: 400 }); }
  if (body.action === "create" || body.action === "card") {
    const limited = await overLimit("mako-checkout", userId, req.headers, "Too many checkout attempts. Wait 10 minutes and try again");
    if (limited) return limited;
  }
  const user = await currentUser();
  const admin = !!user && isAdmin(user);
  try {
    if (body.action === "cancel") {
      return respond(await db<BillingState>("billing_intent_cancel", { p_user: userId }), admin);
    }
    if (body.action === "card") {
      const period = body.period === "year" ? "year" : body.period === "month" ? "month" : null;
      if (!period) return NextResponse.json({ error: "Pick monthly or yearly" }, { status: 400 });
      if (!dodoConfigured()) return NextResponse.json({ error: "Card payments aren't set up yet" }, { status: 503 });
      const state = await db<BillingState>("billing_get", { p_user: userId });
      if (state.card?.status === "active") {
        return NextResponse.json({ error: "You already pay by card. Use Manage billing to change or cancel it" }, { status: 409 });
      }
      const productId = productFor(state.offer, period);
      if (!productId) return NextResponse.json({ error: "Card payments for this plan aren't set up yet" }, { status: 503 });
      const origin = `https://${req.headers.get("x-forwarded-host") ?? new URL(req.url).host}`;
      const email = user?.primaryEmailAddress?.emailAddress ?? null;
      const name = [user?.firstName, user?.lastName].filter(Boolean).join(" ") || null;
      // Already paid (crypto or a cancelled card): start charging when that time runs out,
      // so switching to card doesn't pay twice for the same days.
      const left = state.plan !== "free" && state.paid_until ? Date.parse(state.paid_until) - Date.now() : 0;
      const trialDays = left > 0 ? Math.ceil(left / 86_400_000) : 0;
      const s = await createCheckout({
        trialDays,
        productId,
        email,
        name,
        returnUrl: `${origin}/?plan=paid`,
        cancelUrl: `${origin}/?plan=open`,
        metadata: { mako_user: userId, mako_plan: state.offer, mako_period: period },
      });
      return NextResponse.json({ url: s.url }, { headers: noStore });
    }
    if (body.action === "portal") {
      if (!dodoConfigured()) return NextResponse.json({ error: "Card payments aren't set up yet" }, { status: 503 });
      const customer = await db<string | null>("billing_dodo_customer", { p_user: userId });
      if (!customer) return NextResponse.json({ error: "No card subscription on this account" }, { status: 404 });
      const origin = `https://${req.headers.get("x-forwarded-host") ?? new URL(req.url).host}`;
      return NextResponse.json({ url: await portalLink(customer, `${origin}/?plan=open`) }, { headers: noStore });
    }
    if (body.action === "create") {
      const network = body.network === "arb" ? "arb" : body.network === "hl" ? "hl" : body.network === "np" ? "np" : null;
      const period = body.period === "year" ? "year" : body.period === "month" ? "month" : null;
      if (!network || !period) return NextResponse.json({ error: "Pick a payment method and a period" }, { status: 400 });
      if (network === "np") {
        if (!nowpaymentsConfigured()) return NextResponse.json({ error: "Crypto checkout isn't set up yet" }, { status: 503 });
        const state = await db<BillingState>("billing_intent_create", { p_user: userId, p_network: "np", p_payer: null, p_period: period, p_arb_block: null });
        const i = state.intent!;
        // The host the user is on (app.makoapp.xyz in production, the branch URL on previews).
        const host = req.headers.get("x-forwarded-host") ?? new URL(req.url).host;
        const origin = `https://${host}`;
        // Preview links sit behind Vercel's login, which would block NOWPayments' webhook.
        // With "Protection Bypass for Automation" on, Vercel provides this secret; production
        // (custom domain) isn't protected and doesn't need it.
        const bypass = process.env.VERCEL_ENV !== "production" ? process.env.VERCEL_AUTOMATION_BYPASS_SECRET : undefined;
        const ipnUrl = `${origin}/api/billing/nowpayments${bypass ? `?x-vercel-protection-bypass=${encodeURIComponent(bypass)}` : ""}`;
        const inv = await createInvoice({
          orderId: i.id,
          amountUsd: Number(i.amount),
          description: `Mako Pro${i.plan === "founder" ? " (founder)" : ""}, 1 ${i.period}`,
          ipnUrl,
          successUrl: `${origin}/?plan=paid`,
          cancelUrl: `${origin}/?plan=open`,
        });
        return respond(await db<BillingState>("billing_intent_ext", { p_user: userId, p_intent: i.id, p_ext_id: inv.id, p_ext_url: inv.url }), admin);
      }
      const payer = String(body.payer ?? "").trim();
      if (!ADDR_RE.test(payer)) return NextResponse.json({ error: "That isn't a valid 0x address" }, { status: 400 });
      if (payer.toLowerCase() === PAY_ADDRESS) return NextResponse.json({ error: "That's Mako's address. Enter the address you'll pay from" }, { status: 400 });
      const arbBlock = network === "arb" ? await arbStartBlock() : null;
      try {
        return respond(await db<BillingState>("billing_intent_create", { p_user: userId, p_network: network, p_payer: payer, p_period: period, p_arb_block: arbBlock }), admin);
      } catch (e) {
        if (String(e).includes("payer in use")) return NextResponse.json({ error: "Another account is already paying from this address. Use a different address" }, { status: 409 });
        throw e;
      }
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    console.error("billing POST:", String(e).slice(0, 200));
    return NextResponse.json({ error: "Something went wrong, try again" }, { status: 502 });
  }
}
