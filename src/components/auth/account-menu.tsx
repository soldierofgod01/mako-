"use client";
// Account button for the nav rail: the user's mark → small menu with their
// name / handle, Settings and Sign out. Replaces Clerk's UserButton.
import { useEffect, useRef, useState } from "react";
import { useClerk, useUser } from "@clerk/nextjs";
import { GearSix, SignOut, Star } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { displayName, usePrefs } from "@/lib/prefs/prefs";
import { Avatar } from "@/components/settings/avatar";
import { usePlan } from "@/lib/billing/use-plan";

export function AccountMenu() {
  const { user } = useUser();
  const { signOut } = useClerk();
  const profile = usePrefs((s) => s.profile);
  const openSettings = usePrefs((s) => s.openSettings);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (!user) return null;
  const email = user.primaryEmailAddress?.emailAddress ?? "";
  const name = displayName(profile, email);
  const initial = name.charAt(0).toUpperCase() || "?";

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title={name}
        aria-label="Account"
        className="rounded-full transition-opacity hover:opacity-85"
      >
        <Avatar seed={user.id} initial={initial} size={32} imageUrl={user.hasImage ? user.imageUrl : null} />
      </button>

      {open && (
        <div className="absolute left-[calc(100%+10px)] bottom-0 z-50 w-[240px] rounded-xl border border-white/[0.12] bg-popover shadow-2xl p-1.5">
          <div className="px-2.5 pt-2 pb-2.5 border-b border-white/[0.06] mb-1 flex items-center gap-2.5">
            <Avatar seed={user.id} initial={initial} size={36} imageUrl={user.hasImage ? user.imageUrl : null} />
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-txt-primary truncate">{name}</div>
              <div className="text-[11.5px] text-txt-muted truncate">{profile.handle ? `@${profile.handle}` : email}</div>
            </div>
          </div>
          <button
            onClick={() => { setOpen(false); openSettings("profile"); }}
            className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2 text-[12.5px] text-txt-secondary hover:text-txt-primary hover:bg-elevated transition-colors"
          >
            <GearSix size={15} />
            Settings
          </button>
          <button
            onClick={() => { setOpen(false); openSettings("plan"); }}
            className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2 text-[12.5px] text-txt-secondary hover:text-txt-primary hover:bg-elevated transition-colors"
          >
            <Star size={15} />
            <span className="flex-1 text-left">Plan</span>
            <PlanTag />
          </button>
          <button
            onClick={() => signOut({ redirectUrl: "/sign-in" })}
            className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2 text-[12.5px] text-txt-secondary hover:text-txt-primary hover:bg-elevated transition-colors"
          >
            <SignOut size={15} />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

// Plan state next to "Plan": Pro with its end date, Admin, or Free with an upgrade nudge.
// Uses usePlan so it agrees with the locks (admins count as Pro unless viewing as free).
function PlanTag() {
  const plan = usePlan();
  const { data } = useQuery<{ paid_until: string | null }>({ queryKey: ["billing"], enabled: false });
  if (!plan.loaded) return null;
  if (plan.pro && data?.paid_until) {
    return <span className="text-[11.5px] text-[#A9C7EC]">Pro · {new Date(data.paid_until).toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>;
  }
  if (plan.pro && plan.admin) return <span className="text-[11.5px] text-[#A9C7EC]">Admin</span>;
  if (plan.admin) return <span className="text-[11.5px] text-[#8E8E96]">Viewing as free</span>;
  return <span className="text-[11.5px] text-[#8E8E96]">Free · <span className="text-white">Upgrade</span></span>;
}

