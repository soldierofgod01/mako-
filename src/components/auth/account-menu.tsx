"use client";
// Account button for the nav rail: the user's mark → account menu with their
// name / handle and plan, an upgrade card for free accounts, links into the
// Settings tabs and Sign out. Replaces Clerk's UserButton.
import { useEffect, useState } from "react";
import { PRESS } from "@/components/ui/button";
import { Popover } from "@/components/ui/menu";
import { GlideList } from "@/components/ui/glide";
import { cn } from "@/lib/utils";
import { useClerk, useUser } from "@clerk/nextjs";
import { CreditCard, GearSix, ShieldCheck, SignOut, User } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { displayName, usePrefs, type SettingsTab } from "@/lib/prefs/prefs";
import { Avatar } from "@/components/settings/avatar";
import { usePlan } from "@/lib/billing/use-plan";
import type { BillingState } from "@/lib/billing/plans";

// "," opens Settings from anywhere (not while typing).
function useSettingsShortcut(open: (tab?: SettingsTab) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "," || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      open();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}

export function AccountMenu() {
  const { user } = useUser();
  const { signOut } = useClerk();
  const profile = usePrefs((s) => s.profile);
  const openSettings = usePrefs((s) => s.openSettings);
  const plan = usePlan();
  // Same ["billing"] query usePlan runs; read-only here.
  const { data: billing } = useQuery<BillingState>({ queryKey: ["billing"], enabled: false });
  const [open, setOpen] = useState(false);
  useSettingsShortcut(openSettings);

  if (!user) return null;
  const email = user.primaryEmailAddress?.emailAddress ?? "";
  const name = displayName(profile, email);
  const initial = name.charAt(0).toUpperCase() || "?";
  const go = (tab: SettingsTab) => { setOpen(false); openSettings(tab); };

  const paidUntil = billing?.paid_until && billing.plan !== "free" ? new Date(billing.paid_until) : null;
  const until = paidUntil?.toLocaleDateString(undefined, { day: "numeric", month: "short" });
  const isFree = plan.loaded && !plan.pro;
  const badge = !plan.loaded ? null : plan.pro ? (plan.admin && !paidUntil ? "Admin" : "Pro") : "Free";
  const founderLeft = billing?.offer === "founder" ? billing.founder_left : 0;
  const price = plan.monthPrice;

  return (
    <Popover
      open={open} onOpenChange={setOpen} side="right" align="end" offset={12} tip={name} tipSide="right" className="w-[296px] p-2"
      trigger={
        <button type="button" aria-label="Account" className={cn("rounded-full hover:opacity-85", PRESS)}>
          <Avatar seed={user.id} initial={initial} size={32} imageUrl={user.hasImage ? user.imageUrl : null} />
        </button>
      }
    >
          {/* Who + plan */}
          <div className="px-2.5 pt-2.5 pb-3 flex items-center gap-3">
            <Avatar seed={user.id} initial={initial} size={44} imageUrl={user.hasImage ? user.imageUrl : null} />
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold text-txt-primary truncate">{name}</div>
              <div className="text-[13px] text-txt-muted truncate">{profile.handle ? `@${profile.handle}` : email}</div>
            </div>
            {badge && (
              <span className={`shrink-0 h-[22px] px-2.5 rounded-full border text-[12px] font-medium flex items-center ${badge === "Free" ? "border-white/[0.14] text-txt-secondary" : "border-[#A9C7EC]/40 bg-[#A9C7EC]/[0.08] text-[#DCE8F7]"}`}>
                {badge}
              </span>
            )}
          </div>

          {/* Free accounts: upgrade card in the Pro card's ice blue */}
          {isFree && (
            <button
              onClick={() => go("plan")}
              className="w-[calc(100%-4px)] mx-0.5 mb-2 rounded-lg border border-[#A9C7EC]/35 bg-[#A9C7EC]/[0.08] hover:bg-[#A9C7EC]/[0.12] outline-none focus-visible:border-[#A9C7EC] transition-[background-color,border-color,transform] duration-150 active:scale-[0.985] motion-reduce:transform-none px-3 py-2.5 flex items-center justify-between gap-3 text-left"
            >
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[#DCE8F7]">Upgrade to Pro</div>
                <div className="text-[12px] text-[#8FA6C2] truncate">
                  {founderLeft > 0 ? `Founder price · ${founderLeft} left` : "Every coin, every view"}
                </div>
              </div>
              {price != null && (
                <span className="shrink-0 h-7 px-3 rounded-full bg-[#DCE8F7] text-[#0B0B0E] text-[13px] font-semibold flex items-center">${price}/mo</span>
              )}
            </button>
          )}

          <GlideList className="border-t border-white/[0.06] pt-1.5">
            <MenuRow icon={<User size={18} />} label="Profile" onClick={() => go("profile")} />
            <MenuRow icon={<GearSix size={18} />} label="Settings" onClick={() => go("trading")} kbd="," />
            <MenuRow
              icon={<CreditCard size={18} />}
              label="Plan and billing"
              onClick={() => go("plan")}
              right={until ? <span className="text-[13px] text-txt-muted">Renews {until}</span> : plan.admin && !plan.pro ? <span className="text-[13px] text-txt-muted">Viewing as free</span> : null}
            />
            {plan.admin && <MenuRow icon={<ShieldCheck size={18} />} label="Admin" onClick={() => go("admin")} />}
          </GlideList>

          <div className="border-t border-white/[0.06] mt-1.5 pt-1.5">
            <button
              onClick={() => signOut({ redirectUrl: "/sign-in" })}
              className="w-full h-10 px-2.5 rounded-lg flex items-center gap-3 text-[14px] text-[#F87171] hover:bg-[#F87171]/[0.08] outline-none focus-visible:bg-[#F87171]/[0.08] active:bg-[#F87171]/[0.14] transition-colors"
            >
              <SignOut size={18} />
              Sign out
            </button>
          </div>
    </Popover>
  );
}

function MenuRow({ icon, label, onClick, right, kbd }: { icon: React.ReactNode; label: string; onClick: () => void; right?: React.ReactNode; kbd?: string }) {
  return (
    <button
      onClick={onClick} data-glide-row
      className="group w-full h-10 px-2.5 rounded-lg flex items-center gap-3 text-[14px] text-txt-secondary hover:text-white hover:bg-elevated-2 outline-none focus-visible:bg-elevated-2 active:bg-white/[0.08] transition-colors"
    >
      <span className="text-txt-muted group-hover:text-txt-secondary transition-colors flex">{icon}</span>
      <span className="flex-1 text-left">{label}</span>
      {right}
      {kbd && <span className="h-5 min-w-5 px-1.5 rounded-md border border-white/[0.10] text-[12px] text-txt-muted flex items-center justify-center">{kbd}</span>}
    </button>
  );
}
