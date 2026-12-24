"use client";
// Pro locks. The real view renders blurred underneath (non-interactive) and
// the prompt sits straight on the glass: no card, one line on what this is,
// one button with the price. Ice-blue glow from the Bias card behind it.
import type { ReactNode } from "react";
import { LockSimple } from "@phosphor-icons/react";
import { usePrefs } from "@/lib/prefs/prefs";
import { usePlan } from "@/lib/billing/use-plan";
import { cn } from "@/lib/utils";
import { PRESS } from "@/components/ui/button";

/** Tiny lock glyph for locked tabs and toggles. */
export function ProBadge({ className }: { className?: string }) {
  return <LockSimple size={11} weight="bold" className={cn("inline-block text-white/45", className)} aria-label="Pro" />;
}

export function UpgradePrompt({ title, line, compact }: { title: string; line?: string; compact?: boolean }) {
  const openSettings = usePrefs((s) => s.openSettings);
  const { monthPrice } = usePlan();
  return (
    <div className={cn("relative flex flex-col items-center text-center", compact ? "max-w-[260px]" : "max-w-[380px]")}>
      {/* Rounded-rectangle glow (was a radial oval) + a crisp border with a lighter top edge
          and a drop shadow, so it sits raised above the blurred view */}
      <div aria-hidden className={cn("pointer-events-none absolute rounded-[28px]", compact ? "-inset-x-6 -inset-y-5" : "-inset-x-9 -inset-y-7")} style={{ background: "rgba(169,199,236,0.11)", filter: "blur(22px)" }} />
      <div
        aria-hidden
        className={cn("pointer-events-none absolute border border-[#A9C7EC]/[0.16]", compact ? "-inset-x-6 -inset-y-5 rounded-[22px]" : "-inset-x-9 -inset-y-7 rounded-[28px]")}
        style={{ background: "linear-gradient(180deg, rgba(169,199,236,0.05), rgba(169,199,236,0) 60%)", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.10), 0 18px 40px -12px rgba(0,0,0,0.7)" }}
      />
      <div className={cn("relative font-semibold text-white tracking-[-0.01em]", compact ? "text-[15px]" : "text-[20px]")}>{title}</div>
      {line && <div className={cn("relative mt-1.5 text-txt-secondary leading-relaxed", compact ? "text-[13px]" : "text-[14px]")}>{line}</div>}
      <button
        onClick={() => openSettings("plan")}
        className={cn("relative mt-4 rounded-full bg-white text-black font-semibold hover:bg-white/90", PRESS, compact ? "h-8 px-4 text-[13px]" : "h-9 px-5 text-[13px]")}
      >
        Get Pro{monthPrice != null ? ` · $${monthPrice}/mo` : ""}
      </button>
    </div>
  );
}

/**
 * Blurs the content itself (chart canvases sit on their own layers, so an
 * overlay backdrop blur doesn't reach them) and puts the prompt on top.
 * Only put content behind it that's fine to reveal: server-gated numbers
 * should be sample data.
 */
export function ProLock({ children, title, line, compact, className, sticky }: { children: ReactNode; title: string; line?: string; compact?: boolean; className?: string;
  /** Keep the prompt centred in the visible area while a tall locked view scrolls (Analytics). */
  sticky?: boolean }) {
  return (
    // overflow-clip (not hidden): hidden would make this the scroll container and break the sticky prompt
    <div className={cn("relative overflow-clip isolate", className)}>
      <div aria-hidden inert className="pointer-events-none select-none h-full relative z-0" style={{ filter: "blur(14px) saturate(0.8)", transform: "translateZ(0)" }}>{children}</div>
      <div className="absolute inset-0 z-10 bg-[#020202]/50" />
      {sticky ? (
        <div className="absolute inset-0 z-20 pointer-events-none">
          {/* sticks at the middle of the scroll viewport; stays inside the locked area at the ends */}
          <div className="sticky top-1/2 flex justify-center p-4 pointer-events-auto" style={{ transform: "translateY(-50%)" }}>
            <UpgradePrompt title={title} line={line} compact={compact} />
          </div>
        </div>
      ) : (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4">
          <UpgradePrompt title={title} line={line} compact={compact} />
        </div>
      )}
    </div>
  );
}
