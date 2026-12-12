"use client";
// ProLock — a teaser over a Pro feature: the content (or a placeholder)
// blurred behind a small card with an Upgrade button that opens
// Settings → Plan.
import type { ReactNode } from "react";
import { LockSimple } from "@phosphor-icons/react";
import { usePrefs } from "@/lib/prefs/prefs";
import { cn } from "@/lib/utils";

export function ProBadge({ className }: { className?: string }) {
  return <span className={cn("inline-flex items-center gap-1 h-[18px] px-1.5 rounded-full bg-white/[0.08] text-[10.5px] font-semibold text-white/80 uppercase tracking-[0.05em]", className)}><LockSimple size={10} weight="bold" />Pro</span>;
}

export function UpgradeCard({ title, line, compact }: { title: string; line?: string; compact?: boolean }) {
  const openSettings = usePrefs((s) => s.openSettings);
  return (
    <div className={cn("rounded-xl border border-white/[0.1] bg-[#0B0B0E]/95 shadow-[0_8px_32px_rgba(0,0,0,0.5)] text-center", compact ? "px-4 py-3" : "px-6 py-5 max-w-[340px]")}>
      <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#9B9BA0]"><LockSimple size={12} weight="bold" />Mako Pro</div>
      <div className={cn("mt-1.5 font-semibold text-white", compact ? "text-[13.5px]" : "text-[15px]")}>{title}</div>
      {line && <div className="mt-1 text-[12.5px] text-[#9B9BA0] leading-relaxed">{line}</div>}
      <button onClick={() => openSettings("plan")} className="mt-3 h-8 px-4 rounded-lg bg-white text-black text-[12.5px] font-semibold hover:bg-white/90">Upgrade</button>
    </div>
  );
}

/**
 * Frosted glass over a Pro feature: the real content renders underneath
 * (non-interactive), a blurred dark glass sits on top, and the upgrade card
 * sits in the middle. Only put content behind it that's fine to reveal:
 * server-gated numbers should be sample data.
 */
export function ProLock({ children, title, line, compact, className }: { children: ReactNode; title: string; line?: string; compact?: boolean; className?: string }) {
  return (
    <div className={cn("relative overflow-hidden isolate", className)}>
      {/* Blur the content itself: chart canvases sit on their own layers, so a
          backdrop blur on an overlay doesn't reach them. */}
      <div aria-hidden inert className="pointer-events-none select-none h-full relative z-0" style={{ filter: "blur(14px) saturate(0.8)", transform: "translateZ(0)" }}>{children}</div>
      <div className="absolute inset-0 z-10 bg-[#020202]/45" />
      <div className="absolute inset-0 z-20 flex items-center justify-center p-4">
        <UpgradeCard title={title} line={line} compact={compact} />
      </div>
    </div>
  );
}
