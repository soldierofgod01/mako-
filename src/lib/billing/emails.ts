// ════════════════════════════════════════════════════════════════
// Mako's emails (server-only).
//   queueHelloEmail(user)  "Welcome to Mako", the first time someone gets in
//   sendPaymentEmail(tx)   after a payment is credited: "Welcome to Pro" on
//                          the user's first paid payment, a receipt after that.
//                          Card payments: welcome only, Dodo emails the receipts
//   runReminders()         daily job: 5 days / 1 day before Pro ends, and once
//                          when it has ended (not for card plans that renew)
//   sendSamples(to)        one of each to an admin, to check sending works
// Each email is claimed in billing_emails before sending, so retries and
// repeat runs never send it twice; a failed send releases the claim.
// Email failures are logged and never block crediting a payment.
// ════════════════════════════════════════════════════════════════
import { clerkClient } from "@clerk/nextjs/server";
import { billingConfigured, db } from "./server";
import { after } from "next/server";
import { sendEmail, emailConfigured, HELLO_FROM } from "@/lib/email/send";
import { helloEmail, welcomeEmail, receiptEmail, reminderEmail, expiredEmail, type PaymentInfo, type Who } from "@/lib/email/templates";

type Kind = "hello" | "welcome" | "receipt" | "remind5" | "remind1" | "expired";

async function emailOf(userId: string): Promise<string | null> {
  const u = await (await clerkClient()).users.getUser(userId);
  const primary = u.emailAddresses.find((e) => e.id === u.primaryEmailAddressId) ?? u.emailAddresses[0];
  return primary?.emailAddress ?? null;
}

async function sendOnce(userId: string, kind: Kind, ref: string, mail: { subject: string; html: string; text: string; from?: string }) {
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
    console.log("email sent", { kind, user: userId });
    return "sent";
  } catch (e) {
    await db("billing_email_release", { p_kind: kind, p_ref: ref }).catch(() => {});
    throw e;
  }
}

const greeted = new Set<string>();

/**
 * Call when an approved user opens the app. Sends "Welcome to Mako" once per
 * account, after the page has gone out. People who were in before this existed
 * are already marked as greeted by the migration.
 */
export function queueHelloEmail(userId: string) {
  if (!emailConfigured() || !billingConfigured() || greeted.has(userId)) return;
  after(async () => {
    try {
      await sendOnce(userId, "hello", userId, { ...helloEmail(), from: HELLO_FROM });
      greeted.add(userId); // sent now or earlier: skip the database check on this instance
      if (greeted.size > 5000) greeted.clear();
    } catch (e) {
      console.error("welcome email failed:", String(e).slice(0, 200));
    }
  });
}

type PaymentRow = PaymentInfo & { user_id: string; nth_paid: number };

/** Call after billing_pay credited a payment. Never throws. */
export async function sendPaymentEmail(tx: string) {
  if (!emailConfigured()) return;
  try {
    const p = await db<PaymentRow | null>("billing_payment_info", { p_tx: tx });
    if (!p) return;
    const first = p.nth_paid <= 1;
    // Dodo is the seller for card payments and emails its own receipt each time.
    if (!first && p.source === "dodo") return;
    await sendOnce(p.user_id, first ? "welcome" : "receipt", tx, first ? welcomeEmail(p) : receiptEmail(p));
  } catch (e) {
    console.error("billing email (payment) failed:", String(e).slice(0, 200));
  }
}

type Candidate = { user_id: string; plan: string; paid_until: string; founder: boolean; last_source: string | null; card_status: string | null };

/** How the account got Pro, which decides what the reminder should say. */
export function whoIs(c: Pick<Candidate, "last_source" | "card_status">): Who {
  if (!c.last_source) return "given"; // added by hand in Admin, never paid
  if (c.last_source !== "dodo") return "prepaid";
  return c.card_status === "on_hold" || c.card_status === "past_due" || c.card_status === "failed" ? "card_failed" : "card_ended";
}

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
    const who = whoIs(c);
    const mail = kind === "expired" ? expiredEmail(c.paid_until, c.founder, who) : reminderEmail(kind, c.paid_until, c.founder, who);
    try {
      out.push({ user: c.user_id, kind, result: await sendOnce(c.user_id, kind, ref, mail) });
    } catch (e) {
      out.push({ user: c.user_id, kind, result: `failed: ${String(e).slice(0, 120)}` });
    }
  }
  return { checked: list.length, results: out };
}

/** Sends one of each email, with made-up details, to the given address. */
export async function sendSamples(to: string) {
  const now = Date.now();
  const iso = (days: number) => new Date(now + days * DAY).toISOString();
  const pay: PaymentInfo = { plan: "founder", period: "month", amount: 19, source: "np", tx: "np:sample", starts: iso(0), ends: iso(30), created_at: iso(0) };
  const mails: ({ subject: string; html: string; text: string; from?: string })[] = [
    { ...helloEmail(), from: HELLO_FROM },
    welcomeEmail(pay),
    welcomeEmail({ ...pay, source: "dodo", tx: "dodo:sample" }),
    receiptEmail(pay),
    reminderEmail("remind5", iso(5), true, "prepaid"),
    reminderEmail("remind1", iso(1), true, "given"),
    expiredEmail(iso(-1), true, "prepaid"),
  ];
  const out: { subject: string; result: string }[] = [];
  for (const m of mails) {
    try {
      out.push({ subject: m.subject, result: (await sendEmail({ to, ...m, subject: `[Test] ${m.subject}` })) ? "sent" : "sending off" });
    } catch (e) {
      out.push({ subject: m.subject, result: `failed: ${String(e).slice(0, 160)}` });
    }
  }
  return out;
}
