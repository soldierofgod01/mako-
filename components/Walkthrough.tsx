"use client"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { animate, motion, useMotionTemplate, useMotionValue, type AnimationPlaybackControls } from "framer-motion"

// One pinned stage, five things to read. As each feature scrolls to the middle of the
// screen, a camera moves to the part of the real screenshot it describes and dims the rest.
// Adapted from "Feature spotlight" by Yash Bavadiya (xevrion, 21st.dev, MIT; see THIRD_PARTY_NOTICES.md).
// Phones: no pinning; every feature gets its own still, framed on the same spot.
// Reduced motion: the camera cuts instead of travelling.

type Rect = { x: number; y: number; w: number; h: number }
type Shot = { src: string; w: number; h: number }
type Step = { title: string; body: string; shot: keyof typeof SHOTS; at: Rect; max: number; alt: string }

const SHOTS = {
  terminal: { src: "/terminal.webp", w: 1920, h: 951 },
  chart: { src: "/f-chart.webp", w: 1842, h: 865 },
  screener: { src: "/f-screener.webp", w: 1120, h: 559 },
  analytics: { src: "/f-analytics.webp", w: 1842, h: 697 },
} satisfies Record<string, Shot>

// `at` is in the screenshot's own pixels. `max` caps the zoom so text never turns to mush.
const STEPS: Step[] = [
  {
    title: "Know the range before you trade it",
    body: "Mako reads volatility on any Hyperliquid perp, tells you how far price is likely to travel in the next 4 hours, and flags quiet ranges, where breakouts have run further than usual.",
    shot: "terminal",
    at: { x: 1572, y: 80, w: 332, h: 378 },
    max: 1.45,
    alt: "Mako range card for BTC reading Breakout likely, with about 1.4% expected range over the next 4 hours against a usual 1.5%",
  },
  {
    title: "See who’s pushing",
    body: "Net buying or selling as a share of volume over 5 minutes, 15 minutes and an hour, and what open interest is doing with it.",
    shot: "terminal",
    at: { x: 1572, y: 466, w: 332, h: 234 },
    max: 1.45,
    alt: "Mako flow card for BTC reading Buyers aggressing, 12% of volume net buy over the last 15 minutes",
  },
  {
    title: "Read the flow, not just the price",
    body: "Price tells you what happened. Order flow tells you why: who was aggressive, where size actually traded, and which levels the market is leaning on.",
    shot: "chart",
    at: { x: 990, y: 48, w: 836, h: 544 },
    max: 1.2,
    alt: "Mako chart on BTC 15m with VWAP bands, a buy and sell volume profile marking POC, VAH and VAL, and options gamma strikes",
  },
  {
    title: "Every perp, screened for the setups that matter",
    body: "Price, volume, open interest and funding across every Hyperliquid perp in one table.",
    shot: "screener",
    at: { x: 4, y: 80, w: 500, h: 300 },
    max: 1.25,
    alt: "Mako Screener listing Hyperliquid perps with price, 24h chart and returns",
  },
  {
    title: "Know who’s behind the move",
    body: "A move is only as strong as the positions behind it. See who’s crowded, who’s underwater, what volatility is pricing in, and where the big levels sit.",
    shot: "analytics",
    at: { x: 627, y: 388, w: 596, h: 301 },
    max: 1.25,
    alt: "Mako Analytics for BTC, focused on the Sharps vs Donors chart",
  },
]

const PAD = 28
const CAMERA = { type: "spring", duration: 0.95, bounce: 0 } as const
type Size = { w: number; h: number }

/** Where the camera sits so `at` is framed, without ever showing past the screenshot's edge. */
function frame(shot: Shot, at: Rect, max: number, view: Size) {
  const cover = Math.max(view.w / shot.w, view.h / shot.h)
  const s = Math.max(cover, Math.min(view.w / (at.w + PAD * 2), view.h / (at.h + PAD * 2), max))
  const x = Math.min(0, Math.max(view.w - shot.w * s, view.w / 2 - (at.x + at.w / 2) * s))
  const y = Math.min(0, Math.max(view.h - shot.h * s, view.h / 2 - (at.y + at.h / 2) * s))
  return { x, y, s }
}

function useSize(ref: React.RefObject<HTMLElement>) {
  const [size, setSize] = useState<Size | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => el.clientWidth && setSize({ w: el.clientWidth, h: el.clientHeight })
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return size
}

