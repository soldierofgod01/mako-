// Beta approval lookup shared by the proxy (middleware) and the per-route
// guard. Approval lookups hit Clerk's API, and every open tab polls several
// routes, so the answer is cached per user on this instance. Approving or
// revoking a tester takes effect within these windows.
import { clerkClient } from "@clerk/nextjs/server";
import { hasAccess } from "@/lib/access";

const APPROVED_TTL = 5 * 60_000;
const DENIED_TTL = 60_000;
const g = globalThis as unknown as { __makoApproved?: Map<string, { ok: boolean; at: number }> };
const approved = (g.__makoApproved ??= new Map());

export async function isApproved(userId: string): Promise<boolean> {
  const hit = approved.get(userId);
  if (hit && Date.now() - hit.at < (hit.ok ? APPROVED_TTL : DENIED_TTL)) return hit.ok;
  try {
    const user = await (await clerkClient()).users.getUser(userId);
    const ok = hasAccess(user);
    approved.set(userId, { ok, at: Date.now() });
    if (approved.size > 5000) approved.clear();
    return ok;
  } catch (e) {
    // Clerk unreachable: keep a recent yes rather than locking testers out.
    console.error("approval lookup failed", String(e).slice(0, 160));
    return hit?.ok ?? false;
  }
}
