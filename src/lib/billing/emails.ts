// ════════════════════════════════════════════════════════════════
// Billing emails (server-only).
//   sendPaymentEmail(tx)   after a payment is credited: "Welcome to Pro" on
//                          the user's first paid payment, a receipt after that
//   runReminders()         daily job: 5 days / 1 day before Pro ends, and once
//                          when it has ended
// Each email is claimed in billing_emails before sending, so retries and
// repeat runs never send it twice; a failed send releases the claim.
// Email failures are logged and never block crediting a payment.
// ════════════════════════════════════════════════════════════════
import { clerkClient } from "@clerk/nextjs/server";
import { db } from "./server";
import { sendEmail, emailConfigured } from "@/lib/email/send";
import { welcomeEmail, receiptEmail, reminderEmail, expiredEmail, type PaymentInfo } from "@/lib/email/templates";

type Kind = "welcome" | "receipt" | "remind5" | "remind1" | "expired";

async function emailOf(userId: string): Promise<string | null> {
  const u = await (await clerkClient()).users.getUser(userId);
  const primary = u.emailAddresses.find((e) => e.id === u.primaryEmailAddressId) ?? u.emailAddresses[0];
  return primary?.emailAddress ?? null;
}

async function sendOnce(userId: string, kind: Kind, ref: string, mail: { subject: string; html: string; text: string }) {
  const claimed = await db<boolean>("billing_email_claim", { p_user: userId, p_kind: kind, p_ref: ref });
  if (!claimed) return "already sent";
  try {
    const to = await emailOf(userId);
    if (!to) throw new Error("no email address");
    const sent = await sendEmail({ to, ...mail, idempotencyKey: `${kind}:${ref}` });
    if (!sent) {
      await db("billing_email_release", { p_kind: kind, p_ref: ref }).catch(() => {});
      return "sending off";
    }
    console.log("billing email sent", { kind, user: userId });
    return "sent";
  } catch (e) {
    await db("billing_email_release", { p_kind: kind, p_ref: ref }).catch(() => {});
    throw e;
  }
}

type PaymentRow = PaymentInfo & { user_id: string; nth_paid: number };

/** Call after billing_pay credited a payment. Never throws. */
export async function sendPaymentEmail(tx: string) {
  if (!emailConfigured()) return;
  try {
    const p = await db<PaymentRow | null>("billing_payment_info", { p_tx: tx });
    if (!p) return;
    const first = p.nth_paid <= 1;
    await sendOnce(p.user_id, first ? "welcome" : "receipt", tx, first ? welcomeEmail(p) : receiptEmail(p));
  } catch (e) {
    console.error("billing email (payment) failed:", String(e).slice(0, 200));
  }
}

type Candidate = { user_id: string; plan: string; paid_until: string; founder: boolean };

const DAY = 86_400_000;

/** Which reminder (if any) is due for an account right now. */
export function dueReminder(paidUntil: string, now = Date.now()): "remind5" | "remind1" | "expired" | null {
  const left = Date.parse(paidUntil) - now;
  if (!Number.isFinite(left)) return null;
  if (left <= 0) return left > -3 * DAY ? "expired" : null;
  // The job runs once a day, so the windows are a day and a half wide to
  // survive a late or skipped run without sending both reminders the same day.
  if (left <= 1.5 * DAY) return "remind1";
  if (left <= 5.5 * DAY && left > 3 * DAY) return "remind5";
  return null;
}

export async function runReminders(opts: { dryRun?: boolean } = {}) {
  const list = await db<Candidate[]>("billing_reminder_candidates", {});
  const out: { user: string; kind: string; result: string }[] = [];
  for (const c of list) {
    const kind = dueReminder(c.paid_until);
    if (!kind) continue;
    // Keyed on paid_until, so a renewal (new paid_until) gets fresh reminders.
    const ref = `${c.user_id}:${c.paid_until}`;
    if (opts.dryRun) {
      out.push({ user: c.user_id, kind, result: "dry run" });
      continue;
    }
    const mail = kind === "expired" ? expiredEmail(c.paid_until, c.founder) : reminderEmail(kind, c.paid_until, c.founder);
    try {
      out.push({ user: c.user_id, kind, result: await sendOnce(c.user_id, kind, ref, mail) });
    } catch (e) {
      out.push({ user: c.user_id, kind, result: `failed: ${String(e).slice(0, 120)}` });
    }
  }
  return { checked: list.length, results: out };
}
