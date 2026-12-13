// Server-only billing helpers: database calls (token-checked functions in
// supabase/migrations/20261210_billing.sql), payment checks and the Clerk
// mirror. Never import this from a client component.
import { clerkClient, type User } from "@clerk/nextjs/server";
import { after } from "next/server";
import { supabaseRpc } from "@/lib/track/supabase";
import { findArbPayments, findHlPayments } from "./detect";
import { effectivePlan, isProPlan, type BillingState, type Plan } from "./plans";

const TOKEN = process.env.MAKO_PREFS_TOKEN;

export function billingConfigured() {
  return !!TOKEN;
}

export function db<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!TOKEN) throw new Error("billing not configured");
  return supabaseRpc<T>(fn, { p_token: TOKEN, ...args });
}

export function isAdmin(user: User): boolean {
  const admins = (process.env.MAKO_ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return user.emailAddresses.some((e) => e.verification?.status === "verified" && admins.includes(e.emailAddress.toLowerCase()));
}

/** Copy the plan onto Clerk so the app can read it without a DB call. Paying also approves beta access. */
export async function mirrorToClerk(userId: string, s: Pick<BillingState, "plan" | "paid_until">) {
  const paid = s.plan !== "free" && !!s.paid_until;
  await (await clerkClient()).users.updateUserMetadata(userId, {
    publicMetadata: { plan: paid ? s.plan : null, plan_until: paid ? s.paid_until : null, ...(paid ? { approved: true } : {}) },
  });
}

/** Look for the payment behind the user's open intent and credit it. */
export async function checkPayment(userId: string, state: BillingState): Promise<BillingState> {
  const intent = state.intent;
  // NOWPayments checkouts are credited by its webhook, not by polling.
  if (!intent || intent.network === "np" || !intent.payer) return state;
  let candidates;
  if (intent.network === "hl") {
    candidates = await findHlPayments(intent);
  } else {
    const r = await findArbPayments(intent);
    candidates = r.found;
    if (r.scanned > (intent.arb_scanned_block ?? 0)) {
      await db("billing_intent_scanned", { p_intent: intent.id, p_block: r.scanned }).catch(() => {});
    }
  }
  for (const c of candidates) {
    try {
      const next = await db<BillingState>("billing_pay", { p_intent: intent.id, p_tx: c.tx, p_payer: c.payer, p_amount: c.amount });
      if (next.credited) {
        await mirrorToClerk(userId, next).catch((e) => console.error("billing: clerk mirror failed", String(e).slice(0, 160)));
        queuePaymentEmail(c.tx);
        return next;
      }
    } catch (e) {
      console.error("billing_pay:", String(e).slice(0, 200));
    }
  }
  return state;
}

/** For gating Pro routes later: the user's plan right now (from Clerk metadata). */
export async function planOf(userId: string): Promise<Plan> {
  const user = await (await clerkClient()).users.getUser(userId);
  return effectivePlan(user.publicMetadata as { plan?: unknown; plan_until?: unknown });
}

export async function userIsPro(userId: string): Promise<boolean> {
  return isProPlan(await planOf(userId));
}

// ─── Pro access checks for data routes ───────────────────────────
// Cached per warm instance for 60s so polled routes don't hit Clerk every time.
const accessCache = new Map<string, { pro: boolean; at: number }>();

/** True if the user can see Pro data: an active founder/pro plan, or an admin. */
export async function hasProAccess(userId: string): Promise<boolean> {
  const hit = accessCache.get(userId);
  if (hit && Date.now() - hit.at < 60_000) return hit.pro;
  let pro = false;
  try {
    const user = await (await clerkClient()).users.getUser(userId);
    pro = isProPlan(effectivePlan(user.publicMetadata as { plan?: unknown; plan_until?: unknown })) || isAdmin(user);
  } catch {
    pro = false;
  }
  accessCache.set(userId, { pro, at: Date.now() });
  if (accessCache.size > 5_000) accessCache.clear();
  return pro;
}

/** Send the welcome/receipt email after the response goes out (never blocks or fails a credit). */
export function queuePaymentEmail(tx: string) {
  after(async () => {
    const { sendPaymentEmail } = await import("./emails");
    await sendPaymentEmail(tx);
  });
}
