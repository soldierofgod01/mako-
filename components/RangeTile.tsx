"use client"
import { useState } from "react"
import { EXPIRIES, FOUR_HOUR, NOW, SPOT } from "@/components/btc-snapshot"
import { niceScale, useBox } from "@/lib/chart"

// The app's Expected Range cone (Analytics, Volatility; vol-cone.tsx) on a fixed BTC snapshot:
// 30 days of price, then the ±1σ range each Deribit expiry's at-the-money IV prices in.
const DAY = 864e5
const BAND = "#B26BFF"
const date = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })
const k = (v: number) => `${+(v / 1000).toFixed(1)}k`
const NODES = EXPIRIES.map(([t, iv]) => ({ t, days: (t - NOW) / DAY, sigma: iv / 100, label: date(t) }))
const HIST = FOUR_HOUR.c.map((c, i) => ({ t: Math.min(NOW, FOUR_HOUR.t0 + (i + 1) * FOUR_HOUR.step), c }))
const START = HIST[0].t, LAST = NODES[NODES.length - 1]
const MAIN = NODES.reduce((b, n) => (Math.abs(n.days - 30) < Math.abs(b.days - 30) ? n : b))

/** ±1σ as a log move: total variance interpolated between expiries. */
function sig(d: number) {
  const tv = (n: (typeof NODES)[number]) => n.sigma * n.sigma * (n.days / 365)
  if (d <= NODES[0].days) return Math.sqrt(tv(NODES[0]) * (d / NODES[0].days))
  const i = Math.max(1, NODES.findIndex((n) => d <= n.days + 1e-9)), a = NODES[i - 1], b = NODES[i], q = (d - a.days) / (b.days - a.days)
  return Math.sqrt(tv(a) * (1 - q) + tv(b) * q)
}
const CURVE = Array.from({ length: 91 }, (_, i) => { const d = LAST.days * Math.pow(i / 90, 1.6), s = sig(d); return { t: NOW + d * DAY, up: SPOT * Math.exp(s), lo: SPOT * Math.exp(-s) } })
const END = CURVE[90]
const YS = niceScale(Math.min(END.lo, ...HIST.map((p) => p.c)), Math.max(END.up, ...HIST.map((p) => p.c)))

