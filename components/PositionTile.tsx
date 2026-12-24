"use client"
import { useEffect, useMemo, useRef, useState } from "react"
import { POINTS } from "@/components/positioning-rows"

// The app's Positioning map: price change over 4h across, how tracked wallets lean up and down, dot size = open interest.
// When it scrolls into view the dots glide from where each coin stood 4 hours earlier.
const XM = 6.2
const PAD = { l: 14, r: 14, t: 14, b: 30 }
const GREEN = "#1fb880", RED = "#ef5350", GREY = "#8e8e96"
const tone = (p: number) => (p >= 20 ? GREEN : p <= -20 ? RED : GREY)

export default function PositionTile() {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 701, h: 312 })
  const [now, setNow] = useState(true)
  const [hover, setHover] = useState<string | null>(null)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    let t = 0
    let io: IntersectionObserver | null = null
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setNow(false)
      io = new IntersectionObserver(([e]) => {
        if (!e.isIntersecting) return
        io?.disconnect()
        t = window.setTimeout(() => setNow(true), 350)
      }, { threshold: 0.5 })
      io.observe(el)
    }
    return () => { ro.disconnect(); io?.disconnect(); clearTimeout(t) }
  }, [])

  const { w, h } = size
  const { dots, labels, X, Y } = useMemo(() => {
    const pw = w - PAD.l - PAD.r, ph = h - PAD.t - PAD.b
    const X = (v: number) => PAD.l + ((Math.max(-XM / 2, Math.min(XM, v)) + XM / 2) / (XM * 1.5)) * pw
    const Y = (p: number) => PAD.t + ((82 - Math.max(-82, Math.min(82, p))) / 164) * ph
    const small = w < 480
    const dots = POINTS.map(([coin, chg, pos, oi, was]) => ({ coin, chg, pos, x: X(chg), y: Y(pos), x0: X(0), y0: Y(was), r: (small ? 2.6 : 3.2) + (small ? 2.4 : 3.6) * Math.max(0, Math.log10(oi)) })).sort((a, b) => b.r - a.r)
    // Label the biggest and the most extreme, skipping any that would touch another label or dot.
    const taken: [number, number, number, number][] = []
    const labels: { coin: string; x: number; y: number }[] = []
    const rank = (d: (typeof dots)[number]) => d.r * 9 + Math.abs(d.pos) * 0.5 + Math.abs(d.chg) * 9
    // The three biggest always get their name, even over a minor dot.
    for (const [i, d] of [...dots.slice(0, 3), ...dots.slice(3).sort((a, b) => rank(b) - rank(a)).slice(0, 34)].entries()) {
      const lw = d.coin.length * 7.6 + 4
      for (const [x, y] of [[d.x + d.r + 4, d.y - 7], [d.x - d.r - 4 - lw, d.y - 7], [d.x - lw / 2, d.y - d.r - 16], [d.x - lw / 2, d.y + d.r + 2]].slice(i < 3 ? 2 : 0)) {
        const b: [number, number, number, number] = [x, y, x + lw, y + 14]
        if (b[0] < 4 || b[2] > w - 4 || b[1] < 4 || b[3] > h - PAD.b) continue
        if (taken.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1])) continue
        if (dots.some((o) => o !== d && (i >= 3 || o.r > 11) && o.x + o.r > b[0] && o.x - o.r < b[2] && o.y + o.r > b[1] && o.y - o.r < b[3])) continue
        taken.push(b)
        labels.push({ coin: d.coin, x: x + 2, y: y + 11 })
        break
      }
    }
    return { dots, labels, X, Y }
  }, [w, h])

  return (
    <div ref={box} className="tool-live pm" data-now={now || undefined} onPointerLeave={() => setHover(null)}>
      <svg width={w} height={h} role="img" aria-label="Positioning map: 68 Hyperliquid perps by 4 hour price change and how tracked wallets are positioned. Most, including BTC, ETH and HYPE, lean short.">
        <rect x={0} y={0} width={w} height={Y(20)} fill="rgba(31,184,128,0.045)" />
        <rect x={0} y={Y(-20)} width={w} height={h - PAD.b - Y(-20) + 4} fill="rgba(239,83,80,0.05)" />
        <line x1={X(0)} x2={X(0)} y1={4} y2={h - PAD.b + 4} stroke="rgba(255,255,255,0.12)" strokeDasharray="3 4" />
        <text x={PAD.l} y={22} className="pm-side" fill={GREEN}>Wallets long</text>
        <text x={PAD.l} y={h - PAD.b - 6} className="pm-side" fill={RED}>Wallets short</text>
        {[-2, 0, 2, 4, 6].map((v) => <text key={v} x={X(v)} y={h - 9} textAnchor="middle" className="pm-ax">{v > 0 ? `+${v}%` : v < 0 ? `−${-v}%` : "0%"}</text>)}
        {dots.map((d) => (
          <circle key={d.coin} cx={0} cy={0} r={d.r} fill={tone(d.pos)} fillOpacity={hover && hover !== d.coin ? 0.3 : Math.abs(d.pos) < 20 ? 0.55 : 0.85}
            style={{ transform: now ? `translate(${d.x}px, ${d.y}px)` : `translate(${d.x0}px, ${d.y0}px)` }} onPointerEnter={() => setHover(d.coin)} />
        ))}
        <g className="pm-lb">
          {labels.map((l) => <text key={l.coin} x={l.x} y={l.y} opacity={hover && hover !== l.coin ? 0.35 : 1}>{l.coin}</text>)}
        </g>
      </svg>
      {hover && (() => {
        const d = dots.find((o) => o.coin === hover)!
        return <div className="pm-tip" style={{ left: Math.min(d.x + d.r + 8, w - 150), top: Math.max(4, d.y - 50) }}><b>{d.coin}</b><span>{d.chg < 0 ? "−" : "+"}{Math.abs(d.chg).toFixed(1)}% in 4h</span><span style={{ color: tone(d.pos) }}>{Math.abs(d.pos) < 20 ? "Neutral" : d.pos > 0 ? "Wallets lean long" : "Wallets lean short"}</span></div>
      })()}
    </div>
  )
}
