"use client";
// The hover line for lightweight-charts panels, whose own line snaps to the nearest bar.
// Written straight to the element on each mouse move, so it lands in that same frame.
// Goes inside a `relative` chart box. (Tried with the system pointer hidden and a cross on the line; dropped.)
import { useEffect, useRef } from "react";

/** `plot` returns the size of the plot area, without the axes. */
export function ChartLine({ plot }: { plot: () => { w: number; h: number } | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  const area = useRef(plot);
  useEffect(() => { area.current = plot; });
  useEffect(() => {
    const me = ref.current, box = me?.parentElement;
    if (!me || !box) return;
    const move = (e: PointerEvent) => {
      const r = box.getBoundingClientRect(), x = e.clientX - r.left, p = area.current();
      const on = !!p && x >= 0 && x <= p.w && e.clientY - r.top <= p.h;
      me.style.opacity = on ? "1" : "0";
      if (on) { me.style.transform = `translateX(${x}px)`; me.style.height = `${p.h}px`; }
    };
    const leave = () => { me.style.opacity = "0"; };
    box.addEventListener("pointermove", move);
    box.addEventListener("pointerleave", leave);
    return () => { box.removeEventListener("pointermove", move); box.removeEventListener("pointerleave", leave); };
  }, []);
  return <span ref={ref} aria-hidden className="absolute left-0 top-0 z-10 w-px -ml-[0.5px] bg-white/35 pointer-events-none opacity-0" />;
}
