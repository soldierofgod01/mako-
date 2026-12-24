"use client"
import { useEffect, useRef } from "react"

const MAX = 4.5 // degrees at the card's edge

/**
 * A card with depth. It leans back and settles flat the first time it scrolls into view, then turns towards the
 * cursor, with the title floating above the chart. Mouse only for the turning; none of it with reduced motion.
 */
export default function Tilt({ className, children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    let io: IntersectionObserver | null = null
    // Only cards still below the screen start leaning, so nothing on screen ever jumps.
    if (el.getBoundingClientRect().top > innerHeight * 0.9) {
      el.dataset.lean = ""
      io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { delete el.dataset.lean; io?.disconnect() } }, { threshold: 0.25 })
      io.observe(el)
    }
    if (!matchMedia("(hover: hover) and (pointer: fine)").matches) return () => io?.disconnect()

    let raf = 0, x = 0, y = 0, tx = 0, ty = 0, held = false
    const step = () => {
      x += (tx - x) * 0.14
      y += (ty - y) * 0.14
      const done = Math.abs(tx - x) < 0.01 && Math.abs(ty - y) < 0.01
      if (done) { x = tx; y = ty }
      el.style.setProperty("--ry", `${x.toFixed(2)}deg`)
      el.style.setProperty("--rx", `${y.toFixed(2)}deg`)
      raf = done ? 0 : requestAnimationFrame(step)
    }
    const go = () => { if (!raf) raf = requestAnimationFrame(step) }
    const move = (e: PointerEvent) => {
      if (held || e.pointerType !== "mouse") return
      // The outer box never turns, so the reading stays steady while the card does.
      const r = el.getBoundingClientRect()
      tx = ((e.clientX - r.left) / r.width - 0.5) * 2 * MAX
      ty = -((e.clientY - r.top) / r.height - 0.5) * 2 * MAX
      go()
    }
    const leave = () => { if (!held) { tx = ty = 0; go() } }
    // Dragging the 3D surface turns the surface, not the card.
    const down = () => { held = true }
    const up = () => { if (held) { held = false; if (!el.matches(":hover")) leave() } }
    el.addEventListener("pointermove", move)
    el.addEventListener("pointerleave", leave)
    el.addEventListener("pointerdown", down)
    addEventListener("pointerup", up)
    addEventListener("pointercancel", up)
    return () => {
      io?.disconnect(); cancelAnimationFrame(raf)
      el.removeEventListener("pointermove", move); el.removeEventListener("pointerleave", leave); el.removeEventListener("pointerdown", down)
      removeEventListener("pointerup", up); removeEventListener("pointercancel", up)
    }
  }, [])

  return <article ref={ref} className={className}>{children}</article>
}
