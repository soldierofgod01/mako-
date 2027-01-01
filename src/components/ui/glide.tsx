"use client";
// The highlight that slides to the next thing instead of blinking off and on.
//   Glide      behind the picked tab or the selected row of a list
//   GlideList  behind whatever row the pointer (or Tab) is on
// Both write styles straight to the element, so moving it never re-renders a list.
// Tabs slide with a plain transition. Lists use a spring, which keeps its speed from row to row;
// a transition restarts at every row and feels stepped.
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { motion, useReducedMotion, useSpring, type MotionValue } from "framer-motion";
import { cn } from "@/lib/utils";

/** Behind every list highlight, search included. Critically damped and tight: 700/48 trailed the mouse,
 *  no slide at all (with or without a fade) felt jumpy. */
const LIST_SPRING = { stiffness: 2500, damping: 100 };

interface Spot { x: number; y: number; w: number; h: number }

function spotOf(el: HTMLElement, box: HTMLElement): Spot {
  let x = 0, y = 0;
  let n: HTMLElement | null = el;
  while (n && n !== box) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent as HTMLElement | null; }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

/** Moves `me` over `s`; the first time (or after hiding) it appears in place rather than flying in. */
function moveTo(me: HTMLElement, s: Spot | null, slide: boolean, y?: MotionValue<number>) {
  if (!s || !s.w) { me.style.opacity = "0"; delete me.dataset.at; return; }
  const at = `${s.x},${s.y},${s.w},${s.h}`;
  if (me.dataset.at === at) return;
  const jump = !slide || me.dataset.at == null;
  me.dataset.at = at;
  if (y) {
    if (jump) y.jump(s.y); else y.set(s.y);
    me.style.left = `${s.x}px`;
    me.style.width = `${s.w}px`;
    me.style.height = `${s.h}px`;
    me.style.opacity = "1";
    return;
  }
  if (jump) me.style.transition = "none";
  me.style.transform = `translate(${s.x}px, ${s.y}px)`;
  me.style.width = `${s.w}px`;
  me.style.height = `${s.h}px`;
  me.style.opacity = "1";
  if (jump) { void me.offsetWidth; me.style.transition = ""; }
}

/**
 * Goes first inside a `relative isolate` box. The highlighted child has data-glide={id}.
 * `fast` is for lists you run through; the default suits tabs.
 */
export function Glide({ on, fast, className }: { on: string | number | null | undefined; fast?: boolean; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const still = !!useReducedMotion();
  const y = useSpring(0, LIST_SPRING);
  const id = on == null ? null : String(on);
  const latest = useRef(id);
  const place = useCallback((slide: boolean) => {
    const me = ref.current, box = me?.parentElement;
    if (!me || !box) return;
    const el = latest.current == null ? null : box.querySelector<HTMLElement>(`[data-glide="${CSS.escape(latest.current)}"]`);
    moveTo(me, el && spotOf(el, box), slide && !(fast && still), fast ? y : undefined);
  }, [fast, still, y]);
  // Every render: a filtered list can move the row without changing which one it is.
  useLayoutEffect(() => { latest.current = id; place(true); });
  useEffect(() => {
    const box = ref.current?.parentElement;
    if (!box) return;
    // Resizing (window, late fonts, a badge loading) snaps; only picks slide.
    const ro = new ResizeObserver(() => place(false));
    ro.observe(box);
    for (const el of box.querySelectorAll("[data-glide]")) ro.observe(el);
    return () => ro.disconnect();
  }, [place]);
  if (fast) return <motion.span ref={ref} aria-hidden style={{ y }} className={cn("absolute left-0 top-0 -z-10 pointer-events-none opacity-0", className)} />;
  return <span ref={ref} aria-hidden className={cn("mako-glide absolute left-0 top-0 -z-10 pointer-events-none opacity-0", className)} />;
}

/**
 * Rows inside carry data-glide-row; their own hover background is switched off.
 * `bar` restyles the highlight (a table lays it over its opaque cells instead of behind them).
 */
export function GlideList({ className, bar, children, ...rest }: React.HTMLAttributes<HTMLDivElement> & { bar?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const still = !!useReducedMotion();
  const y = useSpring(0, LIST_SPRING);
  // While scrolling, rows pass under a still pointer: snap to them, or the bar trails behind.
  const scrolled = useRef(0);
  useEffect(() => {
    const onScroll = (e: Event) => { if (ref.current && (e.target as Node).contains(ref.current)) scrolled.current = Date.now(); };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, []);
  const go = (t: EventTarget | null) => {
    const me = ref.current, box = me?.parentElement;
    if (!me || !box) return;
    const row = (t as HTMLElement | null)?.closest?.<HTMLElement>("[data-glide-row]");
    if (row && box.contains(row)) moveTo(me, spotOf(row, box), !still && Date.now() - scrolled.current > 150, y);
  };
  const hide = () => { if (ref.current) moveTo(ref.current, null, false, y); };
  return (
    <div
      {...rest} className={cn("mako-glides relative isolate", className)}
      onPointerOver={(e) => go(e.target)} onPointerLeave={hide}
      onFocus={(e) => { if ((e.target as HTMLElement).matches(":focus-visible")) go(e.target); }} onBlur={hide}
    >
      <motion.span ref={ref} aria-hidden style={{ y }} className={cn("absolute left-0 top-0 pointer-events-none opacity-0", bar ?? "-z-10 rounded-lg bg-white/[0.07]")} />
      {children}
    </div>
  );
}

/** Arrow keys for a list under a search box: up and down move, Enter runs. Returns true if it used the key. */
export function listKeys(e: React.KeyboardEvent, at: number, n: number, move: (i: number) => void, run: () => void): boolean {
  if (e.nativeEvent.isComposing || !n) return false;
  if (e.key === "ArrowDown") move((at + 1) % n);
  else if (e.key === "ArrowUp") move((at - 1 + n) % n);
  else if (e.key === "Enter") run();
  else return false;
  e.preventDefault();
  return true;
}
/** Scrolling under a still pointer also fires mouse events; only a real move should change the pick. */
export const reallyMoved = (e: React.MouseEvent) => e.movementX !== 0 || e.movementY !== 0;
