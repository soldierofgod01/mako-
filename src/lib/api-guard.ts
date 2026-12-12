// Second lock for data routes. The proxy (src/proxy.ts) already blocks
// signed-out and unapproved users, but if a framework bug ever lets a request
// skip the proxy, each route still checks for itself. Fails closed: if Clerk's
// auth context is missing, auth() throws and the route errors instead of
// serving data.
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { isApproved } from "@/lib/approval";

/** Returns a 401/403 response to send back, or null when the caller may proceed. */
export async function requireApproved(): Promise<NextResponse | null> {
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!(await isApproved(userId))) return NextResponse.json({ error: "Beta access required" }, { status: 403 });
  return null;
}
