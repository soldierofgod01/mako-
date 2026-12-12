// ════════════════════════════════════════════════════════════════
// NOWPayments: hosted crypto checkout. Mako creates an invoice for the
// intent (order_id = intent id); the buyer pays on NOWPayments' page in the
// coin/network they like (from any wallet or exchange); NOWPayments posts an
// IPN to /api/billing/nowpayments, signed with HMAC-SHA512 of the body with
// its keys sorted, using the IPN secret from the NOWPayments dashboard.
// Env: NOWPAYMENTS_API_KEY, NOWPAYMENTS_IPN_SECRET, NOWPAYMENTS_SANDBOX=1 (optional)
// ════════════════════════════════════════════════════════════════
import { createHmac, timingSafeEqual } from "node:crypto";

const API = process.env.NOWPAYMENTS_SANDBOX === "1" ? "https://api-sandbox.nowpayments.io/v1" : "https://api.nowpayments.io/v1";

export function nowpaymentsConfigured() {
  return !!process.env.NOWPAYMENTS_API_KEY && !!process.env.NOWPAYMENTS_IPN_SECRET;
}

export async function createInvoice(p: {
  orderId: string;
  amountUsd: number;
  description: string;
  ipnUrl: string;
  successUrl: string;
  cancelUrl: string;
}): Promise<{ id: string; url: string }> {
  const res = await fetch(`${API}/invoice`, {
    method: "POST",
    headers: { "x-api-key": process.env.NOWPAYMENTS_API_KEY ?? "", "Content-Type": "application/json" },
    body: JSON.stringify({
      price_amount: p.amountUsd,
      price_currency: "usd",
      order_id: p.orderId,
      order_description: p.description,
      ipn_callback_url: p.ipnUrl,
      success_url: p.successUrl,
      cancel_url: p.cancelUrl,
    }),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as { id?: string | number; invoice_url?: string; message?: string };
  if (!res.ok || !j.id || !j.invoice_url) throw new Error(`nowpayments invoice ${res.status}: ${j.message ?? ""}`.slice(0, 200));
  return { id: String(j.id), url: j.invoice_url };
}

// Keys sorted at every level, as NOWPayments signs them.
function sortDeep(v: unknown): unknown {
  // Leave number literals kept by parseKeepNumbers (JSON.rawJSON) as they are.
  const isRaw = (JSON as unknown as { isRawJSON?: (x: unknown) => boolean }).isRawJSON;
  if (isRaw?.(v)) return v;
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortDeep((v as Record<string, unknown>)[k])]));
  }
  return v;
}

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// Parse keeping each number exactly as NOWPayments wrote it (e.g. "0.99906500"),
// so re-serialising for the signature doesn't change the digits.
type RawJSONFn = (s: string) => unknown;
function parseKeepNumbers(text: string): unknown {
  const raw = (JSON as unknown as { rawJSON?: RawJSONFn }).rawJSON;
  if (!raw) return JSON.parse(text);
  return JSON.parse(text, function (this: unknown, _k: string, v: unknown, ctx?: { source?: string }) {
    return typeof v === "number" && ctx?.source ? raw(ctx.source) : v;
  } as (this: unknown, k: string, v: unknown) => unknown);
}

/** True if the IPN body was signed with our IPN secret. Tries the ways NOWPayments has been documented to sign. */
export function verifyIpn(rawBody: string, body: Record<string, unknown>, sig: string | null): boolean {
  const secret = process.env.NOWPAYMENTS_IPN_SECRET?.trim();
  if (!secret || !sig) return false;
  const want = sig.trim().toLowerCase();
  const hmac = (s: string) => createHmac("sha512", secret).update(s).digest("hex");
  const candidates: Record<string, string> = {};
  candidates.deep = hmac(JSON.stringify(sortDeep(body)));
  candidates.flat = hmac(JSON.stringify(body, Object.keys(body).sort()));
  try { candidates.deepRaw = hmac(JSON.stringify(sortDeep(parseKeepNumbers(rawBody)))); } catch { /* older runtime */ }
  candidates.rawText = hmac(rawBody);
  for (const v of Object.values(candidates)) if (same(v, want)) return true;
  // Diagnostics only (prefixes, never the secret): shows whether it's a secret mismatch or a format difference.
  console.error("nowpayments ipn: signature mismatch", {
    got: want.slice(0, 12),
    tried: Object.fromEntries(Object.entries(candidates).map(([k, v]) => [k, v.slice(0, 12)])),
    secretLen: secret.length,
    body: rawBody.slice(0, 600),
  });
  return false;
}

export type Ipn = {
  payment_id?: number | string;
  invoice_id?: number | string;
  order_id?: string;
  payment_status?: string;
  price_amount?: number | string;
  price_currency?: string;
  actually_paid?: number | string;
  pay_currency?: string;
  payin_hash?: string;
};
