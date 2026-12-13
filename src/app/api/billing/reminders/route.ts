// ═══════════════════════════════════════════════════════════════
// /api/billing/reminders — daily Pro expiry reminders (lib/billing/emails.ts).
// Called by Vercel Cron (vercel.json), which sends
// "Authorization: Bearer $CRON_SECRET". Admins can also open it while signed
// in: ?dry=1 lists who is due without sending anything.
// Open in proxy.ts like the other cron routes; this file checks access itself.
// ═══════════════════════════════════════════════════════════════
import { NextResponse } from "next/server";
import { currentUser } from "@clerk/nextjs/server";
import { isAdmin, billingConfigured } from "@/lib/billing/server";
import { runReminders } from "@/lib/billing/emails";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const fromCron = !!secret && req.headers.get("authorization") === `Bearer ${secret}`;
  if (!fromCron) {
    const user = await currentUser().catch(() => null);
    if (!user || !isAdmin(user)) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  }
  if (!billingConfigured()) return NextResponse.json({ error: "Billing not configured" }, { status: 503 });
  const dryRun = new URL(req.url).searchParams.get("dry") === "1";
  try {
    const r = await runReminders({ dryRun });
    console.log("billing reminders", { checked: r.checked, sent: r.results.filter((x) => x.result === "sent").length, dryRun });
    return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("billing reminders failed:", String(e).slice(0, 200));
    return NextResponse.json({ error: "Reminder run failed" }, { status: 500 });
  }
}
