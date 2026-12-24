"use client";
// Menus and popovers on one surface. Menu is for picking one thing from a list
// (arrow keys, type to jump); Popover is for anything with its own controls.
// The gliding highlight and open/close motion are adapted from Arc UI's
// dropdown menu (MIT, see THIRD_PARTY_NOTICES.md), restyled for Mako.
import { useEffect, useRef, useState } from "react";
import * as D from "@radix-ui/react-dropdown-menu";
import * as P from "@radix-ui/react-popover";
import { Check } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { quietFocus, Tip } from "./tip";

const SURFACE = "mako-pop z-[80] rounded-xl border border-white/[0.12] bg-popover shadow-2xl outline-none";

interface Shared {
  /** The button that opens it. */
  trigger: React.ReactElement;
  tip?: string;
  tipSide?: "top" | "bottom" | "left" | "right";
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  open?: boolean;
  onOpenChange?: (v: boolean) => void;
  className?: string;
  style?: React.CSSProperties;
}

export function Menu({ trigger, tip, tipSide, side = "bottom", align = "start", open, onOpenChange, className, style, noRefocus, children }: Shared & {
  /** Don't hand focus back to the button, so Enter goes to the chart next (drawing tools). */
  noRefocus?: boolean;
  children: React.ReactNode;
}) {
  const [hl, setHl] = useState<{ top: number; height: number; danger: boolean; glide: boolean } | null>(null);
  const pointer = useRef(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // Radix focuses the item under the pointer or keyboard, and the menu itself when the pointer leaves an item.
  const onFocus = (e: React.FocusEvent<HTMLDivElement>) => {
    const item = (e.target as HTMLElement).closest<HTMLElement>("[data-menu-row]");
    window.clearTimeout(timer.current);
    if (!item) { timer.current = window.setTimeout(() => setHl(null), pointer.current ? 70 : 0); return; }
    const glide = pointer.current;
    setHl((cur) => ({ top: item.offsetTop, height: item.offsetHeight, danger: item.dataset.danger === "1", glide: glide && cur != null }));
  };
  const btn = <D.Trigger asChild>{trigger}</D.Trigger>;
  return (
    <D.Root modal={false} open={open} onOpenChange={(v) => { if (v) setHl(null); onOpenChange?.(v); }}>
      {tip ? <Tip label={tip} side={tipSide}>{btn}</Tip> : btn}
      <D.Portal>
        <D.Content
          side={side} align={align} sideOffset={6} collisionPadding={8} loop
          onFocus={onFocus}
          onPointerMoveCapture={() => { pointer.current = true; }}
          onKeyDownCapture={() => { pointer.current = false; }}
          onCloseAutoFocus={(e) => { if (noRefocus) e.preventDefault(); else quietFocus(); }}
          style={style}
          className={cn(SURFACE, "p-1 overflow-y-auto overscroll-contain max-h-[var(--radix-dropdown-menu-content-available-height)]", className)}
        >
          <span
            aria-hidden
            className={cn("absolute inset-x-1 top-0 rounded-lg pointer-events-none", hl?.danger ? "bg-negative/10" : "bg-elevated-2")}
            style={{
              height: hl?.height ?? 0, transform: `translateY(${hl?.top ?? 0}px)`, opacity: hl ? 1 : 0,
              transition: hl?.glide ? "transform 90ms cubic-bezier(.2,.8,.2,1), height 90ms cubic-bezier(.2,.8,.2,1)" : "none",
            }}
          />
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export function MenuItem({ icon, on, danger, hint, sub, disabled, keepOpen, onSelect, children }: {
  icon?: React.ReactNode; on?: boolean; danger?: boolean; hint?: React.ReactNode; sub?: string; disabled?: boolean;
  /** Leave the menu open after picking (e.g. "click again to delete"). */
  keepOpen?: boolean; onSelect: () => void; children: React.ReactNode;
}) {
  return (
    <D.Item
      data-menu-row
      data-danger={danger ? "1" : undefined}
      disabled={disabled}
      onSelect={(e) => { if (keepOpen) e.preventDefault(); onSelect(); }}
      className={cn(
        "relative px-2.5 rounded-lg flex items-center gap-2.5 text-[13px] outline-none cursor-default select-none transition-colors active:bg-white/[0.05] data-[disabled]:text-txt-dim",
        sub ? "py-1.5" : "h-8",
        danger ? "text-negative" : on ? "text-txt-primary" : "text-txt-secondary data-[highlighted]:text-txt-primary",
      )}
    >
      {icon && <span className="w-[18px] shrink-0 flex justify-center">{icon}</span>}
      <span className="flex-1 min-w-0">
        <span className="block truncate">{children}</span>
        {sub && <span className="block text-[12px] leading-snug text-txt-muted">{sub}</span>}
      </span>
      {hint && <span className="shrink-0 text-[11px] text-txt-muted">{hint}</span>}
      {on && <Check size={14} className="shrink-0" />}
    </D.Item>
  );
}

/** A small cell for grids inside a menu (number keys and the like). Keeps the menu open. */
export function MenuCell({ on, onSelect, label, children }: { on: boolean; onSelect: () => void; label: string; children: React.ReactNode }) {
  return (
    <D.Item
      aria-label={label}
      onSelect={(e) => { e.preventDefault(); onSelect(); }}
      className={cn("relative h-6 rounded-md flex items-center justify-center text-[11px] ds-num outline-none cursor-default select-none transition-colors", on ? "bg-white/[0.16] text-txt-primary" : "text-txt-secondary data-[highlighted]:bg-elevated-2 data-[highlighted]:text-txt-primary")}
    >
      {children}
    </D.Item>
  );
}

export const MenuLabel = ({ children }: { children: React.ReactNode }) => (
  <D.Label className="relative px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-txt-muted">{children}</D.Label>
);
export const MenuSep = () => <D.Separator className="relative my-1 mx-1.5 h-px bg-border" />;

export function Popover({ trigger, tip, tipSide, side = "bottom", align = "start", offset = 6, open, onOpenChange, className, focusRef, children }: Shared & {
  /** Gap to the button. */
  offset?: number;
  /** Focused on open, without scrolling the page. */
  focusRef?: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
}) {
  const btn = <P.Trigger asChild>{trigger}</P.Trigger>;
  return (
    <P.Root open={open} onOpenChange={onOpenChange}>
      {tip ? <Tip label={tip} side={tipSide}>{btn}</Tip> : btn}
      <P.Portal>
        <P.Content
          side={side} align={align} sideOffset={offset} collisionPadding={8}
          onOpenAutoFocus={(e) => { if (focusRef?.current) { e.preventDefault(); focusRef.current.focus({ preventScroll: true }); } }}
          onCloseAutoFocus={quietFocus}
          className={cn(SURFACE, className)}
        >
          {children}
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}

/** Checkbox row for popovers (columns, indicators). */
export function CheckRow({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button" role="checkbox" aria-checked={on} onClick={onClick} data-glide-row
      className="group w-full h-9 px-2.5 rounded-lg flex items-center gap-3 text-left text-[14px] text-txt-secondary outline-none transition-colors hover:text-txt-primary hover:bg-elevated-2 focus-visible:bg-elevated-2 active:bg-white/[0.08]"
    >
      <span className={cn("w-4 h-4 shrink-0 rounded border flex items-center justify-center transition-colors", on ? "bg-sel border-sel" : "border-white/[0.22] group-hover:border-white/[0.35]")}>
        {on && <Check size={11} weight="bold" className="text-black" />}
      </span>
      {children}
    </button>
  );
}

/** Plain action row for popovers, looking like a menu item. */
export function PopRow({ icon, sub, onClick, children }: { icon?: React.ReactNode; sub?: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button" onClick={onClick} data-glide-row
      className={cn("w-full px-2.5 rounded-lg flex items-center gap-2.5 text-left text-[13px] text-txt-secondary outline-none transition-colors hover:text-txt-primary hover:bg-elevated-2 focus-visible:bg-elevated-2 active:bg-white/[0.08]", sub ? "py-1.5" : "h-8")}
    >
      {icon && <span className="w-[18px] shrink-0 flex justify-center">{icon}</span>}
      <span className="flex-1 min-w-0">
        <span className="block truncate">{children}</span>
        {sub && <span className="block text-[12px] leading-snug text-txt-muted">{sub}</span>}
      </span>
    </button>
  );
}
