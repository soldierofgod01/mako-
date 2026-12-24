"use client";
import { useLayoutEffect, useRef } from "react";

/** Table rows glide to their new place when the order changes. Rows need data-row={id}. */
export function useRowGlide(scroller: React.RefObject<HTMLElement | null>, order: string) {
  const tops = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) { tops.current = new Map(); return; }
    const next = new Map<string, number>();
    const rows = [...box.querySelectorAll<HTMLElement>("[data-row]")];
    for (const el of rows) next.set(el.dataset.row!, el.offsetTop);
    const prev = tops.current;
    tops.current = next;
    if (!prev.size || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const from = box.scrollTop - 60, to = box.scrollTop + box.clientHeight + 60;
    const reach = box.clientHeight;
    const seen = (y: number) => y > from && y < to;
    for (const el of rows) {
      const now = next.get(el.dataset.row!)!;
      const was = prev.get(el.dataset.row!);
      if (was == null) {
        if (seen(now)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out" });
        continue;
      }
      if (was === now || (!seen(was) && !seen(now))) continue;
      const dy = Math.max(-reach, Math.min(reach, was - now));
      // "add" stacks on a glide still running, so a second re-sort doesn't make rows jump.
      el.animate([{ transform: `translateY(${dy}px)` }, { transform: "translateY(0)" }], { duration: 380, easing: "cubic-bezier(.22,.8,.3,1)", composite: "add" });
    }
  }, [order, scroller]);
}
