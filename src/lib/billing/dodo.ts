// ════════════════════════════════════════════════════════════════
// Dodo Payments: card checkout as auto-renewing subscriptions.
// Mako opens a hosted checkout session for the product that matches the
// user's offer (founder/pro) and period; the Mako user id rides along in
// metadata. Dodo posts webhooks (Standard Webhooks: HMAC-SHA256 over
// "id.timestamp.body", secret "whsec_<base64>") to /api/billing/dodo,
// which re-reads the subscription from Dodo's API before crediting.
// Env: DODO_API_KEY, DODO_WEBHOOK_SECRET, DODO_LIVE=1 (live mode; default test)
// ════════════════════════════════════════════════════════════════
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Period, Plan } from "./plans";

const LIVE = process.env.DODO_LIVE === "1";
const API = LIVE ? "https://live.dodopayments.com" : "https://test.dodopayments.com";

type Paid = Exclude<Plan, "free">;

// Product ids per mode (not secret). Test ids come from the Dodo dashboard in Test mode.
const PRODUCTS: Record<"test" | "live", Partial<Record<`${Paid}:${Period}`, string>>> = {
  test: {
    "pro:month": "pdt_0NuZZl8fPhycnQtsXEmce",
    "pro:year": "pdt_0NuZlZBygc9dvJQ1l86tW",
    "founder:month": "pdt_0NuZcqfF8hNkcQsjTqRFL",
    "founder:year": "pdt_0NuZlk2uLVdPlZ4bR0xy7",
  },
  live: {},
};
const MODE_PRODUCTS = PRODUCTS[LIVE ? "live" : "test"];

export function dodoConfigured() {
  // Production only ever runs in live mode: a test key there must not open card checkout.
  if (process.env.VERCEL_ENV === "production" && !LIVE) return false;
  return !!process.env.DODO_API_KEY && !!process.env.DODO_WEBHOOK_SECRET;
}

export function productFor(plan: Paid, period: Period): string | null {
  return MODE_PRODUCTS[`${plan}:${period}`] ?? null;
}

/** Which plan/period a product id sells (null = not one of Mako's products in this mode). */
export function planForProduct(productId: string): { plan: Paid; period: Period } | null {
  for (const [k, v] of Object.entries(MODE_PRODUCTS)) {
    if (v === productId) {
      const [plan, period] = k.split(":") as [Paid, Period];
      return { plan, period };
    }
  }
  return null;
}

async function api<T>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${process.env.DODO_API_KEY ?? ""}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const text = await res.text();
  let j: unknown = null;
  try { j = text ? JSON.parse(text) : null; } catch { /* non-JSON error page */ }
  if (!res.ok) throw new Error(`dodo ${method} ${path.split("?")[0]} ${res.status}: ${(j as { message?: string } | null)?.message ?? text.slice(0, 160)}`);
  return j as T;
}

export async function createCheckout(p: {
  productId: string;
  email: string | null;
  name: string | null;
  returnUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
  /** Days before the first charge (Pro already paid until then). 0 = charge now. */
  trialDays?: number;
}): Promise<{ sessionId: string; url: string }> {
  const r = await api<{ session_id: string; checkout_url: string | null }>("POST", "/checkouts", {
    product_cart: [{ product_id: p.productId, quantity: 1 }],
    ...(p.email ? { customer: { email: p.email, ...(p.name ? { name: p.name } : {}) } } : {}),
    return_url: p.returnUrl,
    cancel_url: p.cancelUrl,
    metadata: p.metadata,
    ...(p.trialDays ? { subscription_data: { trial_period_days: Math.min(p.trialDays, 10_000) } } : {}),
  });
  if (!r.checkout_url) throw new Error("dodo checkout: no url");
  return { sessionId: r.session_id, url: r.checkout_url };
}

export type DodoSubscription = {
  subscription_id: string;
  status: "pending" | "active" | "on_hold" | "paused" | "cancelled" | "failed" | "expired" | "past_due";
  product_id: string;
  next_billing_date: string;
  previous_billing_date?: string;
  cancel_at_next_billing_date: boolean;
  metadata: Record<string, unknown> | null;
  customer: { customer_id: string; email?: string; name?: string };
  recurring_pre_tax_amount?: number;
  currency?: string;
};

export function getSubscription(id: string) {
  return api<DodoSubscription>("GET", `/subscriptions/${encodeURIComponent(id)}`);
}

export async function portalLink(customerId: string, returnUrl: string): Promise<string> {
  const r = await api<{ link: string }>("POST", `/customers/${encodeURIComponent(customerId)}/customer-portal/session?return_url=${encodeURIComponent(returnUrl)}`);
  return r.link;
}

/** Standard Webhooks check. Rejects messages older/newer than 5 minutes (replays). */
export function verifyWebhook(rawBody: string, h: { id: string | null; ts: string | null; sig: string | null }): boolean {
  const secret = process.env.DODO_WEBHOOK_SECRET?.trim();
  if (!secret || !h.id || !h.ts || !h.sig) return false;
  const ts = Number(h.ts);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) return false;
  const key = Buffer.from(secret.startsWith("whsec_") ? secret.slice(6) : secret, "base64");
  const want = createHmac("sha256", key).update(`${h.id}.${h.ts}.${rawBody}`).digest();
  for (const part of h.sig.split(" ")) {
    const [ver, b64] = part.split(",");
    if (ver !== "v1" || !b64) continue;
    const got = Buffer.from(b64, "base64");
    if (got.length === want.length && timingSafeEqual(got, want)) return true;
  }
  return false;
}
