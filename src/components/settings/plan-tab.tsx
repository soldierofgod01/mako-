"use client";
// ════════════════════════════════════════════════════════════════
// Settings → Plan. Shows the user's plan and takes crypto payments:
//   • Crypto checkout (NOWPayments): any coin/network, any wallet or exchange.
//     Opens NOWPayments' page; its webhook turns Pro on.
//   • USDC on Hyperliquid (no fee): enter the address you'll send from, then
//     Send the exact amount to Mako's address; Mako spots it (checked every
//     10s while this is open) and turns Pro on.
// Admins (MAKO_ADMIN_EMAILS) also get a plan setter for manual sales.
// ════════════════════════════════════════════════════════════════
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Warning } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { NETWORK_LABEL, type BillingState, type Network, type Period } from "@/lib/billing/plans";
import { Row, Section, Seg, Select, Toggle } from "@/components/bias/draw-settings";
import { setViewAsFree, useViewAsFree } from "@/lib/billing/use-plan";

type Resp = BillingState & { pay_to: string; admin: boolean };

const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");
const usd = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

async function call(body?: object): Promise<Resp> {
  const r = await fetch("/api/billing", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "Something went wrong");
  return j as Resp;
}

export function PlanTab() {
  const qc = useQueryClient();
  const { data, error, isLoading } = useQuery({
    queryKey: ["billing"],
    queryFn: () => call(),
    // While a payment is open, keep checking for it.
    refetchInterval: (q) => (q.state.data?.intent ? 10_000 : false),
    staleTime: 5_000,
  });
  const [justPaid, setJustPaid] = useState(false);
  const [prevIntent, setPrevIntent] = useState<string | null>(null);
  const curIntent = data?.intent?.id ?? null;
  if (curIntent !== prevIntent) {
    if (prevIntent && !curIntent && data?.plan !== "free") setJustPaid(true);
    setPrevIntent(curIntent);
  }
  const set = (r: Resp) => qc.setQueryData(["billing"], r);

  if (isLoading) return <div className="text-[13px] text-[#8E8E96]">Loading your plan…</div>;
  if (error || !data) return <div className="text-[13px] text-[#F87171]">{error instanceof Error ? error.message : "Couldn't load your plan"}</div>;

  return (
    <div className="flex flex-col gap-5">
      <StatusCard s={data} justPaid={justPaid} />
      {data.intent ? <Paying s={data} onChange={set} /> : <Checkout s={data} onChange={(r) => { setJustPaid(false); set(r); }} />}
      {data.admin && <AdminPanel />}
    </div>
  );
}

function StatusCard({ s, justPaid }: { s: Resp; justPaid: boolean }) {
  const pro = s.plan !== "free";
  const [now] = useState(() => Date.now());
  const left = s.paid_until ? Math.ceil((Date.parse(s.paid_until) - now) / 86_400_000) : 0;
  return (
    <div className="rounded-xl border border-white/[0.06] bg-elevated p-4 flex items-center gap-4">
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8E8E96]">Your plan</div>
        <div className="mt-1 text-[19px] font-semibold text-white">{pro ? "Mako Pro" : "Free"}</div>
        <div className="mt-0.5 text-[13px] text-[#9B9BA0]">
          {pro
            ? <>Active until <span className="text-white">{fmtDate(s.paid_until)}</span>{s.plan === "founder" ? " · founder price" : ""}</>
            : "Get Mako Pro to unlock everything in Mako."}
        </div>
      </div>
      {justPaid && <span className="h-7 px-2.5 rounded-full flex items-center gap-1.5 bg-[#1FB880]/15 text-[#1FB880] text-[12px] font-semibold"><Check size={13} weight="bold" />Payment received</span>}
      {pro && !justPaid && left <= 7 && <span className="h-7 px-2.5 rounded-full flex items-center bg-white/[0.08] text-white text-[12px] font-medium">{left <= 0 ? "Ends today" : `${left} day${left === 1 ? "" : "s"} left`}</span>}
    </div>
  );
}

