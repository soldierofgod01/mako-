"use client";
// The one button. Hover, pressed, focus, open and disabled states live here,
// so every button in the Terminal answers the same way.
import { forwardRef } from "react";
import { cn } from "@/lib/utils";
import { Tip } from "./tip";

type Variant = "ghost" | "soft" | "outline" | "primary" | "danger";
type Size = "xs" | "sm" | "md" | "lg";

/** Toolbar buttons that stand on their own (the Terminal's top bar): always a visible button, filled when on. */
const OUTLINE = {
  off: "border border-white/[0.1] text-txt-secondary hover:text-txt-primary hover:bg-elevated hover:border-white/[0.16] active:bg-elevated-2",
  // The same look as "soft" (coin picker, Setups), so an open panel's button matches its neighbours.
  on: "border border-white/[0.1] bg-elevated text-txt-primary hover:bg-elevated-2 hover:border-white/[0.16] active:bg-white/[0.12]",
};
const VARIANT: Record<Variant, string> = {
  ghost: "text-txt-secondary hover:text-txt-primary hover:bg-elevated active:bg-elevated-2",
  soft: "bg-elevated border border-white/[0.1] text-txt-primary hover:bg-elevated-2 hover:border-white/[0.16] active:bg-white/[0.12]",
  outline: OUTLINE.off,
  primary: "bg-white text-black hover:bg-white/90 active:bg-white/80",
  danger: "text-txt-secondary hover:text-negative hover:bg-elevated active:bg-negative/15",
};
const ON = "bg-elevated-2 text-sel hover:bg-white/[0.1]";
const PAD: Record<Size, string> = { xs: "h-6 px-1.5 text-[12px]", sm: "h-7 px-2.5 text-[12px]", md: "h-8 px-2.5 text-[13px]", lg: "h-9 px-3.5 text-[13px]" };
const SQUARE: Record<Size, string> = { xs: "h-6 w-6", sm: "h-7 w-7", md: "h-8 w-8", lg: "h-9 w-9" };

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** Icon-only: a square button. Give it a `tip`, which also names it for screen readers. */
  square?: boolean;
  /** Fully rounded. For filters (Screener presets, map chips) and a call to action on its own; other controls keep the 8px corner that matches the 12px panels. */
  pill?: boolean;
  /** Selected / switched on. Omit for buttons that have no on state. */
  on?: boolean;
  /** Inside a box with <Glide>: its id there. The sliding highlight marks it, so it has no "on" background of its own. */
  glide?: string;
  tip?: string;
  tipSide?: "top" | "bottom" | "left" | "right";
}

/** Press and focus feedback, for the few buttons with a layout of their own. */
export const PRESS =
  "select-none transition-[color,background-color,border-color,opacity,transform] duration-150 active:scale-[0.96] [&[aria-haspopup]]:active:scale-100 motion-reduce:transform-none focus-visible:outline-2 focus-visible:outline-white/70 focus-visible:-outline-offset-2 outline-none";

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "ghost", size = "md", square, pill, on, glide, tip, tipSide, className, type = "button", ...rest }, ref,
) {
  const b = (
    <button
      ref={ref}
      type={type}
      aria-label={square ? tip : undefined}
      aria-pressed={on === undefined || rest["aria-haspopup"] ? undefined : on}
      className={cn(
        "shrink-0 flex items-center justify-center gap-1.5 font-medium whitespace-nowrap disabled:opacity-40 disabled:pointer-events-none",
        PRESS, square ? SQUARE[size] : PAD[size], pill ? "rounded-full" : "rounded-lg", on ? (glide != null ? "text-sel" : variant === "outline" ? OUTLINE.on : ON) : VARIANT[variant], className,
      )}
      data-glide={glide}
      {...rest}
    />
  );
  return tip ? <Tip label={tip} side={tipSide}>{b}</Tip> : b;
});
