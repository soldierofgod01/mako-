"use client"
import { useEffect, useMemo, useRef, useState } from "react"
import { usePlay, useProgress } from "./usePlay"
import SNAP from "@/lib/snap-heat.json"

// Order-book heatmap replay: 3 hours of Mako's recorded Hyperliquid BTC book (20 Dec 2026,
// incl. a ~$1.1k flush), 2-minute frames on $20 rows, with the 3m candles on top. Colours,
// the "steady" filter and the percentile cut-offs are the app's (primitives.ts HeatmapPrimitive).
// When the card lands the book and the candles print left to right, then hold.

const A = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
const UP = "#1FB880", DOWN = "#EF4444"
const BOOK_STOPS: [number, number, number, number][] = [
  [0, 8, 18, 60], [0.3, 20, 70, 200], [0.55, 235, 215, 40], [0.75, 250, 140, 25], [0.95, 225, 35, 30], [1, 255, 255, 255],
]
function stopColor(v: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, v))
  let i = 0
  while (i < BOOK_STOPS.length - 2 && x > BOOK_STOPS[i + 1][0]) i++
  const [a, ar, ag, ab] = BOOK_STOPS[i], [b, br, bg, bb] = BOOK_STOPS[i + 1]
  const f = (x - a) / (b - a || 1)
  return [Math.round(ar + (br - ar) * f), Math.round(ag + (bg - ag) * f), Math.round(ab + (bb - ab) * f)]
}
function lut(): Uint8ClampedArray {
  const out = new Uint8ClampedArray(256 * 4)
  for (let i = 0; i < 256; i++) {
    const v = i === 255 ? 1 : Math.pow(i / 254, 1.7) * 0.95
    const [r, g, b] = stopColor(v)
    out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b
    out[i * 4 + 3] = Math.round(255 * Math.min(1, 0.3 + 0.7 * Math.sqrt(v)))
  }
  return out
}
const pctOf = (vals: number[], p: number) => { const v = [...vals].sort((a, b) => a - b); return v[Math.min(v.length - 1, Math.floor(v.length * p))] }

function useBook() {
  return useMemo(() => {
    const cols = SNAP.grid.split("|").map((c) => Float32Array.from(c, (ch) => { const q = A.indexOf(ch); return q <= 0 ? 0 : Math.pow(10, q / 20 + 4.3) }))
    // Steady view: each cell = median of itself and its neighbours in time (walls stand out, flashes fade).
    const med = cols.map((b, i) => {
      const a = cols[i - 1] ?? b, c = cols[i + 1] ?? b
      return Float32Array.from(b, (y, r) => { const x = a[r], z = c[r]; return x > y ? (y > z ? y : x > z ? z : x) : (x > z ? x : y > z ? z : y) })
    })
    const pool: number[] = []
    for (const c of med) for (const v of c) if (v > 0) pool.push(v)
    const lo = pctOf(pool, 0.55), hi = pctOf(pool, 0.99)
    const candles = SNAP.C.split(";").map((s) => s.split(",").map(Number) as [number, number, number, number])
    return { cols: med, lo, hi, candles }
  }, [])
}

