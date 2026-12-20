"use client"
import { useEffect, useMemo, useRef, useState } from "react"
import { usePlay, useProgress } from "./usePlay"
import SNAP from "@/lib/snap-heat.json"

// Order-book heatmap replay: Mako's recorded Hyperliquid BTC book, 18 Dec 12:00 → 20 Dec 2026 UTC
// (15-minute frames on $50 levels: fine book near price, coarse book beyond it), with 15m candles:
// the 43.8k low, the rally to 47.4k and the flush. Drawn in the app's liquidation-heatmap colours.
// The image is drawn smoothed, and on landing it sweeps in with a soft leading edge as the
// candles print, then holds.

const UP = "#1FB880", DOWN = "#EF4444", BG = "7,7,9"
const FONT = `"Inter Variable", Inter, sans-serif`
const L = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
// The app's liquidation-heatmap palette (primitives.ts LIQ_STOPS): purple → violet → teal → yellow → white
const BOOK_STOPS: [number, number, number, number][] = [
  [0, 45, 12, 80], [0.3, 110, 40, 170], [0.55, 40, 170, 190], [0.8, 245, 225, 50], [1, 255, 255, 240],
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
    const v = i === 255 ? 1 : Math.pow(i / 254, 1.6) * 0.95
    const [r, g, b] = stopColor(v)
    out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b
    out[i * 4 + 3] = Math.round(255 * Math.min(1, 0.25 + 0.75 * Math.sqrt(v)))
  }
  return out
}
const pctOf = (vals: number[], p: number) => { const v = [...vals].sort((a, b) => a - b); return v[Math.min(v.length - 1, Math.floor(v.length * p))] }

/** Decode the run-length rows ('.' = empty, letters = log size, digits = repeat count) and build the image once. */
function useBook() {
  return useMemo(() => {
    const { R, cols } = SNAP
    const grid = Array.from({ length: cols }, () => new Float32Array(R))
    SNAP.rows.split("|").forEach((row, r) => {
      let i = 0
      for (const [, ch, n] of row.matchAll(/([.a-zA-Z])(\d*)/g)) {
        const cnt = n ? +n : 1
        const q = ch === "." ? 0 : L.indexOf(ch) + 1
        const u = q ? Math.pow(10, q / SNAP.qk + SNAP.off) : 0
        for (let k = 0; k < cnt; k++) grid[i++][r] = u
      }
    })
    // steady view (as the app): each cell = median of itself and its neighbours in time
    const med = grid.map((b, i) => {
      const a = grid[i - 1] ?? b, c = grid[i + 1] ?? b
      return Float32Array.from(b, (y, r) => { const x = a[r], z = c[r]; return x > y ? (y > z ? y : x > z ? z : x) : (x > z ? x : y > z ? z : y) })
    })
    const pool: number[] = []
    for (const c of med) for (const v of c) if (v > 0) pool.push(v)
    // log scale between the cut-offs: book sizes are heavy-tailed, so a linear scale leaves the
    // field dark and burns the levels next to price white
    const lo = Math.log(pctOf(pool, 0.12)), hi = Math.log(pctOf(pool, 0.996)), span = Math.max(hi - lo, 1e-9)
    // one small image: cols × R, row 0 = highest price
    const img = typeof document !== "undefined" ? document.createElement("canvas") : null
    if (img) {
      img.width = cols; img.height = R
      const g = img.getContext("2d")!
      const data = g.createImageData(cols, R), px = data.data, T = lut()
      med.forEach((col, i) => {
        for (let r = 0; r < R; r++) {
          if (!(col[r] > 0)) continue
          const u = Math.log(col[r])
          if (u <= lo) continue
          const li = (u >= hi ? 255 : Math.min(254, Math.floor(((u - lo) / span) * 254))) * 4
          const o = ((R - 1 - r) * cols + i) * 4
          px[o] = T[li]; px[o + 1] = T[li + 1]; px[o + 2] = T[li + 2]; px[o + 3] = T[li + 3]
        }
      })
      g.putImageData(data, 0, 0)
    }
    const candles = SNAP.C.split(";").map((s) => s.split(",").map(Number) as [number, number, number, number]).slice(0, cols)
    return { img, candles }
  }, [])
}

