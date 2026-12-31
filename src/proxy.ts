// ════════════════════════════════════════════════════════════════
// Auth gate (Clerk). Next 16 calls this file "proxy" (was "middleware").
// • Pages need a signed-in user; whether that user is *approved* for the
//   beta is checked in app/page.tsx (it shows the invite-only screen).
// • /api data routes need a signed-in AND approved user. Sign-up is open
//   (email code), so "signed in" alone would let anyone pull the data.
// • /api/track/market, /api/track/tick and /api/track/options stay open: Supabase pg_cron calls
//   them with x-track-token, which Postgres itself verifies before writing.
// • /api/billing/nowpayments stays open: NOWPayments posts payment updates
//   there, verified by its HMAC signature (lib/billing/nowpayments.ts).
//   /api/billing/dodo likewise for Dodo card subscriptions (lib/billing/dodo.ts).
// • /api/billing/reminders stays open: Vercel Cron calls it with
//   CRON_SECRET; the route itself also lets signed-in admins in.
// • The order-flow recorder (GitHub Actions) no longer calls Mako's API;
//   it builds the wallet cohorts itself (recorder/record.ts).
// • Signed-in API calls are rate limited per user (lib/rate-limit.ts).
// • Every data route also checks for itself (lib/api-guard.ts), so a
//   proxy bypass alone doesn't expose data.
// ════════════════════════════════════════════════════════════════
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { isApproved } from "@/lib/approval";
import { limitFor, overLimit } from "@/lib/rate-limit";

const isAuthPage = createRouteMatcher(["/sign-in(.*)", "/sign-up(.*)", "/sso-callback(.*)"]);
const isPublicFile = createRouteMatcher(["/.well-known/security.txt"]);
const isCronApi = createRouteMatcher(["/api/track/market", "/api/track/tick", "/api/track/options", "/api/billing/nowpayments", "/api/billing/dodo", "/api/billing/reminders"]);
const isApi = createRouteMatcher(["/api(.*)", "/trpc(.*)"]);

export default clerkMiddleware(
  async (auth, req) => {
    if (isAuthPage(req) || isCronApi(req) || isPublicFile(req)) return;
    if (isApi(req)) {
      const { userId } = await auth();
      if (!userId) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
      const limited = await overLimit(limitFor(req.nextUrl.pathname), userId, req.headers);
      if (limited) return limited;
      if (!(await isApproved(userId))) return NextResponse.json({ error: "Beta access required" }, { status: 403 });
      return;
    }
    await auth.protect();
  },
  // Send signed-out users to Mako's own sign-in page, not Clerk's hosted one.
  { signInUrl: "/sign-in", signUpUrl: "/sign-in" }
);

export const config = {
  matcher: [
    // Skip Next internals and static files
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