export default function LiveHeat({ landed }: { landed?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const cv = useRef<HTMLCanvasElement>(null)
  const heatImg = useRef<HTMLCanvasElement | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const play = usePlay(landed, box)
  const p = useProgress(play, 2800)
  const B = useBook()

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const AX = 64, TB = 26, TOP = 34 // price axis, time axis, header
  const nC = B.cols.length, R = SNAP.R, step = SNAP.step, lo = SNAP.lo
  const pLo = lo, pHi = lo + R * step

  // The full heatmap once per size (Bookmap look: a dark gap between price levels).
  useEffect(() => {
    const { w, h } = size
    if (!w || !h) return
    const dpr = window.devicePixelRatio || 1
    const pw = (w - AX) * dpr, ph = (h - TB - TOP) * dpr
    const img = (heatImg.current ??= document.createElement("canvas"))
    img.width = Math.max(1, Math.round(pw)); img.height = Math.max(1, Math.round(ph))
    const g = img.getContext("2d")!
    const L = lut(), span = Math.max(B.hi - B.lo, 1e-9)
    const cw = img.width / nC, rh = img.height / R, gap = rh >= 4 ? Math.max(1, Math.round(dpr)) : 0
    for (let i = 0; i < nC; i++) {
      for (let r = 0; r < R; r++) {
        const u = B.cols[i][r]
        if (u <= B.lo) continue
        const li = (u >= B.hi ? 255 : Math.min(254, Math.floor(((u - B.lo) / span) * 254))) * 4
        g.fillStyle = `rgba(${L[li]},${L[li + 1]},${L[li + 2]},${(L[li + 3] / 255).toFixed(3)})`
        const y = img.height - (r + 1) * rh
        g.fillRect(Math.floor(i * cw), Math.floor(y + gap), Math.ceil(cw), Math.max(1, Math.ceil(rh - gap)))
      }
    }
  }, [size, B, nC, R])

  // Each frame: reveal the heatmap and candles up to the moving edge, then axes and last price.
  useEffect(() => {
    const c = cv.current, img = heatImg.current
    const { w, h } = size
    if (!c || !img || !w || !h) return
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr)
    const g = c.getContext("2d")!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, h)
    const pw = w - AX, ph = h - TB - TOP
    const e = play ? 1 - Math.pow(1 - p, 2) : 0
    const edge = pw * e
    const Y = (px: number) => TOP + ph - ((px - pLo) / (pHi - pLo)) * ph
    const mins = nC * SNAP.colMin

    if (edge > 0) g.drawImage(img, 0, 0, img.width * e, img.height, 0, TOP, edge, ph)

    // grid + price axis
    g.font = `11px "Inter Variable", Inter, sans-serif`
    g.textBaseline = "middle"
    for (let v = Math.ceil(pLo / 200) * 200; v <= pHi; v += 200) {
      const y = Y(v)
      g.fillStyle = "rgba(255,255,255,0.04)"; g.fillRect(0, Math.round(y), pw, 1)
      g.fillStyle = "#8A8A91"; g.fillText(v.toLocaleString("en-US"), pw + 10, y)
    }
    // time axis (UTC)
    g.textBaseline = "alphabetic"; g.textAlign = "center"
    for (let m = 30; m < mins; m += 30) {
      const t = new Date(SNAP.t0 + m * 60_000)
      g.fillStyle = "#6B6B72"
      g.fillText(`${String(t.getUTCHours()).padStart(2, "0")}:${String(t.getUTCMinutes()).padStart(2, "0")}`, (m / mins) * pw, h - 8)
    }
    g.textAlign = "left"

    // candles (3m) up to the edge
    const cw = (3 / mins) * pw, bw = Math.max(2, cw * 0.62)
    let lastC: number | null = null
    B.candles.forEach(([o, hi, lo2, cl], i) => {
      const x = i * cw + cw / 2
      if (x > edge) return
      const col = cl >= o ? UP : DOWN
      g.fillStyle = col
      g.fillRect(Math.round(x) - 0.5, Y(hi), 1, Math.max(1, Y(lo2) - Y(hi)))
      const yt = Y(Math.max(o, cl)), yb = Y(Math.min(o, cl))
      g.fillRect(x - bw / 2, yt, bw, Math.max(1, yb - yt))
      lastC = cl
    })
    // last price pill on the axis (app style)
    if (lastC != null) {
      const lc: number = lastC
      const y = Y(lc), up = B.candles[0][0] <= lc
      g.fillStyle = up ? UP : DOWN
      g.globalAlpha = 0.5; g.fillRect(0, Math.round(y), Math.min(edge, pw), 1); g.globalAlpha = 1
      g.beginPath(); g.roundRect(pw + 2, y - 10, AX - 6, 20, 4); g.fill()
      g.fillStyle = "#fff"; g.textBaseline = "middle"; g.font = `600 11px "Inter Variable", Inter, sans-serif`
      g.fillText(lc.toLocaleString("en-US"), pw + 9, y + 0.5)
    }
    // header
    g.textBaseline = "middle"; g.font = `600 13px "Inter Variable", Inter, sans-serif`; g.fillStyle = "#EDEDEF"
    g.fillText("BTC-PERP", 14, 17)
    g.font = `12px "Inter Variable", Inter, sans-serif`; g.fillStyle = "#8A8A91"
    g.fillText("3m · Order book heatmap · Hyperliquid", 88, 17)
  }, [size, p, play, B, nC, pLo, pHi])

  return (
    <div ref={box} className="live-heat" role="img" aria-label="Mako's order-book heatmap on BTC: three hours of recorded resting orders behind the candles, through a fast drop of about 1,100 dollars">
      <canvas ref={cv} style={{ width: size.w, height: size.h }} />
    </div>
  )
}
