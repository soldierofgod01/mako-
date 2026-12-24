"use client"
import { useEffect, useRef, useState } from "react"

// Numbers band under the hero screenshot. Every figure is checked against
// Mako's database / app code before it goes here (see changelog, 20–21 Dec).
// Values count up once when the band comes into view.
const STATS: { to: number; pre: string; suf: string; label: string; dec?: boolean; money?: boolean }[] = [
  { to: 170, pre: "", suf: "+", label: "Hyperliquid perps" },
  { to: 11000, pre: "", suf: "+", label: "wallets tracked" },
  { to: 4, pre: "$", suf: "B+", label: "in open positions mapped", money: true },
  { to: 55, pre: "", suf: "M+", label: "trades recorded in the last 30 days" },
]

const fmt = (n: number) => Math.round(n).toLocaleString("en-US")
// Every counter shares one clock and rounds down, so they all land on their
// final value on the same frame (rounding up made small ones finish early).
const shown = (s: { to: number; dec?: boolean; money?: boolean; suf: string }, p: number) => {
  if (p >= 1) return fmt(s.to) + s.suf
  const v = s.to * p
  // billions: count $0M, $100M … $900M, then $1B, $1.1B … up to the final $4B+
  if (s.money) {
    const tenths = Math.floor(v * 10)
    if (tenths < 10) return `${tenths * 100}M`
    return `${tenths % 10 ? (tenths / 10).toFixed(1) : tenths / 10}B`
  }
  return (s.dec ? (Math.floor(v * 10) / 10).toFixed(1) : Math.floor(v).toLocaleString("en-US")) + s.suf
}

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
        const DUR = 1800
        const tick = (now: number) => {
          const t = Math.max(0, Math.min(1, (now - start) / DUR)) // the first frame can predate `start`
          setP(t >= 1 ? 1 : 1 - Math.pow(1 - t, 3)) // ease out cubic, one clock for all four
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
              <span aria-hidden="true">{s.pre}{shown(s, p)}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
