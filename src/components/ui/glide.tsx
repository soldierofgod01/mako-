"use client";
// The highlight that slides to the next thing instead of blinking off and on.
//   Glide      behind the picked tab or the selected row of a list
//   GlideList  behind whatever row the pointer (or Tab) is on
// Both write styles straight to the element, so moving it never re-renders a list.
// Tabs slide with a plain transition when you pick one. In lists the highlight sits on the
// pointer's row at once and the row you left fades out: sliding after the mouse read as lag,
// a hard jump as rough. Only arrow keys slide (a spring, which keeps its speed from row to row).
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { motion, useReducedMotion, useSpring, type MotionValue } from "framer-motion";
import { cn } from "@/lib/utils";

/** The spring behind a list highlight moved with the arrow keys, search included. */
const LIST_SPRING = { stiffness: 700, damping: 48 };

let keyed = false;
/** An arrow key moved the pick. A real mouse move (reallyMoved) ends it. */
const movedByKey = () => { keyed = true; };
/** True while the arrow keys are moving the pick; the highlight slides only then. */
const slidesNow = () => keyed;

interface Spot { x: number; y: number; w: number; h: number }

function spotOf(el: HTMLElement, box: HTMLElement): Spot {
  let x = 0, y = 0;
  let n: HTMLElement | null = el;
  while (n && n !== box) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent as HTMLElement | null; }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

/** Leaves a copy of the highlight where it was, fading out, while the real one lights the new row. */
function handOver(me: HTMLElement) {
  if (me.dataset.at == null || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const old = me.cloneNode() as HTMLElement;
  me.after(old);
  const done = () => old.remove();
  const a = old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: "ease-out" });
  a.onfinish = done; a.oncancel = done;
}

/** Moves `me` over `s`; the first time (or after hiding) it appears in place rather than flying in. */
function moveTo(me: HTMLElement, s: Spot | null, slide: boolean, y?: MotionValue<number>, fade = false) {
  if (!s || !s.w) { if (fade) handOver(me); me.style.opacity = "0"; delete me.dataset.at; return; }
  const at = `${s.x},${s.y},${s.w},${s.h}`;
  if (me.dataset.at === at) return;
  const jump = !slide || me.dataset.at == null;
  if (jump && fade) handOver(me);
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
    moveTo(me, el && spotOf(el, box), slide && !(fast && (still || !slidesNow())), fast ? y : undefined, fast && slide);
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
  const go = (t: EventTarget | null) => {
    const me = ref.current, box = me?.parentElement;
    if (!me || !box) return;
    const row = (t as HTMLElement | null)?.closest?.<HTMLElement>("[data-glide-row]");
    if (row && box.contains(row)) moveTo(me, spotOf(row, box), false, undefined, true);
  };
  const hide = () => { if (ref.current) moveTo(ref.current, null, false, undefined, true); };
  return (
    <div
      {...rest} className={cn("mako-glides relative isolate", className)}
      onPointerOver={(e) => go(e.target)} onPointerLeave={hide}
      onFocus={(e) => { if ((e.target as HTMLElement).matches(":focus-visible")) go(e.target); }} onBlur={hide}
    >
      <span ref={ref} aria-hidden className={cn("absolute left-0 top-0 pointer-events-none opacity-0", bar ?? "-z-10 rounded-lg bg-white/[0.07]")} />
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
  if (e.key !== "Enter") movedByKey();
  e.preventDefault();
  return true;
}
/** Scrolling under a still pointer also fires mouse events; only a real move should change the pick. */
export const reallyMoved = (e: React.MouseEvent) => { const moved = e.movementX !== 0 || e.movementY !== 0; if (moved) keyed = false; return moved; };