function Checkout({ s, onChange }: { s: Resp; onChange: (r: Resp) => void }) {
  const [period, setPeriod] = useState<Period>("month");
  const [network, setNetwork] = useState<Network>("np");
  const [payer, setPayer] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const founder = s.offer === "founder";
  const m = s.prices.month, y = s.prices.year;
  const save = Math.round((1 - y / (m * 12)) * 100);
  const valid = network === "np" || /^0x[0-9a-fA-F]{40}$/.test(payer.trim());
  const start = async () => {
    setErr(null); setBusy(true);
    // Open the tab now (still inside the click) so pop-up blockers allow it; point it at the invoice once it exists.
    const tab = network === "np" ? window.open("", "_blank") : null;
    try {
      const r = await call({ action: "create", network, payer: payer.trim(), period });
      const url = r.intent?.ext_url;
      if (network === "np" && url) {
        if (tab) tab.location.href = url; else window.location.href = url;
      } else tab?.close();
      onChange(r);
    } catch (e) {
      tab?.close();
      setErr(e instanceof Error ? e.message : "Something went wrong");
    } finally { setBusy(false); }
  };
  return (
    <Section title={s.plan === "free" ? "Get Pro" : "Extend Pro"}>
      <div className="grid grid-cols-2 gap-2 pb-2">
        {(["month", "year"] as Period[]).map((p) => (
          <button key={p} onClick={() => setPeriod(p)} className={cn("rounded-xl border p-3.5 text-left transition-colors", period === p ? "bg-elevated-2 border-white/[0.2]" : "bg-white/[0.02] border-white/[0.07] hover:border-white/[0.14]")}>
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium text-[#E4E4E7]">{p === "month" ? "Monthly" : "Yearly"}</span>
              {p === "year" && save > 0 && <span className="text-[11px] font-semibold text-[#1FB880]">Save {save}%</span>}
            </div>
            <div className="mt-1.5 flex items-baseline gap-1">
              <span className="text-[22px] font-semibold text-white ds-num">${usd(p === "month" ? m : y)}</span>
              <span className="text-[12.5px] text-[#8E8E96]">/ {p === "month" ? "month" : "year"}</span>
            </div>
          </button>
        ))}
      </div>
      {founder && (
        <div className="pb-2 text-[12.5px] text-[#9B9BA0]">
          <span className="text-white font-medium">Founder price.</span> You keep it as long as you stay subscribed{s.founder ? "" : ` · ${s.founder_left} founder seat${s.founder_left === 1 ? "" : "s"} left`}. List price is $29/month.
        </div>
      )}
      <Row label="Pay with">
        <Seg value={network} onChange={setNetwork} options={[{ v: "np", label: "Crypto checkout" }, { v: "hl", label: "USDC on Hyperliquid" }]} />
      </Row>
      {network === "np" ? (
        <div className="pt-1 text-[12px] text-[#8E8E96]">
          Pay in USDC, USDT, BTC, ETH, SOL and more, on the network you like, from any wallet or exchange. Opens a secure checkout by NOWPayments.
        </div>
      ) : (<>
      <Row label="Paying from">
        <div className="w-[300px] h-9 px-2.5 flex items-center rounded-lg bg-elevated border border-white/[0.12] focus-within:border-white/[0.25]">
          <input
            value={payer}
            onChange={(e) => setPayer(e.target.value)}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter" && valid) void start(); }}
            placeholder={network === "hl" ? "Your Hyperliquid address 0x…" : "Your wallet address 0x…"}
            spellCheck={false}
            className="w-full min-w-0 bg-transparent outline-none text-[13px] ds-num text-white placeholder:text-[#5A5A62]"
          />
        </div>
      </Row>
      <div className="pt-1 text-[12px] text-[#8E8E96]">
        No fees. Enter the Hyperliquid account you&apos;ll send from: Mako matches your payment by this address.
      </div>
      </>)}
      {err && <div className="pt-2 text-[12.5px] text-[#F87171]">{err}</div>}
      <div className="pt-3 flex justify-end">
        <button onClick={start} disabled={!valid || busy} className="h-9 px-4 rounded-lg bg-white text-black text-[13px] font-semibold hover:bg-white/90 disabled:opacity-40 disabled:cursor-not-allowed">
          {busy ? "Starting…" : `${network === "np" ? "Continue to payment" : "Continue"} · $${usd(period === "month" ? m : y)}`}
        </button>
      </div>
    </Section>
  );
}

function CopyField({ label, value, mono = true }: { label: string; value: string; mono?: boolean }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* ignore */ }
  };
  return (
    <div>
      <div className="text-[11.5px] text-[#8E8E96] pb-1">{label}</div>
      <button onClick={copy} title="Copy" className="w-full h-10 px-3 rounded-lg bg-elevated border border-white/[0.12] hover:border-white/[0.25] flex items-center justify-between gap-3">
        <span className={cn("text-[13.5px] text-white truncate", mono && "ds-num")}>{value}</span>
        <span className="shrink-0 flex items-center gap-1 text-[12px] text-[#9B9BA0]">{done ? <><Check size={13} />Copied</> : <><Copy size={13} />Copy</>}</span>
      </button>
    </div>
  );
}

