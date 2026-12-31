// ════════════════════════════════════════════════════════════════
// Sending email through Resend (plain fetch, no SDK). Server-only.
//   RESEND_API_KEY       required; without it sending is off (logged, no error)
//   MAKO_EMAIL_FROM      default "Mako <billing@makoapp.xyz>"
//   MAKO_EMAIL_HELLO     default "Mako <hello@makoapp.xyz>" (the welcome email)
//   MAKO_EMAIL_REPLY_TO  default "support@makoapp.xyz"
// The From domain must be verified in Resend (DNS records at GoDaddy).
// ════════════════════════════════════════════════════════════════

const KEY = process.env.RESEND_API_KEY;
const FROM = process.env.MAKO_EMAIL_FROM || "Mako <billing@makoapp.xyz>";
export const HELLO_FROM = process.env.MAKO_EMAIL_HELLO || "Mako <hello@makoapp.xyz>";
export const REPLY_TO = process.env.MAKO_EMAIL_REPLY_TO || "support@makoapp.xyz";

export function emailConfigured() {
  return !!KEY;
}

export type Mail = { to: string; subject: string; html: string; text: string; from?: string; idempotencyKey?: string };

/** Sends one email. Returns false when sending is off; throws when Resend refuses. */
export async function sendEmail(m: Mail): Promise<boolean> {
  if (!KEY) {
    console.log("email: RESEND_API_KEY not set, skipped", m.subject);
    return false;
  }
  const headers: Record<string, string> = { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };
  // Resend drops a repeat of the same key within 24h, a second guard against doubles.
  if (m.idempotencyKey) headers["Idempotency-Key"] = m.idempotencyKey.slice(0, 256);
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers,
    body: JSON.stringify({ from: m.from ?? FROM, to: [m.to], reply_to: REPLY_TO, subject: m.subject, html: m.html, text: m.text }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return true;
}
