// ════════════════════════════════════════════════════════════════
// Plans. Supabase (billing_accounts) is the record; the result is mirrored
// onto the Clerk user's public metadata as { plan, plan_until } so the
// server can check a plan without a database round trip.
//   free     everyone signed in
//   founder  Pro at the founder price (kept while subscribed)
//   pro      Pro at list price
// Which features are Pro-only is decided separately (not wired yet):
// call isPro() / requirePro() from a route when that split is settled.
// ════════════════════════════════════════════════════════════════

export type Plan = "free" | "founder" | "pro";
export type Period = "month" | "year";
export type Network = "hl" | "arb" | "np";

export const NETWORK_LABEL: Record<Network, string> = { hl: "Hyperliquid", arb: "Arbitrum", np: "NOWPayments" };

/** Mako's receiving address (same address on Hyperliquid and Arbitrum). Public. */
export const PAY_ADDRESS = (process.env.NEXT_PUBLIC_MAKO_PAY_ADDRESS ?? "0xF3CD3Dbb3D5615aEd77052668d3b68b7e393ffCc").toLowerCase();

type Meta = { plan?: unknown; plan_until?: unknown } | undefined | null;

/** The plan in force right now, from Clerk public metadata. */
export function effectivePlan(meta: Meta): Plan {
  const plan = meta?.plan;
  if (plan !== "founder" && plan !== "pro") return "free";
  const until = typeof meta?.plan_until === "string" ? Date.parse(meta.plan_until) : NaN;
  return Number.isFinite(until) && until > Date.now() ? plan : "free";
}

export const isProPlan = (p: Plan) => p === "founder" || p === "pro";

export type BillingIntent = {
  id: string;
  network: Network;
  payer: string | null;
  plan: Exclude<Plan, "free">;
  period: Period;
  amount: number;
  created_at: string;
  expires_at: string;
  arb_scanned_block: number | null;
  ext_url?: string | null;
};

export type BillingState = {
  plan: Plan;
  paid_until: string | null;
  founder: boolean;
  offer: Exclude<Plan, "free">;
  prices: Record<Period, number>;
  founder_left: number;
  intent: BillingIntent | null;
  /** Card subscription through Dodo, if the user has one (any status). */
  card?: { status: string; cancel_at_end: boolean } | null;
  credited?: boolean;
};