function Paying({ s, onChange }: { s: Resp; onChange: (r: Resp) => void }) {
  const i = s.intent!;
  const [busy, setBusy] = useState(false);
  const hl = i.network === "hl";
  const cancel = async () => {
    setBusy(true);
    try { onChange(await call({ action: "cancel" })); } catch { /* keep showing */ } finally { setBusy(false); }
  };
  if (i.network === "np") {
    return (
      <Section title="Complete your payment">
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 flex flex-col gap-3">
          <div className="flex items-baseline justify-between">
            <span className="text-[13px] text-[#9B9BA0]">Mako Pro {i.period === "year" ? "· 1 year" : "· 1 month"}{i.plan === "founder" ? " · founder price" : ""}</span>
            <span className="text-[22px] font-semibold text-white ds-num">${usd(i.amount)}</span>
          </div>
          <div className="text-[12.5px] text-[#B4B4BA] leading-relaxed">
            Finish paying on the NOWPayments page. Pro turns on here automatically once your payment confirms on-chain, usually within a few minutes.
          </div>
          {i.ext_url && (
            <a href={i.ext_url} target="_blank" rel="noopener noreferrer" className="self-start h-9 px-4 rounded-lg bg-white text-black text-[13px] font-semibold hover:bg-white/90 flex items-center">
              Open payment page
            </a>
          )}
        </div>
        <div className="pt-3 flex items-center justify-between">
          <span className="flex items-center gap-2 text-[12.5px] text-[#9B9BA0]">
            <span className="relative flex w-2 h-2"><span className="absolute inset-0 rounded-full bg-white/60 animate-ping" /><span className="relative w-2 h-2 rounded-full bg-white/80" /></span>
            Waiting for your payment to confirm
          </span>
          <button onClick={cancel} disabled={busy} className="h-8 px-3 rounded-lg text-[12.5px] text-[#B4B4BA] hover:text-white disabled:opacity-50">{busy ? "…" : "Start over"}</button>
        </div>
        <div className="pt-1 text-[11.5px] text-[#6B6B72]">Already paid? Leave this open or come back later; it updates on its own. A payment for this checkout still counts if you start over.</div>
      </Section>
    );
  }
  const payer = i.payer ?? "";
  return (
    <Section title="Complete your payment">
      <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 flex flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <span className="text-[13px] text-[#9B9BA0]">Send exactly</span>
          <span className="text-[22px] font-semibold text-white ds-num">{usd(i.amount)} USDC</span>
        </div>
        <div className="text-[12.5px] text-[#9B9BA0] -mt-2 text-right">on {NETWORK_LABEL[i.network]} · Pro {i.period === "year" ? "for 1 year" : "for 1 month"}{i.plan === "founder" ? " at the founder price" : ""}</div>
        <CopyField label="To Mako's address" value={s.pay_to} />
        <CopyField label="Amount" value={usd(i.amount)} />
        <div className="text-[12.5px] text-[#B4B4BA] leading-relaxed">
          {hl
            ? <>On app.hyperliquid.xyz, connect <span className="text-white ds-num">{short(payer)}</span>, go to <span className="text-white">Portfolio → Send</span>, pick USDC, paste Mako&apos;s address and the amount.</>
            : <>From <span className="text-white ds-num">{short(payer)}</span>, send USDC on the <span className="text-white">Arbitrum One</span> network to Mako&apos;s address.</>}
        </div>
        <div className="flex items-start gap-2 rounded-lg bg-[#F59E0B]/[0.08] border border-[#F59E0B]/20 px-3 py-2 text-[12px] text-[#F5C46B]">
          <Warning size={15} className="shrink-0 mt-px" />
          <span>
            {hl
              ? "Use Send, not Deposit. Only USDC on Hyperliquid, sent from the address above, is picked up automatically."
              : "Only USDC on Arbitrum One, sent from the address above, is picked up automatically. Not Ethereum, Base or an exchange withdrawal."}
          </span>
        </div>
      </div>
      <div className="pt-3 flex items-center justify-between">
        <span className="flex items-center gap-2 text-[12.5px] text-[#9B9BA0]">
          <span className="relative flex w-2 h-2"><span className="absolute inset-0 rounded-full bg-white/60 animate-ping" /><span className="relative w-2 h-2 rounded-full bg-white/80" /></span>
          Waiting for your payment. This usually takes under a minute once sent.
        </span>
        <button onClick={cancel} disabled={busy} className="h-8 px-3 rounded-lg text-[12.5px] text-[#B4B4BA] hover:text-white disabled:opacity-50">{busy ? "…" : "Cancel"}</button>
      </div>
      <div className="pt-1 text-[11.5px] text-[#6B6B72]">Paid another way, or not showing after a few minutes? Contact Mako with your transaction ID and we&apos;ll turn Pro on by hand.</div>
    </Section>
  );
}

