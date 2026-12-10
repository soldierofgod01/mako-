// Second layer behind src/proxy.ts. The proxy is the first gate for /api, but
// it's one framework advisory away from being bypassed, so every data route also
// checks for itself: signed in AND approved for the beta.
import { auth, clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { hasAccess } from "@/lib/access";

const TTL_OK = 5 * 60_000;
const TTL_NO = 60_000;
const g = globalThis as unknown as { __makoGuard?: Map<string, { ok: boolean; at: number }> };
const cache = (g.__makoGuard ??= new Map());

/** Returns a 401/403 response to send back, or null when the caller may proceed. */
export async function requireApproved(): Promise<NextResponse | null> {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < (hit.ok ? TTL_OK : TTL_NO)) {
    return hit.ok ? null : NextResponse.json({ error: "Beta access required" }, { status: 403 });
  }
  try {
    const ok = hasAccess(await (await clerkClient()).users.getUser(userId));
    cache.set(userId, { ok, at: Date.now() });
    if (cache.size > 5000) cache.clear();
    return ok ? null : NextResponse.json({ error: "Beta access required" }, { status: 403 });
  } catch (e) {
    console.error("guard: approval lookup failed", String(e).slice(0, 160));
    return hit?.ok ? null : NextResponse.json({ error: "Beta access required" }, { status: 403 });
  }
}
