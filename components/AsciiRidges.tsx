"use client"
import { useEffect, useRef } from "react"

// Footer landscape in characters. Each ridge is a real price line: 20 days of 4h closes from
// Hyperliquid (4 to 24 Dec 2026), scaled 0–99 per coin. A fixed snapshot, so nothing here loads live.
// Back to front. Motion: ridges rise once when first seen, then light rolls slowly across them;
// characters near the cursor thicken. Reduced motion: one still frame.
const PRICES = {
  ETH: "9 14 36 39 40 51 56 49 62 69 66 64 57 53 52 53 59 43 50 48 46 52 53 82 71 76 66 67 64 58 63 55 55 50 59 52 53 56 58 59 61 63 60 58 63 71 64 67 65 63 63 68 57 59 55 33 32 26 34 33 41 32 40 37 30 9 22 25 38 41 51 61 69 51 48 49 52 72 73 79 93 99 95 95 88 95 89 90 91 85 92 87 75 81 72 67 65 69 76 57 62 65 67 89 79 83 80 73 78 82 83 91 97",
  ZEC: "65 65 65 63 61 65 70 63 58 58 57 52 39 41 49 47 47 39 47 49 45 49 48 51 42 56 58 58 57 47 50 43 41 32 35 31 29 34 37 41 42 39 36 33 35 38 35 37 38 35 32 34 32 28 26 10 9 8 8 4 10 6 9 6 5 1 10 16 16 18 19 17 22 17 14 14 12 17 19 22 24 24 22 19 22 24 19 20 21 21 22 20 17 16 14 8 6 3 6 0 5 4 17 53 35 32 33 27 34 33 30 37 42",
  XRP: "20 24 28 32 32 59 55 51 58 68 77 76 68 66 67 70 77 65 74 68 67 75 74 99 82 91 87 89 81 75 74 61 60 56 61 52 49 56 59 59 62 66 62 58 62 71 62 63 69 65 64 63 57 55 50 31 28 23 34 29 36 27 30 31 23 9 19 20 30 40 50 51 61 45 49 43 43 49 54 52 71 76 77 75 69 72 63 64 64 61 67 59 48 52 43 34 35 38 40 28 29 30 31 60 45 56 48 45 52 56 60 69 68",
  BTC: "10 9 21 19 30 46 49 46 55 62 59 59 60 57 53 59 62 46 60 56 57 67 70 92 85 91 74 69 67 55 58 52 49 45 52 49 49 52 58 58 60 65 61 60 63 71 60 62 63 59 57 56 52 53 50 38 32 21 34 31 36 22 28 26 19 6 17 20 32 33 39 36 40 29 27 28 25 34 39 39 52 55 55 55 52 53 47 48 47 46 51 46 37 41 32 32 28 31 40 30 33 37 35 64 53 58 55 49 54 53 55 62 66",
  HYPE: "21 17 33 30 39 39 46 44 38 42 33 22 10 9 15 18 26 9 22 20 20 30 36 56 44 59 49 49 53 44 31 27 20 14 18 12 16 24 20 26 27 27 21 20 27 41 31 36 38 37 33 39 41 42 43 33 30 22 33 35 59 41 50 56 55 37 50 53 75 68 70 69 64 45 47 50 53 65 66 75 75 72 73 71 74 76 73 72 75 70 78 81 80 78 75 77 64 65 66 56 71 63 68 91 73 78 74 75 91 88 89 95 99",
}
// top = where the coin's low sits, amp = how tall its range is (both in heights of the canvas)
const RIDGES = [
  { p: PRICES.ETH, top: 0.4, amp: 0.36, c: "#5aa2f2" },
  { p: PRICES.ZEC, top: 0.52, amp: 0.34, c: "#3c82ec" },
  { p: PRICES.XRP, top: 0.66, amp: 0.3, c: "#3f5cf0" },
  { p: PRICES.BTC, top: 0.79, amp: 0.28, c: "#4a35ea" },
  { p: PRICES.HYPE, top: 0.95, amp: 0.3, c: "#2c14b4" },
].map((r) => ({ ...r, p: r.p.split(" ").map((v) => +v / 99) }))
const RAMP = ".:-=+*#%@"
const RISE = 1400

