"use client"
import { useEffect, useState, type RefObject } from "react"

/**
 * Counts "plays" for a live card: +1 each time the deck card lands (`landed` true), or, in the
 * phone list (`landed` undefined), each time the element scrolls into view. 0 = not yet shown.
 */
export function usePlay(landed: boolean | undefined, ref: RefObject<HTMLElement>) {
  const [play, setPlay] = useState(0)
  const [visible, setVisible] = useState(false)
  // Visible = at least half of it on screen (the deck's first card counts as "landed" before you
  // scroll to it, so landing alone isn't enough).
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setVisible(e.intersectionRatio >= 0.5), { threshold: [0, 0.5, 1] })
    io.observe(el)
    return () => io.disconnect()
  }, [ref])
  const on = visible && landed !== false
  useEffect(() => { if (on) setPlay((p) => p + 1) }, [on])
  return play
}

/** 0 → 1 over `ms` each time `play` ticks (eased by the caller). Reduced motion: jumps to 1. */
export function useProgress(play: number, ms: number) {
  const [p, setP] = useState(0)
  useEffect(() => {
    if (!play) { setP(0); return }
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setP(1); return }
    let id = 0
    const t0 = performance.now()
    const step = (t: number) => {
      const v = Math.min(1, (t - t0) / ms)
      setP(v)
      if (v < 1) id = requestAnimationFrame(step)
    }
    setP(0)
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [play, ms])
  return p
}