function Layer({ id, step, on, view, still }: { id: keyof typeof SHOTS; step: Step; on: boolean; view: Size; still: boolean }) {
  const shot = SHOTS[id]
  const first = frame(shot, step.at, step.max, view)
  const x = useMotionValue(first.x), y = useMotionValue(first.y), s = useMotionValue(first.s)
  const hx = useMotionValue(step.at.x), hy = useMotionValue(step.at.y), hw = useMotionValue(step.at.w), hh = useMotionValue(step.at.h)
  const transform = useMotionTemplate`translate(${x}px, ${y}px) scale(${s})`
  const seen = useRef({ on, w: view.w, h: view.h })

  useEffect(() => {
    if (!on) { seen.current.on = false; return }
    const to = frame(shot, step.at, step.max, view)
    const resized = seen.current.w !== view.w || seen.current.h !== view.h
    const arriving = !seen.current.on
    seen.current = { on: true, w: view.w, h: view.h }
    const cam: [typeof x, number][] = [[x, to.x], [y, to.y], [s, to.s]]
    const hole: [typeof x, number][] = [[hx, step.at.x], [hy, step.at.y], [hw, step.at.w], [hh, step.at.h]]
    if (still || resized) { [...cam, ...hole].forEach(([v, n]) => v.jump(n)); return }
    if (arriving) {
      // A new screenshot starts pulled back to its full view, then moves in.
      const wide = frame(shot, { x: 0, y: 0, w: shot.w, h: shot.h }, 99, view)
      x.jump((wide.x + to.x) / 2); y.jump((wide.y + to.y) / 2); s.jump((wide.s + to.s) / 2)
      hole.forEach(([v, n]) => v.jump(n))
    }
    const runs: AnimationPlaybackControls[] = [...cam, ...hole].map(([v, n]) => animate(v, n, CAMERA))
    return () => runs.forEach((r) => r.stop())
  }, [on, step, view, still, shot, x, y, s, hx, hy, hw, hh])

  return (
    <div className="wt-layer" data-on={on || undefined}>
      <motion.div className="wt-cam" style={{ width: shot.w, height: shot.h, transform }}>
        <img src={shot.src} width={shot.w} height={shot.h} alt="" decoding="async" />
        <motion.div className="wt-hole" style={{ x: hx, y: hy, width: hw, height: hh }} />
      </motion.div>
    </div>
  )
}

function Stage({ active }: { active: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const view = useSize(ref)
  const [still, setStill] = useState(false)
  useEffect(() => setStill(window.matchMedia("(prefers-reduced-motion: reduce)").matches), [])
  // Each screenshot keeps the last step that used it, so it doesn't lurch while fading out.
  const last = useRef<Partial<Record<keyof typeof SHOTS, Step>>>({})
  last.current[STEPS[active].shot] = STEPS[active]
  return (
    <div ref={ref} className="wt-stage" role="img" aria-label={STEPS[active].alt}>
      {view && (Object.keys(SHOTS) as (keyof typeof SHOTS)[]).map((id) => (
        <Layer key={id} id={id} view={view} still={still} on={STEPS[active].shot === id}
          step={last.current[id] ?? STEPS.find((f) => f.shot === id)!} />
      ))}
    </div>
  )
}

function Still({ step }: { step: Step }) {
  const ref = useRef<HTMLDivElement>(null)
  const view = useSize(ref)
  const shot = SHOTS[step.shot]
  const f = view && frame(shot, step.at, step.max, view)
  return (
    <div ref={ref} className="wt-still" role="img" aria-label={step.alt}>
      {f && <img src={shot.src} alt="" loading="lazy" width={shot.w} height={shot.h} style={{ transform: `translate(${f.x}px, ${f.y}px) scale(${f.s})` }} />}
    </div>
  )
}

export default function Walkthrough() {
  const [active, setActive] = useState(0)
  const items = useRef<(HTMLLIElement | null)[]>([])

  useEffect(() => {
    let raf = 0
    const measure = () => {
      raf = 0
      const line = window.innerHeight / 2
      let best = 0, gap = Infinity
      items.current.forEach((el, i) => {
        if (!el) return
        const r = el.getBoundingClientRect()
        const d = Math.abs(r.top + r.height / 2 - line)
        if (d < gap) { gap = d; best = i }
      })
      setActive(best)
    }
    const on = () => { if (!raf) raf = requestAnimationFrame(measure) }
    measure()
    window.addEventListener("scroll", on, { passive: true })
    window.addEventListener("resize", on)
    return () => { cancelAnimationFrame(raf); window.removeEventListener("scroll", on); window.removeEventListener("resize", on) }
  }, [])

  return (
    <section className="wt" aria-label="What Mako reads">
      <ol className="wt-list">
        {STEPS.map((f, i) => (
          <li key={f.title} ref={(el) => { items.current[i] = el }} className="wt-item" data-on={active === i || undefined}>
            <h2 className="wt-title">{f.title}</h2>
            <p className="wt-body">{f.body}</p>
            <Still step={f} />
          </li>
        ))}
      </ol>
      <div className="wt-pin"><Stage active={active} /></div>
    </section>
  )
}
