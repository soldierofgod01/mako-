"use client";
// The one multi-choice switch: a few options in a row, with a thumb that slides
// to the picked one (motion after Arc UI's segmented control, restyled for Mako).
import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { PRESS } from "./button";
import { Tip } from "./tip";

type Size = "xs" | "sm" | "md" | "lg";
const BOX: Record<Size, string> = { xs: "h-6", sm: "h-7", md: "h-8", lg: "h-10" };
const OPT: Record<Size, string> = { xs: "px-2 text-[11px]", sm: "px-2.5 text-[12px]", md: "px-2.5 text-[13px]", lg: "px-3 text-[13px]" };

export interface SegOption<T> { v: T; label: React.ReactNode; tip?: string }

export function Segmented<T extends string | number | boolean>({ value, options, onChange, label, size = "md", pill, fill, className, optionClass }: {
  value: T; options: readonly SegOption<T>[]; onChange: (v: T) => void;
  /** What the choice is about, for screen readers. */
  label: string;
  size?: Size; pill?: boolean;
  /** Options share the full width equally. */
  fill?: boolean;
  className?: string; optionClass?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);
  const picked = options.findIndex((o) => o.v === value);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const place = () => {
      const b = el.querySelector<HTMLElement>('[aria-checked="true"]');
      const next = b ? { x: b.offsetLeft, w: b.offsetWidth } : null;
      setThumb((cur) => (cur?.x === next?.x && cur?.w === next?.w ? cur : next));
    };
    place();
    const ro = new ResizeObserver(place);
    el.querySelectorAll("button").forEach((b) => ro.observe(b));
    return () => ro.disconnect();
  }, [picked, options.length]);
  const onKey = (e: React.KeyboardEvent) => {
    const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (Math.max(0, picked) + d + options.length) % options.length;
    onChange(options[n].v);
    box.current?.querySelectorAll<HTMLElement>("button")[n]?.focus();
  };
  return (
    <div
      ref={box} role="radiogroup" aria-label={label} onKeyDown={onKey}
      className={cn("relative shrink-0 flex items-center border border-border-strong p-0.5", BOX[size], pill ? "rounded-full" : "rounded-lg", className)}
    >
      {thumb && <span
        aria-hidden
        className={cn("absolute left-0 inset-y-0.5 bg-white/[0.1] pointer-events-none motion-safe:transition-[transform,width] duration-200 ease-[cubic-bezier(.22,.8,.3,1)]", pill ? "rounded-full" : "rounded-md")}
        style={{ width: thumb.w, transform: `translateX(${thumb.x}px)` }}
      />}
      {options.map((o, i) => {
        const on = i === picked;
        const b = (
          <button
            key={String(o.v)} type="button" role="radio" aria-checked={on} tabIndex={on || (picked < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(o.v)}
            className={cn("relative h-full flex items-center justify-center gap-1.5 font-medium whitespace-nowrap", PRESS, OPT[size], fill && "flex-1", pill ? "rounded-full" : "rounded-md", on ? "text-sel" : "text-txt-muted hover:text-txt-primary", optionClass)}
          >
            {o.label}
          </button>
        );
        return o.tip ? <Tip key={String(o.v)} label={o.tip}>{b}</Tip> : b;
      })}
    </div>
  );
}
