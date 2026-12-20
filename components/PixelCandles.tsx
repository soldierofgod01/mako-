"use client"
import { useEffect, useRef } from "react"

// Pixel-art candle field for the hero. Candles are drawn on a square grid,
// scroll left at a steady pace, and the newest candle keeps forming (its
// close moves) until it locks and a new one starts. Not market data.

const CELL = 10 // px per pixel cell
const GAP = 2 // px between cells
const BODY = 3 // cells wide
const PITCH = BODY + 1 // cells per candle (body + gap column)
const CANDLE_MS = 1400 // how long each candle forms
const UP = [120, 184, 249] // Mako ice
const DOWN = [11, 18, 32] // ink

type C = { o: number; h: number; l: number; c: number }

function rng(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export default function PixelCandles() {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    const ctx = cv.getContext("2d")
    if (!ctx) return
    const rand = rng(7)
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches

    // price walk with slow regime drift so it trends, chops, then trends again
    let price = 100
    let drift = 0
    const next = (open: number): C => {
      if (rand() < 0.1) drift = (rand() - 0.5) * 1.6
      // pull back toward the middle so the field stays full height
      const move = drift - (open - 100) * 0.12 + (rand() - 0.5) * 3.2
      const c = open + move
      const h = Math.max(open, c) + rand() * rand() * 1.6
      const l = Math.min(open, c) - rand() * rand() * 1.6
      return { o: open, h, l, c }
    }

    let W = 0, H = 0, cols = 0, rows = 0, dpr = 1
    const candles: C[] = []
    const fill = () => {
      const need = Math.ceil(cols / PITCH) + 3
      while (candles.length < need) {
        const k = next(price)
        price = k.c
        candles.push(k)
      }
    }
    const size = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      W = cv.clientWidth
      H = cv.clientHeight
      cv.width = Math.round(W * dpr)
      cv.height = Math.round(H * dpr)
      cols = Math.ceil(W / (CELL + GAP))
      rows = Math.floor(H / (CELL + GAP))
      fill()
    }
    size()
    const ro = new ResizeObserver(size)
    ro.observe(cv)

    // the live candle: target close it is walking toward
    let live = next(candles[candles.length - 1].c)
    let liveTarget = live.c
    live = { o: live.o, h: live.o, l: live.o, c: live.o }
    let born = performance.now()
    let lo = 0, hi = 1, scaleInit = false

    const cell = (x: number, y: number, rgb: number[], a: number) => {
      ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`
      ctx.fillRect(x, y, CELL, CELL)
    }

    let raf = 0
    let visible = true
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
    io.observe(cv)

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw)
      if (!visible && scaleInit) return
      let p = still ? 1 : Math.min(1, (now - born) / CANDLE_MS)

      // live candle forms: close eases toward target with a little jitter
      const jit = (rand() - 0.5) * 0.25
      live.c = live.o + (liveTarget - live.o) * (p * p * (3 - 2 * p)) + (p < 1 ? jit : 0)
      live.h = Math.max(live.h, live.c)
      live.l = Math.min(live.l, live.c)

      if (p >= 1 && !still) {
        candles.push({ ...live })
        candles.shift()
        const n = next(live.c)
        live = { o: n.o, h: n.o, l: n.o, c: n.o }
        liveTarget = n.c
        born = now
        p = 0
      }

      const all = [...candles, live]
      // vertical scale over what's on screen, eased so the chart never jumps
      let mn = Infinity, mx = -Infinity
      for (const k of all) { mn = Math.min(mn, k.l); mx = Math.max(mx, k.h) }
      const pad = (mx - mn) * 0.04 + 0.2
      if (!scaleInit) { lo = mn - pad; hi = mx + pad; scaleInit = true }
      lo += (mn - pad - lo) * 0.04
      hi += (mx + pad - hi) * 0.04
      const row = (v: number) => Math.round(((hi - v) / (hi - lo)) * (rows - 1))

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, W, H)
      const step = CELL + GAP
      // continuous scroll: the whole field slides one candle per CANDLE_MS
      const shift = still ? 0 : p * PITCH * step
      const L = cols - 2 * PITCH - 2 // where the live candle settles
      for (let i = 0; i < all.length; i++) {
        const k = all[i]
        const fromRight = all.length - 1 - i
        const x0 = (L - fromRight * PITCH + PITCH) * step - shift
        if (x0 < -PITCH * step || x0 > W) continue
        const up = k.c >= k.o
        const rgb = up ? UP : DOWN
        const a = up ? 1 : 0.86
        const top = row(Math.max(k.o, k.c))
        const bot = Math.max(top, row(Math.min(k.o, k.c)))
        const wt = row(k.h)
        const wb = row(k.l)
        const yAt = (r: number) => r * step + (H - rows * step) / 2
        for (let r = wt; r <= wb; r++) {
          const inBody = r >= top && r <= bot
          for (let b = 0; b < BODY; b++) {
            if (!inBody && b !== 1) continue
            cell(x0 + b * step, yAt(r), rgb, inBody ? a : a * 0.55)
          }
        }
      }
      if (still) cancelAnimationFrame(raf)
    }
    raf = requestAnimationFrame(draw)
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect() }
  }, [])

  return <canvas ref={ref} className="pixels" aria-hidden="true" />
}
