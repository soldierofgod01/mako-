"use client"
import { useEffect, useRef, useState } from "react"

// Numbers band under the hero screenshot. Every figure is checked against
// Mako's database / app code before it goes here (see changelog, 20–21 Dec).
// Values count up once when the band comes into view.
const STATS: { to: number; pre: string; suf: string; label: string; dec?: boolean }[] = [
  { to: 170, pre: "", suf: "+", label: "Hyperliquid perps read" },
  { to: 11000, pre: "", suf: "+", label: "Wallets tracked" },
  { to: 4, pre: "$", suf: "B+", label: "Open positions mapped", dec: true },
  { to: 50, pre: "Top ", suf: "", label: "Order books recorded 24/7" },
]

const fmt = (n: number) => Math.round(n).toLocaleString("en-US")

export default function Stats() {
  const ref = useRef<HTMLElement>(null)
  const [p, setP] = useState(1) // 1 = final values (server render, no-JS, reduced motion)

  useEffect(() => {
    const el = ref.current
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    setP(0)
    let raf = 0
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return
        io.disconnect()
        const start = performance.now()
        const DUR = 1600
        const tick = (now: number) => {
          const t = Math.min(1, (now - start) / DUR)
          setP(1 - Math.pow(1 - t, 4)) // ease out quart: fast then settles
          if (t < 1) raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
      },
      { threshold: 0.6 },
    )
    io.observe(el)
    return () => { io.disconnect(); cancelAnimationFrame(raf) }
  }, [])

  return (
    <section ref={ref} className="stats" aria-label="Mako in numbers">
      <dl className="stats-in">
        {STATS.map((s) => (
          <div key={s.label} className="stat">
            <dt className="stat-label">{s.label}</dt>
            <dd className="stat-n" aria-label={`${s.pre}${fmt(s.to)}${s.suf}`}>
              <span aria-hidden="true">{s.pre}{s.dec && p < 1 ? (s.to * p).toFixed(1) : fmt(s.to * p)}{s.suf}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