export default function LiveHeat({ landed }: { landed?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const cv = useRef<HTMLCanvasElement>(null)
  const softRef = useRef<HTMLCanvasElement | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const play = usePlay(landed, box)
  const p = useProgress(play, 5600)
  const B = useBook()

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const c = cv.current, img = B.img
    const { w, h } = size
    if (!c || !img || !w || !h) return
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr)
    const g = c.getContext("2d")!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, h)
    const AX = 66, TB = 26, TOP = 36
    const pw = w - AX, ph = h - TB - TOP
    const cols = SNAP.cols, pLo = SNAP.lo, pHi = SNAP.lo + SNAP.R * SNAP.step
    const Y = (v: number) => TOP + ph - ((v - pLo) / (pHi - pLo)) * ph
    const e = play ? (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2) : 0
    const shown = cols * e, edge = (shown / cols) * pw
    const cw = pw / cols

    // grid + axes
    g.font = `11px ${FONT}`; g.textBaseline = "middle"
    for (let v = Math.ceil(pLo / 500) * 500; v <= pHi; v += 500) {
      const y = Math.round(Y(v)) + 0.5
      g.fillStyle = "rgba(255,255,255,0.035)"; g.fillRect(0, y, pw, 1)
      g.fillStyle = "#8A8A91"; g.fillText(v.toLocaleString("en-US"), pw + 10, y)
    }
    g.textBaseline = "alphabetic"; g.textAlign = "center"; g.fillStyle = "#6B6B72"
    for (let m = 0; m < cols; m++) {
      const t = new Date(SNAP.t0 + m * SNAP.barMin * 60_000)
      if (t.getUTCMinutes() === 0 && t.getUTCHours() % 12 === 0 && (m + 0.5) * cw > 30 && (m + 0.5) * cw < pw - 30) {
        g.fillStyle = t.getUTCHours() === 0 ? "#9B9BA0" : "#6B6B72"
        g.fillText(t.getUTCHours() === 0 ? t.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }) : "12:00", (m + 0.5) * cw, h - 8)
      }
    }
    g.textAlign = "left"

    // heatmap, smoothed, up to the edge, with a soft leading edge
    if (edge > 0) {
      g.save()
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"
      g.beginPath(); g.rect(0, TOP, edge, ph); g.clip()
      // one smooth field, like the liquidation heatmap
      // upsample 4× and blur once (cached), so cells melt into a field like the liquidation heatmap
      let soft = softRef.current
      if (!soft) {
        soft = softRef.current = document.createElement("canvas")
        soft.width = cols * 4; soft.height = SNAP.R * 4
        const sg = soft.getContext("2d")!
        sg.imageSmoothingEnabled = true; sg.imageSmoothingQuality = "high"
        sg.filter = "blur(4.5px)"
        sg.drawImage(img, 0, 0, cols, SNAP.R, 0, 0, soft.width, soft.height)
      }
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"
      g.drawImage(soft, 0, 0, soft.width, soft.height, 0, TOP, pw, ph)
      const fade = Math.min(60, edge)
      const grad = g.createLinearGradient(edge - fade, 0, edge, 0)
      grad.addColorStop(0, `rgba(${BG},0)`); grad.addColorStop(1, `rgba(${BG},${e < 1 ? 0.9 : 0})`)
      g.fillStyle = grad; g.fillRect(edge - fade, TOP, fade, ph)
      g.restore()
    }

    // 1m candles, the one at the edge grows in
    const full = Math.floor(shown), frac = shown - full
    const bw = Math.max(1.4, cw * 0.62)
    let lastC: number | null = null
    for (let i = 0; i <= Math.min(cols - 1, full); i++) {
      const [o, hi, lo, cl] = B.candles[i]
      const f = i === full ? frac : 1
      if (f <= 0) continue
      const c2 = o + (cl - o) * f, h2 = Math.max(o, c2) + (hi - Math.max(o, cl)) * f, l2 = Math.min(o, c2) - (Math.min(o, cl) - lo) * f
      const x = (i + 0.5) * cw
      g.fillStyle = c2 >= o ? UP : DOWN
      g.fillRect(Math.round(x) - 0.5, Y(h2), 1, Math.max(1, Y(l2) - Y(h2)))
      const yt = Y(Math.max(o, c2)), yb = Y(Math.min(o, c2))
      g.fillRect(x - bw / 2, yt, bw, Math.max(1, yb - yt))
      lastC = c2
    }
    if (lastC != null) {
      const lc = lastC as number, y = Y(lc), up = lc >= B.candles[0][0]
      g.fillStyle = up ? UP : DOWN
      g.globalAlpha = 0.45; g.fillRect(0, Math.round(y), Math.min(edge, pw), 1); g.globalAlpha = 1
      g.beginPath(); g.roundRect(pw + 2, y - 9, AX - 6, 18, 4); g.fill()
      g.fillStyle = "#fff"; g.textBaseline = "middle"; g.font = `600 11px ${FONT}`
      g.fillText(Math.round(lc).toLocaleString("en-US"), pw + 8, y + 0.5)
    }
    // header
    g.textBaseline = "middle"; g.font = `600 13px ${FONT}`; g.fillStyle = "#EDEDEF"
    g.fillText("BTC-PERP", 14, 18)
    g.font = `12.5px ${FONT}`; g.fillStyle = "#8A8A91"
    g.fillText("Hyperliquid · 15m · Order book heatmap", 90, 18)
  }, [size, p, play, B])

  return (
    <div ref={box} className="live-heat" role="img" aria-label="Mako's order-book heatmap on BTC: about three and a half hours of recorded resting orders behind 1-minute candles, through a fast drop of about 1,100 dollars">
      <canvas ref={cv} style={{ width: size.w, height: size.h }} />
    </div>
  )
}
