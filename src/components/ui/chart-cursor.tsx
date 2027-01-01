"use client";
// The pointer over charts that have a hover line.
// The system pointer is drawn by the OS, ahead of anything a page can paint, so a line always
// trails it on a fast move. Here the system pointer is hidden and a small cross is drawn with
// the line, in the same frame, so there is nothing for the line to fall behind.
// Goes last inside a `relative` chart box. Touch keeps its normal behaviour.
import { useEffect, useRef } from "react";

/** `plot` also draws the line itself, inside the plot area it returns (for charts whose own line snaps to a bar). */
export function ChartCursor({ plot }: { plot?: () => { w: number; h: number } | null }) {
  const cross = useRef<HTMLSpanElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const area = useRef(plot);
  useEffect(() => { area.current = plot; });
  useEffect(() => {
    const me = cross.current, box = me?.parentElement;
    if (!me || !box) return;
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = box.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      box.classList.add("mako-own-cursor");
      me.style.transform = `translate(${x}px, ${y}px)`;
      me.style.opacity = "1";
      const ln = line.current, p = area.current?.();
      if (!ln) return;
      const on = !!p && x >= 0 && x <= p.w && y <= p.h;
      ln.style.opacity = on ? "1" : "0";
      if (on) { ln.style.transform = `translateX(${x}px)`; ln.style.height = `${p.h}px`; }
    };
    const leave = () => {
      box.classList.remove("mako-own-cursor");
      me.style.opacity = "0";
      if (line.current) line.current.style.opacity = "0";
    };
    box.addEventListener("pointerenter", move);
    box.addEventListener("pointermove", move);
    box.addEventListener("pointerleave", leave);
    return () => {
      leave();
      box.removeEventListener("pointerenter", move);
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerleave", leave);
    };
  }, []);
  return (
    <>
      {plot && <span ref={line} aria-hidden className="absolute left-0 top-0 z-10 w-px -ml-[0.5px] bg-white/35 pointer-events-none opacity-0" />}
      <span ref={cross} aria-hidden className="absolute left-0 top-0 z-10 pointer-events-none opacity-0">
        <span className="absolute -left-[7px] -top-[0.5px] w-[14px] h-px bg-white" />
        <span className="absolute -top-[7px] -left-[0.5px] h-[14px] w-px bg-white" />
      </span>
    </>
  );
}
