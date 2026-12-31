// Per-user rate limits, counted by the Vercel Firewall. The numbers live in the Vercel
// dashboard (mako project → Firewall → rules with these rate limit IDs):
//   mako-api       300 requests / 60s    every signed-in /api call (proxy.ts)
//   mako-settings   60 requests / 60s    /api/prefs and /api/handle (proxy.ts)
//   mako-checkout   10 requests / 600s   starting a payment (api/billing)
// A missing rule means no limit. Never blocks anyone because the check itself failed,
// was slow, or was refused: a limiter outage must not take the app down.
import { checkRateLimit } from "@vercel/firewall";
import { NextResponse } from "next/server";

export type LimitId = "mako-api" | "mako-settings" | "mako-checkout";
const RETRY_S: Record<LimitId, number> = { "mako-api": 60, "mako-settings": 60, "mako-checkout": 600 };
const TIMEOUT_MS = 800;

/** Which limit an /api path counts towards. */
export function limitFor(path: string): LimitId {
  return /^\/api\/(prefs|handle)(\/|$)/i.test(path) ? "mako-settings" : "mako-api";
}

/** A 429 response when this user is over the limit, otherwise null. */
export async function overLimit(id: LimitId, userId: string, reqHeaders: Headers, message = "Too many requests. Wait a minute and try again"): Promise<NextResponse | null> {
  try {
    // Only what the check needs. Passing the request would forward every header, login cookies included.
    const headers = new Headers();
    for (const k of ["host", "x-forwarded-for", "x-real-ip"]) {
      const v = reqHeaders.get(k);
      if (v) headers.set(k, v);
    }
    const r = await checkRateLimit(id, { headers, rateLimitKey: userId, timeout: TIMEOUT_MS });
    // "blocked" = the firewall refused the check itself, not this user being over the limit.
    if (!r.rateLimited || r.error) return null;
    return NextResponse.json({ error: message }, { status: 429, headers: { "Retry-After": String(RETRY_S[id]), "Cache-Control": "no-store" } });
  } catch (e) {
    console.warn("rate limit check skipped:", id, String(e).slice(0, 160));
    return null;
  }
}