export default function AsciiRidges() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = ref.current
    const ctx = cv?.getContext("2d")
    if (!cv || !ctx) return
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    let w = 0, h = 0, cw = 9, ch = 14, cols = 0, rows = 0, raf = 0, seen = 0, last = 0, on = false
    let mx = -1e4, my = -1e4, heat = 0
    let noise = new Float32Array(0)

    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      w = cv.clientWidth; h = cv.clientHeight
      const px = w < 640 ? 11 : 14
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.font = `700 ${px}px "JetBrains Mono Variable", ui-monospace, monospace`
      ctx.textBaseline = "top"
      ctx.letterSpacing = "0.05px" // any spacing stops the font joining === and --- into bars
      cw = ctx.measureText("#").width; ch = px * 0.95
      cols = Math.ceil(w / cw); rows = Math.ceil(h / ch)
      noise = Float32Array.from({ length: cols * rows }, (_, i) => ((Math.sin(i * 127.1) * 43758.5453) % 1) * 0.9)
    }

    const draw = (now: number) => {
      const t = now / 1000
      const up = still ? 1 : 1 - (1 - Math.min(1, (now - seen) / RISE)) ** 3
      ctx.clearRect(0, 0, w, h)
      const tops = RIDGES.map((r) => Array.from({ length: cols }, (_, c) => {
        const f = (c / Math.max(1, cols - 1)) * (r.p.length - 1), i = Math.floor(f)
        const v = r.p[i] + ((r.p[i + 1] ?? r.p[i]) - r.p[i]) * (f - i)
        return (r.top - v * r.amp + (1 - up) * 0.5) * h
      }))
      RIDGES.forEach((r, k) => {
        ctx.fillStyle = r.c
        for (let y = 0; y < rows; y++) {
          let line = ""
          const cy = (y + 0.5) * ch
          for (let c = 0; c < cols; c++) {
            const own = cy >= tops[k][c] && !tops.some((q, j) => j > k && cy >= q[c])
            if (!own) { line += " "; continue }
            const d = (cy - tops[k][c]) / (h * 0.24) // 0 on the ridge line, 1 deep below it
            const wave = still ? 0 : Math.sin(c * 0.045 - t * 0.55 + k * 1.3) + Math.sin(c * 0.021 + y * 0.12 + t * 0.35)
            const dx = c * cw - mx, dy = cy - my
            const near = heat * Math.exp(-(dx * dx + dy * dy) / 12000)
            const v = 8.4 - d * 5.2 + wave * 0.75 + noise[y * cols + c] + near * 5
            line += RAMP[Math.max(1, Math.min(8, Math.round(v)))]
          }
          if (line.trim()) ctx.fillText(line, 0, y * ch)
        }
      })
    }
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop)
      if (now - last < 50) return // 20 fps is plenty for text
      last = now
      heat += ((mx > -1e3 ? 1 : 0) - heat) * 0.18
      draw(now)
    }
    const start = () => { if (on || still) return; on = true; raf = requestAnimationFrame(loop) }
    const stop = () => { on = false; cancelAnimationFrame(raf) }

    size()
    draw(0)
    // the monospace face may arrive after the first paint
    document.fonts?.load('700 14px "JetBrains Mono Variable"').then(() => { size(); if (still) draw(0) }).catch(() => {})
    const ro = new ResizeObserver(() => { size(); draw(still ? 0 : performance.now()) })
    ro.observe(cv)
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return stop()
      if (!seen) seen = performance.now()
      start()
    }, { threshold: 0.08 })
    io.observe(cv)
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return
      const b = cv.getBoundingClientRect()
      const inside = e.clientY > b.top - 40 && e.clientY < b.bottom
      mx = inside ? e.clientX - b.left : -1e4
      my = e.clientY - b.top
    }
    window.addEventListener("pointermove", move, { passive: true })
    return () => { stop(); ro.disconnect(); io.disconnect(); window.removeEventListener("pointermove", move) }
  }, [])
  return <canvas ref={ref} className="ridges" aria-hidden="true" />
}