// ─── Admin: set plans by hand ────────────────────────────────────
type AdminRow = { user_id: string; email: string; plan?: string; paid_until?: string | null; founder?: boolean; source?: string; amount?: number | null; tx?: string | null; note?: string | null; created_at?: string; ends?: string | null; network?: string; payer?: string; period?: string };
type AdminData = { accounts: AdminRow[]; payments: AdminRow[]; open: AdminRow[] };

function AdminPanel() {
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
  const input = "h-9 px-2.5 rounded-lg bg-elevated border border-white/[0.12] focus:border-white/[0.25] outline-none text-[13px] text-white placeholder:text-[#5A5A62]";
  return (
    <div className="flex flex-col gap-4 pt-2 border-t border-white/[0.06]">
      <Section title="Admin · preview">
        <Row label="View the app as a free user">
          <AsFreeToggle />
        </Row>
        <div className="text-[12px] text-[#8E8E96]">Admins see everything. Turn this on to see the locks and upgrade prompts free users get. Only changes this browser.</div>
      </Section>
      <Section title="Admin · set a plan by hand">
        <div className="text-[12.5px] text-[#8E8E96] pb-2">For founder seats sold directly, testers and fixes. The user must have signed in to Mako once. Months are added to any time they have left.</div>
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
          {msg && <span className={cn("text-[12.5px]", msg.ok ? "text-[#1FB880]" : "text-[#F87171]")}>{msg.text}</span>}
          <button onClick={submit} disabled={busy || !email.includes("@")} className="h-9 px-4 rounded-lg border border-white/[0.16] text-[13px] font-semibold text-white hover:border-white/[0.3] disabled:opacity-40">{busy ? "Saving…" : plan === "free" ? "Remove Pro" : "Set plan"}</button>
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
        {!data ? <div className="text-[12.5px] text-[#8E8E96]">Loading…</div>
          : !data.payments.length ? <div className="text-[12.5px] text-[#8E8E96]">None yet</div>
          : data.payments.slice(0, 25).map((p) => (
            <AdminLine
              key={String(p.created_at) + p.user_id + String(p.tx)}
              left={p.email || p.user_id}
              right={`${p.source === "manual" ? (p.plan === "free" ? "Removed" : `Set ${p.plan}`) : `$${usd(Number(p.amount))} · ${NETWORK_LABEL[p.source as Network] ?? p.source}`}${p.ends ? ` · until ${fmtDate(p.ends)}` : ""} · ${fmtDate(p.created_at ?? null)}`}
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
      <span className={cn("text-[12.5px] truncate", dim ? "text-[#8E8E96]" : "text-[#E4E4E7]")}>{left}</span>
      <span className="flex flex-col items-end min-w-0">
        <span className="text-[12px] text-[#9B9BA0] ds-num truncate max-w-[380px]">{right}</span>
        {sub && <span className="text-[11px] text-[#6B6B72] truncate max-w-[380px]">{sub}</span>}
      </span>
    </div>
  );
}

function AsFreeToggle() {
  const on = useViewAsFree();
  return <Toggle on={on} onChange={(v: boolean) => setViewAsFree(v)} />;
}
