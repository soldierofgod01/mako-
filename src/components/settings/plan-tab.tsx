"use client";
// ════════════════════════════════════════════════════════════════
// Settings → Plan: Free and Pro as pricing cards (Bias-card glows: grey for
// Free, ice blue for Pro), a Monthly / Yearly switch, and checkout inside
// the Pro card:
//   • Card (Dodo): auto-renewing subscription on Dodo's hosted page; its
//     webhook turns Pro on. Card subscribers get "Manage billing" (Dodo's
//     portal: change card, cancel, invoices) instead of a second checkout.
//   • Crypto checkout (NOWPayments): any coin/network, any wallet or
//     exchange. Opens NOWPayments' page; its webhook turns Pro on.
//   • USDC on Hyperliquid (no fee): enter the address you'll send from,
//     then Send the exact amount to Mako's address; Mako spots it (checked
//     every 10s while open) and turns Pro on.
// Settings → Admin (admins only): view-as-free, manual plans, payments.
// ════════════════════════════════════════════════════════════════
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, CircleNotch, X } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { NETWORK_LABEL, type BillingState, type Network, type Period } from "@/lib/billing/plans";
import { Row, Section, Seg, Select, Toggle } from "@/components/bias/draw-settings";
import { setViewAsFree, useViewAsFree } from "@/lib/billing/use-plan";
import * as PricingCard from "@/components/ui/pricing-card";

type Resp = BillingState & { pay_to: string; admin: boolean; card_enabled?: boolean };

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
const usd = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const LIST = { month: 29, year: 249 } as const;

const FREE_FEATURES = [
  "Screener and chart on every coin",
  "Drawings and indicators",
  "Order book, heatmaps and liquidation map",
  "Order-flow tools",
  "Bias read on BTC",
  "Analytics overview",
];
// What Free misses, shown struck through under its own list.
const FREE_MISSING = [
  "Bias read on every other coin",
  "Positioning map",
  "Key levels, Market pulse, Volatility, Options, Cost basis",
];
const PRO_FEATURES = [
  "Everything in Free",
  "Bias read on every coin",
  "Positioning map",
  "Key levels",
  "Market pulse",
  "Volatility",
  "Options",
  "Cost basis",
];

async function call(body?: object): Promise<Resp> {
  const r = await fetch("/api/billing", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "Something went wrong");
  return j as Resp;
}

export function useBilling() {
  return useQuery({
    queryKey: ["billing"],
    queryFn: () => call(),
    refetchInterval: (q) => (q.state.data?.intent ? 10_000 : false),
    staleTime: 5_000,
  });
}

