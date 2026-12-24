"use client"
import { useEffect, useRef } from "react"

// "Horizon Glow" (21st.dev, arch mode): a backlit radial dome rising from the bottom
// centre over a parchment band, with grain. Animated (all terms are 0 at t = 0 so
// nothing snaps when motion starts):
// - the dome breathes: radius 1 + sin(spin*0.8)*amt*0.07, backlight 1 + sin(spin*0.8)*amt*0.35
// - the inner backlight drifts on a slow figure-of-eight and the halo drifts the other way,
//   so the light moves across the dome instead of only pulsing in place
// - the inner glow's hue shifts between violet and blue
// Grain is static and light (overlay at 12%); a shimmering version read as too grainy.

const PARCHMENT = "#FAFAF9"
const AMT = 0.6
const DIR = 1
const SPEED = 1.0

type Stop = [number, string]
const MAIN: Stop[] = [
  [0, "#6950fa"],
  [0.204, "#4D2FF9"],
  [0.411, "#5667FF"],
  [0.618, "#78B8F9"],
  [0.825, "#FFFFFF"],
  [0.853, "rgba(255,255,255,0)"],
]

function ellipse(ctx: CanvasRenderingContext2D, w: number, h: number, cx: number, cy: number, rx: number, ry: number, stops: Stop[]) {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(rx, ry)
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  for (const [p, c] of stops) g.addColorStop(p, c)
  ctx.fillStyle = g
  ctx.fillRect(-cx / rx, -cy / ry, w / rx, h / ry)
  ctx.restore()
}

/** `foot` draws the same dome rising from the bottom edge, for the end of the page. */
export default function Dome({ foot = false }: { foot?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    const ctx = cv.getContext("2d")
    if (!ctx) return

    // grain tile (120px fractal-ish noise), blended with overlay at 12%
    const tile = document.createElement("canvas")
    tile.width = tile.height = 120
    const tctx = tile.getContext("2d")!
    const img = tctx.createImageData(120, 120)
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v
      img.data[i + 3] = 255
    }
    tctx.putImageData(img, 0, 0)

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    let w = 0, h = 0, dpr = 1, raf = 0, mx = 0, my = 0, mr = 0, mq = 0
    let pattern: CanvasPattern | null = null
    const resize = () => {
      dpr = Math.min(1.5, window.devicePixelRatio || 1)
      const b = cv.getBoundingClientRect()
      w = b.width
      h = b.height
      if (foot) {
        mx = w * 0.5
        my = h
        mr = w * 1.15
        mq = h * 1.14
      } else {
      // centre the glow a little below the middle of the hero card
      const c = cv.parentElement?.querySelector(".rc")?.getBoundingClientRect()
      mx = c ? c.left + c.width * 0.58 - b.left : w * 0.62
      mr = c ? c.width * 1.42 : w * 0.8
      my = c ? c.top + c.height * 0.6 - b.top : h * 0.58
      mq = Math.min(h * 0.65, mr * 0.84)
      }
      cv.width = Math.max(1, Math.round(w * dpr))
      cv.height = Math.max(1, Math.round(h * dpr))
      pattern = ctx.createPattern(tile, "repeat")
    }
    resize()
    const ro = new ResizeObserver(() => {
      resize()
      if (!raf) raf = requestAnimationFrame(draw)
    })
    ro.observe(cv)

    const start = performance.now()
    const draw = (ms: number) => {
      const t = reduce ? 0 : (ms - start) / 1000
      const ph = t * SPEED
      const spin = ph * DIR
      const swell = 1 + Math.sin(spin * 0.8) * AMT * 0.07
      const back = 1 + Math.sin(spin * 0.8) * AMT * 0.35
      // drift of the inner light (fractions of width/height), figure-of-eight
      const dx = Math.sin(spin * 0.31) * 0.07
      const dy = Math.sin(spin * 0.62) * 0.025
      // 0 → 1 → 0 hue mix for the inner glow (violet ↔ blue)
      const mix = (1 - Math.cos(spin * 0.23)) / 2
      const ir = Math.round(139 + (86 - 139) * mix), ig = Math.round(120 + (140 - 120) * mix), ib = Math.round(251 + (255 - 251) * mix)

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.globalCompositeOperation = "source-over"
      ctx.globalAlpha = 1
      ctx.fillStyle = PARCHMENT
      ctx.fillRect(0, 0, w, h)

      // behind the hero card, or behind the name at the end of the page
      const cx = mx, cy = my, R = mr, Q = mq
      // Soft halo, then the dome, then the backlight on top so its swell stays visible.
      ellipse(ctx, w, h, cx - dx * w * 0.6, cy - dy * h * 0.5, R * 0.53 * swell, Q * 0.58 * swell, [
        [0, `rgba(86,103,255,${0.143 * back})`],
        [0.8, "rgba(86,103,255,0)"],
      ])
      ellipse(ctx, w, h, cx, cy, R * swell, Q * swell, MAIN)
      ellipse(ctx, w, h, cx + dx * w, cy + dy * h, R * 0.42 * swell, Q * 0.38 * swell, [
        [0, `rgba(${ir},${ig},${ib},${Math.min(1, 0.396 * back)})`],
        [0.38, `rgba(77,47,249,${0.154 * back})`],
        [0.72, "rgba(77,47,249,0)"],
      ])

      if (pattern) {
        ctx.globalCompositeOperation = "overlay"
        ctx.globalAlpha = 0.12
        ctx.fillStyle = pattern
        ctx.fillRect(0, 0, w, h)
      }
      raf = !reduce && seen ? requestAnimationFrame(draw) : 0
    }
    // only draws while it is on screen
    let seen = true
    raf = requestAnimationFrame(draw)
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting
      if (seen && !raf) raf = requestAnimationFrame(draw)
    })
    io.observe(cv)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
    }
  }, [foot])
  return <canvas ref={ref} className={foot ? "dome-foot" : "dome"} aria-hidden="true" />
}
