"use client";
// Cards marked data-tilt lift and lean towards the cursor with a soft light on them, and
// the rest dim, so the eye stays on one chart. Idea and feel after beUI's Tilt Card
// (MIT, see THIRD_PARTY_NOTICES.md). One listener on the page and styles written
// straight to the card, so nothing re-renders.
import { useEffect } from "react";

const MAX_DEG = 5;
const LIFT_PX = 4;
const SCALE = 0.018;
/** Over a canvas the card stays nearly flat and unscaled, so the crosshair sits under the cursor. */
const CHART_EASE = 0.3;

interface Card {
  el: HTMLElement;
  // where it is / how fast / where it's going: tilt x, tilt y, lift 0..1, scale 0..1
  at: number[]; v: number[]; to: number[];
}

export function useTilt(root: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const box = root.current;
    if (!box || !window.matchMedia("(hover: hover) and (pointer: fine)").matches || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const moving = new Map<HTMLElement, Card>();
    let on: Card | null = null;
    // The card's place before it moved: measuring the tilted card would feed back into the tilt.
    let home = { left: 0, top: 0, w: 1, h: 1, scroll: 0 };
    let raf = 0, last = 0;

    const tick = (t: number) => {
      const dt = Math.min(2.5, last ? (t - last) / 16.67 : 1);
      last = t;
      for (const [el, c] of moving) {
        let still = true;
        for (let i = 0; i < 4; i++) {
          c.v[i] = (c.v[i] + (c.to[i] - c.at[i]) * 0.09 * dt) * Math.pow(0.7, dt);
          c.at[i] += c.v[i] * dt;
          if (Math.abs(c.to[i] - c.at[i]) > 0.002 || Math.abs(c.v[i]) > 0.002) still = false;
        }
        if (still && c !== on) { el.style.transform = ""; el.style.willChange = ""; moving.delete(el); continue; }
        const [x, y, lift, s] = c.at;
        el.style.transform = `perspective(1100px) translateY(${(-LIFT_PX * lift).toFixed(2)}px) rotateX(${x.toFixed(3)}deg) rotateY(${y.toFixed(3)}deg) scale(${(1 + SCALE * s).toFixed(4)})`;
      }
      const busy = [...moving.values()].some((c) => c.to.some((to, i) => Math.abs(to - c.at[i]) > 0.002 || Math.abs(c.v[i]) > 0.002));
      raf = busy ? requestAnimationFrame(tick) : 0;
      if (!raf) last = 0;
    };
    const run = () => { if (!raf) raf = requestAnimationFrame(tick); };

    const leave = () => {
      if (!on) return;
      on.to = [0, 0, 0, 0];
      delete on.el.dataset.tiltOn;
      delete box.dataset.tilting;
      on = null;
      run();
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const target = e.target as HTMLElement;
      const el = target.closest<HTMLElement>("[data-tilt]");
      if (!el || !box.contains(el) || e.buttons) { leave(); return; }
      if (on?.el !== el) {
        leave();
        const r = el.getBoundingClientRect();
        home = { left: r.left, top: r.top, w: r.width, h: r.height, scroll: box.scrollTop };
        on = moving.get(el) ?? { el, at: [0, 0, 0, 0], v: [0, 0, 0, 0], to: [0, 0, 0, 0] };
        moving.set(el, on);
        el.style.willChange = "transform";
        el.dataset.tiltOn = "";
        box.dataset.tilting = "";
      }
      const px = Math.max(0, Math.min(1, (e.clientX - home.left) / home.w));
      const py = Math.max(0, Math.min(1, (e.clientY - home.top + box.scrollTop - home.scroll) / home.h));
      const chart = target.tagName === "CANVAS";
      // The same angle moves a wide card's edges much further, so wide cards lean less.
      const deg = Math.min(MAX_DEG, (MAX_DEG * 440) / home.w) * (chart ? CHART_EASE : 1);
      on.to = [(0.5 - py) * 2 * deg, (px - 0.5) * 2 * deg, 1, chart ? 0 : 1];
      el.style.setProperty("--tilt-x", `${(px * 100).toFixed(1)}%`);
      el.style.setProperty("--tilt-y", `${(py * 100).toFixed(1)}%`);
      run();
    };
    box.addEventListener("pointermove", move, { passive: true });
    box.addEventListener("pointerleave", leave);
    return () => {
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerleave", leave);
      cancelAnimationFrame(raf);
      for (const el of moving.keys()) { el.style.transform = ""; el.style.willChange = ""; delete el.dataset.tiltOn; }
      delete box.dataset.tilting;
    };
  }, [root]);
}