export function PlanTab() {
  const qc = useQueryClient();
  const { data, error, isLoading } = useBilling();
  const [period, setPeriod] = useState<Period>("month");
  const set = (r: Resp) => qc.setQueryData(["billing"], r);

  if (isLoading) return <div className="pt-2 text-[14px] text-[#8E8E96]">Loading your plan…</div>;
  if (error || !data) return <div className="pt-2 text-[14px] text-[#F87171]">{error instanceof Error ? error.message : "Couldn't load your plan"}</div>;

  const pro = data.plan !== "free";
  const founder = data.offer === "founder";
  const card = data.card?.status === "active" ? data.card : null;
  // paid_until is the next charge plus a day of grace; show the charge date.
  const renews = card && data.paid_until ? new Date(Date.parse(data.paid_until) - 86_400_000).toISOString() : null;
  const m = data.prices.month, y = data.prices.year;
  const price = period === "month" ? m : y;
  const list = LIST[period];
  const save = Math.round((1 - y / (m * 12)) * 100);

  return (
    <div className="flex flex-col gap-4 pt-1">
      <div className="flex items-center justify-between">
        <div className="text-[14px] text-[#9B9BA0]">
          {card && !card.cancel_at_end ? <>You&apos;re on <span className="text-white">Mako Pro</span>. Renews by card on <span className="text-white">{fmtDate(renews)}</span>.</> : pro ? <>You&apos;re on <span className="text-white">Mako Pro</span> until <span className="text-white">{fmtDate(data.paid_until)}</span>{card ? ". Card renewal is cancelled" : data.card ? ". Card subscription cancelled, no more charges" : ""}.</> : founder ? <>Founder price for early members, kept while you stay subscribed.</> : <>Pick a plan.</>}
        </div>
        <div className="flex items-center h-8 rounded-full border border-white/[0.1] p-0.5">
          {(["month", "year"] as Period[]).map((p) => (
            <button key={p} onClick={() => setPeriod(p)} className={cn("h-full px-3 rounded-full text-[13.5px] font-medium transition-colors", period === p ? "bg-white/[0.1] text-white" : "text-[#8E8E96] hover:text-white")}>
              {p === "month" ? "Monthly" : "Yearly"}{p === "year" && save > 0 && <span className="ml-1 text-[#A9C7EC]">−{save}%</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 grid-rows-[auto_1fr] gap-x-3">
        <PricingCard.Card className="row-span-2 grid grid-rows-subgrid gap-1">
          <PricingCard.Header glow="grey" className="mb-0 flex flex-col">
            <PricingCard.Plan>
              <PricingCard.PlanName>Free</PricingCard.PlanName>
              {!pro && <PricingCard.Badge>Current</PricingCard.Badge>}
            </PricingCard.Plan>
            <PricingCard.Price>
              <PricingCard.MainPrice>$0</PricingCard.MainPrice>
            </PricingCard.Price>
            <div className="h-9 rounded-lg border border-white/[0.08] flex items-center justify-center text-[14px] text-[#6B6B72]">{pro ? "Included" : "Your plan"}</div>
          </PricingCard.Header>
          <PricingCard.Body>
            <Features items={FREE_FEATURES} />
            <PricingCard.List className="pt-1">
              {FREE_MISSING.map((f) => (
                <PricingCard.ListItem key={f} className="text-[#5E5E66]">
                  <X size={14} weight="bold" className="mt-[3px] shrink-0 text-[#4A4A52]" />
                  <span className="line-through decoration-[#4A4A52]">{f}</span>
                </PricingCard.ListItem>
              ))}
            </PricingCard.List>
          </PricingCard.Body>
        </PricingCard.Card>

        <PricingCard.Card className="row-span-2 grid grid-rows-subgrid gap-1 border-[#A9C7EC]/40 shadow-[0_0_60px_-10px_rgba(169,199,236,0.45)]">
          <PricingCard.Header glow="ice" className="mb-0 border-[#A9C7EC]/25">
            <PricingCard.Plan>
              <PricingCard.PlanName className="text-white">Pro</PricingCard.PlanName>
              {pro ? <PricingCard.Badge className="border-[#A9C7EC]/40 text-[#A9C7EC]">Current</PricingCard.Badge> : founder && <PricingCard.Badge className="border-[#A9C7EC]/40 text-[#A9C7EC]">Founder · {data.founder_left} left</PricingCard.Badge>}
            </PricingCard.Plan>
            <PricingCard.Price>
              <PricingCard.MainPrice>${usd(price)}</PricingCard.MainPrice>
              <PricingCard.Period>/{period === "month" ? "month" : "year"}</PricingCard.Period>
              {price < list && <PricingCard.OriginalPrice>${list}</PricingCard.OriginalPrice>}
            </PricingCard.Price>
            {card ? <ManageCard /> : data.intent ? <Paying s={data} onChange={set} /> : <Checkout s={data} period={period} onChange={set} />}
          </PricingCard.Header>
          <PricingCard.Body>
            <Features items={PRO_FEATURES} accent />
          </PricingCard.Body>
        </PricingCard.Card>
      </div>
    </div>
  );
}

function Features({ items, accent }: { items: string[]; accent?: boolean }) {
  return (
    <PricingCard.List>
      {items.map((f, i) => (
        <PricingCard.ListItem key={f} className={i === 0 && accent ? "text-white" : undefined}>
          <Check size={14} weight="bold" className={cn("mt-[3px] shrink-0", accent ? "text-[#A9C7EC]" : "text-[#6B6B72]")} />
          <span>{f}</span>
        </PricingCard.ListItem>
      ))}
    </PricingCard.List>
  );
}

const btn = "h-10 w-full rounded-lg text-[14px] font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed";

function Checkout({ s, period, onChange }: { s: Resp; period: Period; onChange: (r: Resp) => void }) {
  const [open, setOpen] = useState(false);
  const cardOn = !!s.card_enabled;
  const [network, setNetwork] = useState<Network | "card">(cardOn ? "card" : "np");
  const [payer, setPayer] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const pro = s.plan !== "free";
  const valid = network === "np" || network === "card" || /^0x[0-9a-fA-F]{40}$/.test(payer.trim());

  const start = async () => {
    setErr(null); setBusy(true);
    if (network === "card") {
      // Same pop-up trick as crypto: open the tab inside the click.
      const tab = window.open("", "_blank");
      try {
        const r = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "card", period }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.url) throw new Error(j.error ?? "Something went wrong");
        if (tab) tab.location.href = j.url; else window.location.href = j.url;
      } catch (e) {
        tab?.close();
        setErr(e instanceof Error ? e.message : "Something went wrong");
      } finally { setBusy(false); }
      return;
    }
    // Open the tab inside the click so pop-up blockers allow it; point it at the invoice once it exists.
    const tab = network === "np" ? window.open("", "_blank") : null;
    try {
      const r = await call({ action: "create", network, payer: payer.trim(), period });
      const url = r.intent?.ext_url;
      if (network === "np" && url) { if (tab) tab.location.href = url; else window.location.href = url; }
      else tab?.close();
      onChange(r);
    } catch (e) {
      tab?.close();
      setErr(e instanceof Error ? e.message : "Something went wrong");
    } finally { setBusy(false); }
  };

  if (!open) {
    return <button onClick={() => setOpen(true)} className={cn(btn, "bg-white text-black hover:bg-white/90")}>{pro ? "Extend Pro" : "Get Pro"}</button>;
  }
  return (
    <div className="flex flex-col gap-2">
      <div className={cn("grid gap-1 p-0.5 rounded-lg border border-white/[0.08]", cardOn ? "grid-cols-3" : "grid-cols-2")}>
        {(cardOn ? ([["card", "Card"], ["np", "Crypto"], ["hl", "HL USDC"]] as const) : ([["np", "Crypto"], ["hl", "Hyperliquid USDC"]] as const)).map(([v, label]) => (
          <button key={v} onClick={() => setNetwork(v)} className={cn("h-7 rounded-md text-[13px] font-medium transition-colors", network === v ? "bg-white/[0.1] text-white" : "text-[#8E8E96] hover:text-white")}>{label}</button>
        ))}
      </div>
      {network === "card" ? (
        <div className="text-[13px] text-[#8E8E96] leading-relaxed">
          Visa, Mastercard and more. Tax is added at checkout.{" "}
          {pro && s.paid_until ? <>First charge on <span className="text-white">{fmtDate(s.paid_until)}</span>, when your current Pro ends. Renews after that, cancel any time.</> : <>Renews automatically, cancel any time.</>}
        </div>
      ) : network === "np" ? (
        <div className="text-[13px] text-[#8E8E96] leading-relaxed">USDC, USDT, BTC, ETH, SOL and more, from any wallet or exchange.</div>
      ) : (
        <input
          value={payer}
          onChange={(e) => setPayer(e.target.value)}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter" && valid) void start(); }}
          placeholder="Your Hyperliquid address 0x…"
          spellCheck={false}
          className="h-9 px-2.5 rounded-lg bg-[#070709] border border-white/[0.12] focus:border-white/[0.25] outline-none text-[13.5px] ds-num text-white placeholder:text-[#5A5A62]"
        />
      )}
      {err && <div className="text-[13px] text-[#F87171]">{err}</div>}
      <button onClick={start} disabled={!valid || busy} className={cn(btn, "bg-white text-black hover:bg-white/90 flex items-center justify-center gap-2")}>
        {busy && <CircleNotch size={14} className="animate-spin" />}
        {network === "hl" ? "Continue" : "Continue to payment"}
      </button>
    </div>
  );
}

function ManageCard() {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const open = async () => {
    setErr(null); setBusy(true);
    const tab = window.open("", "_blank");
    try {
      const r = await fetch("/api/billing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "portal" }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.url) throw new Error(j.error ?? "Something went wrong");
      if (tab) tab.location.href = j.url; else window.location.href = j.url;
    } catch (e) {
      tab?.close();
      setErr(e instanceof Error ? e.message : "Something went wrong");
    } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-2">
      <button onClick={open} disabled={busy} className={cn(btn, "border border-white/[0.16] text-white hover:border-white/[0.3] flex items-center justify-center gap-2")}>
        {busy && <CircleNotch size={14} className="animate-spin" />}
        Manage billing
      </button>
      <div className="text-[12.5px] text-[#8E8E96]">Change card, cancel or download invoices.</div>
      {err && <div className="text-[13px] text-[#F87171]">{err}</div>}
    </div>
  );
}

function CopyField({ label, value, mono = true }: { label: string; value: string; mono?: boolean }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* ignore */ }
  };
  return (
    <div>
      {label && <div className="text-[12.5px] text-[#8E8E96] pb-1">{label}</div>}
      <button onClick={copy} title="Copy" className="w-full h-9 px-2.5 rounded-lg bg-[#070709] border border-white/[0.12] hover:border-white/[0.25] flex items-center justify-between gap-3">
        <span className={cn("text-[13px] text-white truncate", mono && "ds-num")}>{value}</span>
        <span className="shrink-0 flex items-center gap-1 text-[13px] text-[#9B9BA0]">{done ? <><Check size={13} />Copied</> : <><Copy size={13} />Copy</>}</span>
      </button>
    </div>
  );
}


function Paying({ s, onChange }: { s: Resp; onChange: (r: Resp) => void }) {
  const i = s.intent!;
  const [busy, setBusy] = useState(false);
  const cancel = async () => {
    setBusy(true);
    try { onChange(await call({ action: "cancel" })); } catch { /* keep showing */ } finally { setBusy(false); }
  };
  const waiting = (
    <div className="flex items-center justify-between pt-1">
      <span className="flex items-center gap-2 text-[13px] text-[#9B9BA0]">
        <CircleNotch size={13} className="animate-spin text-[#A9C7EC]" />
        Waiting for payment
      </span>
      <button onClick={cancel} disabled={busy} className="text-[13px] text-[#8E8E96] hover:text-white disabled:opacity-50">Cancel</button>
    </div>
  );
  if (i.network === "np") {
    return (
      <div className="flex flex-col gap-2">
        {i.ext_url && <a href={i.ext_url} target="_blank" rel="noopener noreferrer" className={cn(btn, "bg-white text-black hover:bg-white/90 flex items-center justify-center")}>Open payment page</a>}
        {waiting}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="text-[13.5px] text-[#B4B4BA] leading-relaxed">
        From <span className="text-white ds-num">{short(i.payer ?? "")}</span>, use Hyperliquid&apos;s <span className="text-white">Send</span> (not Deposit) to send exactly <span className="text-white ds-num">{usd(i.amount)} USDC</span> to:
      </div>
      <CopyField label="" value={s.pay_to} />
      {waiting}
    </div>
  );
}

// ─── Admin: set plans by hand ────────────────────────────────────
type AdminRow = { user_id: string; email: string; plan?: string; paid_until?: string | null; founder?: boolean; source?: string; amount?: number | null; tx?: string | null; note?: string | null; created_at?: string; ends?: string | null; network?: string; payer?: string; period?: string };
type AdminData = { accounts: AdminRow[]; payments: AdminRow[]; open: AdminRow[] };

export function AdminTab() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["billing-admin"],
    queryFn: async (): Promise<AdminData> => {
      const r = await fetch("/api/billing/admin");
      if (!r.ok) throw new Error("admin");
      return r.json();
    },
    staleTime: 10_000,
  });
  const [email, setEmail] = useState("");
  const [plan, setPlan] = useState<"founder" | "pro" | "free">("founder");
  const [months, setMonths] = useState(1);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  useEffect(() => { if (msg?.ok) { const t = setTimeout(() => setMsg(null), 4000); return () => clearTimeout(t); } }, [msg]);
  const submit = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch("/api/billing/admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, plan, months, note }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? "Failed");
      setMsg({ ok: true, text: plan === "free" ? `Removed Pro from ${email}` : `${email} has ${plan === "founder" ? "founder" : "Pro"} until ${fmtDate(j.state?.paid_until ?? null)}` });
      setEmail(""); setNote("");
      void qc.invalidateQueries({ queryKey: ["billing-admin"] });
      void qc.invalidateQueries({ queryKey: ["billing"] });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Failed" }); } finally { setBusy(false); }
  };
  const input = "h-9 px-2.5 rounded-lg bg-elevated border border-white/[0.12] focus:border-white/[0.25] outline-none text-[14px] text-white placeholder:text-[#5A5A62]";
  return (
    <div className="flex flex-col gap-5">
      <Section title="Preview">
        <Row label="View the app as a free user">
          <AsFreeToggle />
        </Row>
        <div className="text-[13px] text-[#8E8E96]">Admins see everything. Turn this on to see the locks and upgrade prompts free users get. Only changes this browser.</div>
      </Section>
      <Section title="Set a plan by hand">
        <div className="text-[13.5px] text-[#8E8E96] pb-2">For founder seats sold directly, testers and fixes. The user must have signed in to Mako once. Months are added to any time they have left.</div>
        <Row label="Email">
          <input value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="trader@example.com" className={cn(input, "w-[260px]")} />
        </Row>
        <Row label="Plan">
          <Seg value={plan} onChange={setPlan} options={[{ v: "founder", label: "Founder" }, { v: "pro", label: "Pro" }, { v: "free", label: "Remove" }]} />
        </Row>
        {plan !== "free" && (
          <Row label="Length">
            <Select value={months} width={140} onChange={setMonths} options={[1, 2, 3, 6, 12, 24].map((n) => ({ v: n, label: n === 12 ? "1 year" : n === 24 ? "2 years" : `${n} month${n === 1 ? "" : "s"}` }))} />
          </Row>
        )}
        <Row label="Note">
          <input value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="e.g. paid 19 USDC, tx 0x…" maxLength={300} className={cn(input, "w-[260px]")} />
        </Row>
        <div className="pt-2 flex items-center justify-end gap-3">
          {msg && <span className={cn("text-[13.5px]", msg.ok ? "text-[#1FB880]" : "text-[#F87171]")}>{msg.text}</span>}
          <button onClick={submit} disabled={busy || !email.includes("@")} className="h-9 px-4 rounded-lg border border-white/[0.16] text-[14px] font-semibold text-white hover:border-white/[0.3] disabled:opacity-40">{busy ? "Saving…" : plan === "free" ? "Remove Pro" : "Set plan"}</button>
        </div>
      </Section>

      {!!data?.open.length && (
        <Section title={`Waiting for payment · ${data.open.length}`}>
          {data.open.map((o) => (
            <AdminLine key={String(o.created_at) + o.user_id} left={o.email || o.user_id} right={`$${usd(Number(o.amount))} · ${NETWORK_LABEL[o.network as Network] ?? o.network}${o.payer ? ` · from ${short(String(o.payer))}` : ""}`} />
          ))}
        </Section>
      )}

      <Section title="Recent payments">
        {!data ? <div className="text-[13.5px] text-[#8E8E96]">Loading…</div>
          : !data.payments.length ? <div className="text-[13.5px] text-[#8E8E96]">None yet</div>
          : data.payments.slice(0, 25).map((p) => (
            <AdminLine
              key={String(p.created_at) + p.user_id + String(p.tx)}
              left={p.email || p.user_id}
              right={`${p.source === "manual" ? (p.plan === "free" ? "Removed" : `Set ${p.plan}`) : `${p.amount != null ? `$${usd(Number(p.amount))}` : "Charge"} · ${p.source === "dodo" ? "Card" : NETWORK_LABEL[p.source as Network] ?? p.source}`}${p.ends ? ` · until ${fmtDate(p.ends)}` : ""} · ${fmtDate(p.created_at ?? null)}`}
              sub={p.note ?? undefined}
            />
          ))}
      </Section>

      {!!data?.accounts.length && (
        <Section title={`Accounts · ${data.accounts.filter((a) => a.plan !== "free" && a.paid_until && Date.parse(a.paid_until) > now).length} active`}>
          {data.accounts.slice(0, 50).map((a) => {
            const active = a.plan !== "free" && !!a.paid_until && Date.parse(a.paid_until) > now;
            return <AdminLine key={a.user_id} left={a.email || a.user_id} right={active ? `${a.plan === "founder" ? "Founder" : "Pro"} until ${fmtDate(a.paid_until ?? null)}` : `Free${a.founder ? " · holds founder seat" : ""}`} dim={!active} />;
          })}
        </Section>
      )}
    </div>
  );
}

function AdminLine({ left, right, sub, dim }: { left: string; right: string; sub?: string; dim?: boolean }) {
  return (
    <div className="min-h-[34px] py-1 flex items-center justify-between gap-3 border-b border-white/[0.04] last:border-0">
      <span className={cn("text-[13.5px] truncate", dim ? "text-[#8E8E96]" : "text-[#E4E4E7]")}>{left}</span>
      <span className="flex flex-col items-end min-w-0">
        <span className="text-[13px] text-[#9B9BA0] ds-num truncate max-w-[380px]">{right}</span>
        {sub && <span className="text-[11px] text-[#6B6B72] truncate max-w-[380px]">{sub}</span>}
      </span>
    </div>
  );
}

function AsFreeToggle() {
  const on = useViewAsFree();
  return <Toggle on={on} onChange={(v: boolean) => setViewAsFree(v)} />;
}
