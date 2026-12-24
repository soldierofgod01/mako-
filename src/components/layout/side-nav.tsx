"use client";
// ════════════════════════════════════════════════════════════════
// Nav rail — 64px, icon + label (Artemis-style). Mako has a handful of
// modules, so a wide sidebar was mostly empty space; the rail gives that
// width back to the chart and tables. Sits on the dark background behind
// the floating cards (Linear/Vercel pattern).
// Search opens the search window (also "/" outside a text field, or Ctrl/⌘ K).
// ════════════════════════════════════════════════════════════════
import { useEffect, useState } from "react";
import { useAppStore } from "@/stores/app-store";
import { cn } from "@/lib/utils";
import { Button, PRESS } from "@/components/ui/button";
import { Glide } from "@/components/ui/glide";
import { Tip } from "@/components/ui/tip";
import { ChartBar, MagnifyingGlass, Pulse, Question, Rows, type Icon as PhIcon } from "@phosphor-icons/react";
import { startMakoTour } from "./mako-tour";
import { CommandPalette } from "./command-palette";
import { AccountMenu } from "@/components/auth/account-menu";

const modules = [
  { id: "screener", label: "Screener", icon: Rows },
  { id: "terminal", label: "Terminal", icon: Pulse },
  { id: "analytics", label: "Analytics", icon: ChartBar },
  // Track record is hidden from the rail until the signals have a proven
  // edge; it's reachable at /?track. Grading runs in the database regardless.
];

function RailItem({ label, icon: Icon, active, onClick, tip, glide }: { label: string; icon: PhIcon; active?: boolean; onClick: () => void; tip?: string; glide?: string }) {
  return (
    <Tip label={tip} side="right">
    <button
      onClick={onClick}
      data-glide={glide}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group w-[54px] flex flex-col items-center gap-1 pt-2 pb-1.5 rounded-lg",
        PRESS,
        !active && "hover:bg-white/[0.04]"
      )}
    >
      {/* Phosphor, regular weight (Sid's pick); the tile marks the active module. */}
      <Icon size={20} weight="regular" className={cn(active ? "text-sel" : "text-txt-muted group-hover:text-txt-primary")} />
      <span className={cn("text-[11px] font-medium leading-none tracking-[-0.02em]", active ? "text-sel" : "text-txt-muted group-hover:text-txt-secondary")}>
        {label}
      </span>
    </button>
    </Tip>
  );
}

export function SideNav() {
  const { activeModule, setActiveModule } = useAppStore();
  const [finder, setFinder] = useState(false);

  // "/" opens search unless you're typing somewhere; Ctrl/⌘ K works everywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") { e.preventDefault(); setFinder((v) => !v); return; }
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      e.preventDefault();
      setFinder(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <aside className="w-16 shrink-0 flex flex-col items-center bg-transparent py-2">
      {/* Logo */}
      <a
        href="https://makoapp.xyz"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Open makoapp.xyz"
        className="h-12 w-12 flex items-center justify-center shrink-0 rounded-xl transition-colors hover:bg-white/[0.06]"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny static logo */}
        <img src="/mako-star.png" alt="Mako" width={28} height={28} className="w-7 h-7 object-contain" />
      </a>

      {/* Search */}
      <div data-tour="search" className="mt-2 mb-3">
        <RailItem label="Search" icon={MagnifyingGlass} onClick={() => setFinder(true)} tip="Coins, timeframes, indicators, settings. Press /" />
      </div>
      <span className="w-6 h-px bg-white/[0.07] mb-3" />

      {/* Modules */}
      <nav data-tour="nav" className="relative isolate flex flex-col items-center gap-1.5">
          <Glide on={activeModule} className="rounded-lg bg-white/[0.07] ring-1 ring-inset ring-white/[0.07]" />
        {modules.map((m) => (
          <RailItem key={m.id} glide={m.id} label={m.label} icon={m.icon} active={activeModule === m.id} onClick={() => setActiveModule(m.id)} />
        ))}
      </nav>

      {/* Footer: account + beta tag */}
      <div data-tour="account" className="mt-auto mb-3 flex flex-col items-center gap-2">
        {/* Replays the walkthrough */}
        <Button square pill size="lg" onClick={startMakoTour} tip="Take the tour" tipSide="right"><Question size={20} weight="regular" /></Button>
        <div className="h-8 flex items-center justify-center">
          <AccountMenu />
        </div>
      </div>
      <div className="pb-1 text-[11px] font-medium text-txt-muted">Beta</div>

      <CommandPalette open={finder} onClose={() => setFinder(false)} />
    </aside>
  );
}