export default function RangeTile() {
  const { ref, w, h, seen } = useBox<HTMLDivElement>()
  const [hx, setHx] = useState<number | null>(null)
  const L = 26, R = 50, T = 8, B = 32
  const pw = Math.max(1, w - L - R), ph = Math.max(1, h - T - B), hw = pw * 0.32
  const X = (t: number) => (t <= NOW ? L + ((t - START) / (NOW - START)) * hw : L + hw + ((t - NOW) / (LAST.t - NOW)) * (pw - hw))
  const Y = (v: number) => T + ph - ((v - YS.lo) / (YS.hi - YS.lo)) * ph
  const path = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("")
  const up = CURVE.map((p): [number, number] => [X(p.t), Y(p.up)]), lo = CURVE.map((p): [number, number] => [X(p.t), Y(p.lo)])
  const price = path(HIST.map((p): [number, number] => [X(p.t), Y(p.c)]))
  const xl: { x: number; label: string; strong?: boolean }[] = []
  const add = (t: number, label: string, strong?: boolean) => { if (!xl.some((q) => Math.abs(q.x - X(t)) < 56)) xl.push({ x: X(t), label, strong }) }
  add(NOW, "Now", true); add(LAST.t, LAST.label); add(MAIN.t, MAIN.label)
  for (const n of NODES) add(n.t, n.label)
  for (let t = NOW - 14 * DAY; t >= START; t -= 14 * DAY) add(t, date(t))
  const on = hx != null && hx > X(NOW) ? NODES.reduce((b, n) => (Math.abs(X(n.t) - hx) < Math.abs(X(b.t) - hx) ? n : b)) : MAIN
  const s = sig(on.days), a = SPOT * Math.exp(-s), b = SPOT * Math.exp(s)
  return (
    <div ref={ref} className="tool-live er" data-seen={seen || undefined} onPointerMove={(e) => setHx(e.clientX - e.currentTarget.getBoundingClientRect().left)} onPointerLeave={() => setHx(null)}>
      {w > 0 && (
        <>
          <svg width={w} height={h} role="img" aria-label="BTC expected range: options price BTC between 40.1k and 58.1k by 29 January, and 35.8k to 65k by 26 March">
            <defs>
              <linearGradient id="er-band" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor={BAND} stopOpacity="0.42" /><stop offset="1" stopColor={BAND} stopOpacity="0.12" /></linearGradient>
              <linearGradient id="er-px" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#E4E4E7" stopOpacity="0.14" /><stop offset="1" stopColor="#E4E4E7" stopOpacity="0" /></linearGradient>
            </defs>
            {YS.ticks.map((v) => <g key={v}><line x1={L} x2={L + pw} y1={Y(v)} y2={Y(v)} stroke="rgba(255,255,255,0.05)" /><text x={L + pw + 9} y={Y(v) + 4} className="ax">{k(v)}</text></g>)}
            <g className="draw late">
              <path d={`${path(up)}${path([...lo].reverse()).replace("M", "L")}Z`} fill="url(#er-band)" />
              <path d={path(up)} fill="none" stroke={BAND} strokeWidth={1.8} />
              <path d={path(lo)} fill="none" stroke={BAND} strokeWidth={1.8} />
              <line x1={X(NOW)} x2={L + pw} y1={Y(SPOT)} y2={Y(SPOT)} stroke="rgba(255,255,255,0.25)" strokeDasharray="3 4" />
              {NODES.filter((n) => n.days > 6).map((n) => [1, -1].map((d) => <circle key={`${n.t}${d}`} cx={X(n.t)} cy={Y(SPOT * Math.exp(d * sig(n.days)))} r={2.6} fill={BAND} />))}
            </g>
            <g className="draw">
              <path d={`${price}L${X(NOW)},${T + ph}L${L},${T + ph}Z`} fill="url(#er-px)" />
              <path d={price} fill="none" stroke="#E4E4E7" strokeWidth={1.8} strokeLinejoin="round" />
            </g>
            <line x1={X(NOW)} x2={X(NOW)} y1={T} y2={T + ph} stroke="rgba(255,255,255,0.22)" strokeDasharray="3 3" />
            <circle cx={X(NOW)} cy={Y(SPOT)} r={9} fill="#E4E4E7" opacity={0.16} /><circle cx={X(NOW)} cy={Y(SPOT)} r={4} fill="#F4F4F5" />
            <g className="er-late">
              <line x1={X(on.t)} x2={X(on.t)} y1={Y(b)} y2={Y(a)} stroke="rgba(255,255,255,0.35)" />
              {[a, b].map((v) => <circle key={v > SPOT ? "u" : "l"} cx={X(on.t)} cy={Y(v)} r={4.5} fill={BAND} stroke="#0a0a0d" strokeWidth={2} />)}
              <text x={X(on.t)} y={Y(b) - 12} textAnchor="middle" className="er-v">{k(b)}</text>
              <text x={X(on.t)} y={Y(a) + 22} textAnchor="middle" className="er-v">{k(a)}</text>
            </g>
            {xl.map((t) => <text key={t.label} x={t.x} y={h - 10} textAnchor={t.x - L < 24 ? "start" : L + pw - t.x < 20 ? "end" : "middle"} className="ax" style={t.strong ? { fill: "#e4e4e7" } : undefined}>{t.label}</text>)}
          </svg>
          <p className="er-read er-late"><b>±{(s * 100).toFixed(1)}%</b> by {on.label}</p>
        </>
      )}
    </div>
  )
}
