// ════════════════════════════════════════════════════════════════
// Email templates. Plain and light: dark text on white, the star,
// one button at most. Table layout + inline styles because email clients
// ignore most CSS. Every email has a plain-text version too.
// ════════════════════════════════════════════════════════════════
import { REPLY_TO } from "./send";

const APP = (process.env.MAKO_APP_URL || "https://app.makoapp.xyz").replace(/\/$/, "");

const PLAN = `${APP}/?plan=open`; // opens Settings → Plan

const PRO_FEATURES = [
  "Bias read on every coin",
  "Positioning map in the Screener",
  "Analytics: Key levels, Market pulse, Volatility, Options and Cost basis",
];

export function fmtDate(iso: string | null | undefined) {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type Row = [string, string];

function layout(opts: { title: string; paras: string[]; rows?: Row[]; list?: string[]; button?: { label: string; href: string }; footer?: string }) {
  const p = (t: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#3a3a40">${t}</p>`;
  const rows = opts.rows?.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 20px;border-top:1px solid #ececef">${opts.rows
        .map(([k, v]) => `<tr><td style="padding:10px 0;border-bottom:1px solid #ececef;font-size:14px;color:#77777f">${esc(k)}</td><td align="right" style="padding:10px 0;border-bottom:1px solid #ececef;font-size:14px;color:#111114;${/^[\d$]/.test(v) ? "font-family:'JetBrains Mono',Menlo,Consolas,monospace" : ""}">${esc(v)}</td></tr>`)
        .join("")}</table>`
    : "";
  const list = opts.list?.length
    ? `<ul style="margin:0 0 18px;padding-left:18px">${opts.list.map((l) => `<li style="margin:0 0 6px;font-size:15px;line-height:1.5;color:#3a3a40">${esc(l)}</li>`).join("")}</ul>`
    : "";
  const button = opts.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 22px"><tr><td style="border-radius:999px;background:#111114"><a href="${opts.button.href}" style="display:inline-block;padding:11px 22px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:999px">${esc(opts.button.label)}</a></td></tr></table>`
    : "";
  return `<!doctype html><html><body style="margin:0;padding:0;background:#f5f5f7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f7"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;border:1px solid #ececef">
<tr><td style="padding:32px 32px 8px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px"><tr>
<td style="background:#0b0b0d;border-radius:10px;padding:7px"><img src="${APP}/mako-star.png" width="22" height="22" alt="" style="display:block"></td>
<td style="padding-left:10px;font-size:16px;font-weight:600;color:#111114">Mako</td></tr></table>
<h1 style="margin:0 0 16px;font-size:21px;line-height:1.3;font-weight:600;color:#111114">${esc(opts.title)}</h1>
${opts.paras.map(p).join("")}${list}${rows}${button}
</td></tr>
<tr><td style="padding:0 32px 28px;font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:1.5;color:#9a9aa2">${opts.footer ? esc(opts.footer) : `Questions about your plan or a payment? Reply to this email or write to <a href="mailto:${REPLY_TO}" style="color:#77777f">${REPLY_TO}</a>.`}</td></tr>
</table></td></tr></table></body></html>`;
}

function text(opts: { title: string; paras: string[]; rows?: Row[]; list?: string[]; button?: { label: string; href: string }; footer?: string }) {
  const strip = (s: string) => s.replace(/<[^>]+>/g, "");
  return [
    opts.title,
    "",
    ...opts.paras.map(strip).flatMap((x) => [x, ""]),
    ...(opts.list?.length ? [...opts.list.map((l) => `- ${l}`), ""] : []),
    ...(opts.rows?.length ? [...opts.rows.map(([k, v]) => `${k}: ${v}`), ""] : []),
    ...(opts.button ? [`${opts.button.label}: ${opts.button.href}`, ""] : []),
    opts.footer ?? `Questions? Reply to this email or write to ${REPLY_TO}.`,
  ].join("\n");
}

function build(subject: string, opts: Parameters<typeof layout>[0]) {
  return { subject, html: layout(opts), text: text(opts) };
}

const SOURCE: Record<string, string> = {
  hl: "USDC on Hyperliquid",
  arb: "USDC on Arbitrum",
  np: "Crypto via NOWPayments",
  dodo: "Card",
};

export type PaymentInfo = {
  plan: string;
  period: string | null;
  amount: number | string | null;
  source: string;
  tx: string | null;
  starts: string | null;
  ends: string | null;
  created_at: string;
};

function receiptRows(p: PaymentInfo): Row[] {
  const amount = Number(p.amount);
  const planName = p.plan === "founder" ? "Pro (founder price)" : "Pro";
  const period = p.period === "year" ? "Yearly" : "Monthly";
  const ref = String(p.tx ?? "").replace(/^(np|hl|arb):/, "");
  return [
    ["Plan", `${planName} · ${period}`],
    ["Amount", Number.isFinite(amount) ? `$${amount.toFixed(2)}` : "—"],
    ["Paid with", SOURCE[p.source] ?? p.source],
    ["Date", fmtDate(p.created_at)],
    ["Pro until", fmtDate(p.ends)],
    ...(ref ? ([["Reference", ref.length > 22 ? `${ref.slice(0, 10)}…${ref.slice(-8)}` : ref]] as Row[]) : []),
  ];
}

/** First time someone gets into the app. Drop "one of the first people in" when sign-ups open. */
export function helloEmail() {
  return build("You're in. Welcome to Mako", {
    title: "Welcome to Mako",
    paras: [
      "Glad you're here. You're one of the first people in.",
      "You can get delta, open interest and funding anywhere. Knowing what they mean for the coin in front of you is the hard part. That's why we built Mako.",
      "Start with BTC in the Terminal. You'll see how far price could move in the next 4 hours, and whether buyers or sellers are in control right now.",
      "Something confusing or missing? Reply and tell us. We read every one, and it shapes what we build next.",
    ],
    button: { label: "Open BTC in the Terminal", href: `${APP}/?chart=BTC` },
    footer: "Mako works best on a laptop.",
  });
}

export function welcomeEmail(p: PaymentInfo) {
  const founder = p.plan === "founder";
  const card = p.source === "dodo";
  return build("Welcome to Mako Pro", {
    title: "Welcome to Mako Pro",
    paras: [
      card
        ? "Your payment went through and Pro is on. Your card renews it automatically. You can cancel any time in Mako under Settings → Plan."
        : `Your payment went through and Pro is on until <b>${fmtDate(p.ends)}</b>.`,
      ...(founder
        ? [`You're on the founder price. It stays yours for as long as you ${card ? "stay subscribed" : "keep renewing"}, with a 7-day grace period if Pro runs out.`]
        : []),
      ...(card ? ["Dodo Payments handles card billing for Mako, so your receipt comes from them in a separate email."] : []),
      "Now unlocked (refresh Mako if you had it open):",
    ],
    list: PRO_FEATURES,
    rows: card ? undefined : receiptRows(p),
    button: { label: "Open Mako", href: APP },
  });
}

export function receiptEmail(p: PaymentInfo) {
  return build(`Mako Pro renewed until ${fmtDate(p.ends)}`, {
    title: "Payment received",
    paras: [`Thanks. Your Mako Pro now runs until <b>${fmtDate(p.ends)}</b>.`],
    rows: receiptRows(p),
    button: { label: "Open Mako", href: APP },
  });
}

/**
 * prepaid      paid with crypto, nothing renews on its own
 * given        Pro added by hand (beta testers), never paid
 * card_ended   card subscription cancelled
 * card_failed  the card couldn't be charged
 * Card subscriptions that renew normally get no reminders.
 */
export type Who = "prepaid" | "given" | "card_ended" | "card_failed";

export function reminderEmail(kind: "remind5" | "remind1", until: string, founder: boolean, who: Who = "prepaid") {
  const day = fmtDate(until);
  const last = kind === "remind1";
  const why: Record<Who, string> = {
    prepaid: `This plan doesn't renew automatically, so Pro switches off on <b>${day}</b> unless you renew.`,
    given: `We added Pro to your account for free. It switches off on <b>${day}</b>, and you won't be charged.`,
    card_ended: `Your card subscription is cancelled, so you won't be charged again. Pro switches off on <b>${day}</b>.`,
    card_failed: `We couldn't charge your card, so Pro switches off on <b>${day}</b> unless the payment goes through.`,
  };
  const next: Record<Who, string> = {
    prepaid: `Renew in Mako under Settings → Plan. ${founder ? "Renewing keeps your founder price, and any" : "Any"} time left is added on top, so renewing early loses nothing.`,
    given: `To keep Pro, choose a plan in Mako under Settings → Plan.${founder ? " The founder price is held for you." : ""}`,
    card_ended: `Changed your mind? You can subscribe again under Settings → Plan.${founder ? " Your founder price is held for 7 days after Pro ends." : ""}`,
    card_failed: `Update your card in Mako under Settings → Plan → Manage billing.${founder ? " That also keeps your founder price." : ""}`,
  };
  return build(last ? `Last reminder: your Mako Pro ends ${day}` : `Your Mako Pro ends on ${day}`, {
    title: last ? "Your Mako Pro ends soon" : `Your Mako Pro ends on ${day}`,
    paras: [why[who], next[who]],
    button: { label: who === "card_failed" ? "Update card" : who === "prepaid" ? "Renew Pro" : "See plans", href: PLAN },
  });
}

export function expiredEmail(until: string, founder: boolean, who: Who = "prepaid") {
  const keepBy = fmtDate(new Date(Date.parse(until) + 7 * 86_400_000).toISOString());
  const verb = who === "given" ? "Choose a plan" : "Renew";
  return build("Your Mako Pro has ended", {
    title: "Your Mako Pro has ended",
    paras: [
      `Pro ended on ${fmtDate(until)}, so your account is back on Free. Your settings, setups and drawings are all still there.`,
      founder
        ? `${verb} by <b>${keepBy}</b> to keep your founder price. After that, the founder price is no longer guaranteed.`
        : `You can ${who === "given" ? "choose a plan" : "renew"} any time under Settings → Plan.`,
    ],
    button: { label: who === "given" ? "See plans" : "Renew Pro", href: PLAN },
  });
}
