"use client"
import { useEffect, useRef, useState } from "react"

/** Size of a box, and whether it has been scrolled into view yet (draw-ins play once). */
export function useBox<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [box, setBox] = useState({ w: 0, h: 0 })
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect() } }, { threshold: 0.45 })
    io.observe(el)
    return () => { ro.disconnect(); io.disconnect() }
  }, [])
  return { ref, ...box, seen }
}

/** The app's axis scale: round steps with a little room at both ends. */
export function niceScale(lo: number, hi: number, n = 4) {
  const raw = (hi - lo || Math.abs(hi) || 1) / n
  const p = Math.pow(10, Math.floor(Math.log10(raw)))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= raw) ?? raw
  let a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step
  if (lo - a < step * 0.12) a -= step
  if (b - hi < step * 0.12) b += step
  const ticks: number[] = []
  for (let v = a; v <= b + step * 1e-6; v += step) ticks.push(+v.toFixed(10))
  return { lo: a, hi: b, ticks }
}
