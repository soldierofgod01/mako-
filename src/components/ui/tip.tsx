"use client";
// Tooltip. Adapted from Arc UI's tooltip (MIT, see THIRD_PARTY_NOTICES.md), restyled for Mako.
// Icon buttons have no other name, so theirs opens after a short wait, and while one
// is showing the next opens at once: running along a toolbar reads like one tooltip moving.
// On anything with text it's an extra explanation, so it waits until you've stopped there.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import * as T from "@radix-ui/react-tooltip";
import { cn } from "@/lib/utils";

const DELAY = 350;
const DELAY_TEXT = 900;
const SKIP_WINDOW = 300;

let warm = false;
let openCount = 0;
let coolTimer = 0;
const listeners = new Set<() => void>();
const setWarm = (v: boolean) => { if (warm !== v) { warm = v; listeners.forEach((l) => l()); } };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const opened = () => { openCount += 1; window.clearTimeout(coolTimer); setWarm(true); };
const closed = () => {
  openCount = Math.max(0, openCount - 1);
  if (openCount) return;
  window.clearTimeout(coolTimer);
  coolTimer = window.setTimeout(() => setWarm(false), SKIP_WINDOW);
};

// A menu that closes hands focus back to its button. That isn't a request for the tooltip.
let quietUntil = 0;
export const quietFocus = () => { quietUntil = Date.now() + 80; };

export function Tip({ label, side = "bottom", children }: { label?: React.ReactNode; side?: "top" | "bottom" | "left" | "right"; children: React.ReactElement }) {
  const isWarm = useSyncExternalStore(subscribe, () => warm, () => false);
  const [open, setOpen] = useState(false);
  const [instant, setInstant] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [icon, setIcon] = useState(false);
  useLayoutEffect(() => { setIcon(!trigger.current?.textContent?.trim()); }, []);
  useEffect(() => {
    if (!open || !icon) return;
    opened();
    return closed;
  }, [open, icon]);
  return (
    <T.Provider delayDuration={DELAY} skipDelayDuration={0} disableHoverableContent>
      <T.Root open={open && !!label} delayDuration={!icon ? DELAY_TEXT : isWarm ? 0 : DELAY} onOpenChange={(v) => { if (v) setInstant(icon && warm); setOpen(v); }}>
        <T.Trigger
          ref={trigger}
          asChild
          onFocus={(e) => { if (Date.now() < quietUntil || !e.currentTarget.matches(":focus-visible")) e.preventDefault(); }}
        >
          {children}
        </T.Trigger>
        <T.Portal>
          <T.Content
            side={side}
            sideOffset={6}
            collisionPadding={8}
            className={cn("mako-tip z-[90] max-w-[280px] rounded-md border border-white/[0.12] bg-elevated-2 px-2 py-1 text-[12px] font-medium leading-[1.4] text-txt-primary shadow-lg pointer-events-none select-none", instant && "mako-tip-now")}
          >
            {label}
          </T.Content>
        </T.Portal>
      </T.Root>
    </T.Provider>
  );
}
