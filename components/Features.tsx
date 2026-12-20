"use client"
import { useEffect, useRef, useState } from "react"
import SurfaceTile from "./SurfaceTile"
import LiveAnalytics from "./live/LiveAnalytics"
import LiveChart from "./live/LiveChart"
import LiveHeat from "./live/LiveHeat"
import LiveRange from "./live/LiveRange"
import { MotionConfig, motion, useMotionValueEvent, useReducedMotion, useScroll, useSpring, useTransform, type MotionValue } from "framer-motion"

// Scroll-stacking feature cards, adapted from "Project Deck" by Aakash Mehra (21st.dev).
// The section is STEP svh of scroll per card with a sticky stage. As you scroll, the next card
// rises from below leaning toward you in 3D and out of focus, then flattens and sharpens as it
// lands; the cards beneath lean back, sink and dim. One spring-smoothed scroll value drives every
// card. Reduced motion: cards just swap in place. Phones (< 768px): a plain stacked list, since a
// pinned card with copy + screenshot doesn't fit a phone screen.

type Feature = { tag: string; title: string; body: string; img: string; w: number; h: number; alt: string; wide?: boolean; live?: "surface" | "analytics" | "chart" | "heat" | "range" }

const FEATURES: Feature[] = [
  {
    tag: "Terminal · Range",
    title: "Know the range before you trade it.",
    body: "Mako reads volatility on any Hyperliquid perp, tells you how far price is likely to travel in the next 4 hours, and whether the range is quiet or loud for that coin.",
    img: "live:range",
    w: 440,
    h: 560,
    live: "range",
    alt: "Mako range card on a volatile coin reading Expanded: about 12.4% expected range over the next 4 hours against a usual 13.1%, with volatility in the 82nd percentile",
  },
  {
    tag: "Terminal · Chart",
    title: "Read the flow, not just the price.",
    body: "Price tells you what happened. Order flow tells you why: who was aggressive, where size actually traded, and which levels the market is leaning on.",
    img: "live:chart",
    w: 1120,
    h: 560,
    live: "chart",
    alt: "The Mako chart on BTC-PERP 15m with VWAP bands, a volume profile marking POC, VAH and VAL, options gamma strikes at 58,000, 60,000 and 62,000, and a delta pane below",
    wide: true,
  },
  {
    tag: "Terminal · Heatmap",
    title: "See where the size is sitting.",
    body: "Big resting orders slow price down, or get swept when it breaks. Mako records Hyperliquid's order book around the clock, so you can see where the size sat and whether it held.",
    img: "live:heat",
    w: 1120,
    h: 520,
    alt: "",
    wide: true,
    live: "heat",
  },
  {
    tag: "Screener",
    title: "Every perp, screened for the setups that matter.",
    body: "Price, volume, open interest and funding across every Hyperliquid perp in one table. Or flip to the Positioning map to see which coins are rising into a short crowd or falling on a long one.",
    img: "/f-screener.webp",
    w: 1120,
    h: 559,
    alt: "Mako Screener listing Hyperliquid perps with price, 24h chart, returns, volume, relative volume, volatility and open interest",
    wide: true,
  },
  {
    tag: "Analytics",
    title: "Know who's behind the move.",
    body: "A move is only as strong as the positions behind it. See who's crowded, who's underwater, what volatility is pricing in, and where the big levels sit.",
    img: "live:analytics",
    w: 1840,
    h: 720,
    live: "analytics",
    alt: "Mako Analytics for BTC with Overview, Market pulse, Volatility and Cost basis tabs: price, open interest, funding, volume, sharps vs donors and cumulative returns by session",
    wide: true,
  },
  {
    tag: "Analytics · Volatility",
    title: "See what options are pricing in.",
    body: "Options put a price on how far a coin could move. Mako maps it across every expiry, so you can see how big a move is priced for this week, and where traders are paying up for protection.",
    img: "live:surface",
    w: 1120,
    h: 520,
    alt: "",
    wide: true,
    live: "surface",
  },
]

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const easeOut = (t: number) => 1 - (1 - t) ** 3
const STEP = 58 // svh of scroll per card (was a full screen; Sid wanted it faster)
const ENTER = 0.72 // share of each card's screen spent arriving; the rest it rests in place

/** How far card `j` has arrived (0 below the window, 1 landed) at deck progress `v`. */
function arrived(j: number, v: number, count: number) {
  if (j <= 0) return 1
  const span = Math.max(1, count - 1)
  return easeOut(clamp01((v * span - (j - 1)) / ENTER))
}

function useIsPhone() {
  const [phone, setPhone] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)")
    const on = () => setPhone(mq.matches)
    on()
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [])
  return phone
}

/** Sizes a live card to the largest box of its aspect ratio that fits the card's picture area. */
function LiveBox({ f, boxRef, children }: { f: Feature; boxRef: React.RefObject<HTMLDivElement>; children: React.ReactNode }) {
  const [sz, setSz] = useState<{ w: number; h: number } | null>(null)
  useEffect(() => {
    const el = boxRef.current?.parentElement
    if (!el) return
    const fit = () => {
      const cs = getComputedStyle(el)
      const W = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      const H = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
      const r = f.w / f.h
      // phone list: no fixed height, so go by width
      if (!f.wide) { const w = Math.min(W, 500); setSz({ w, h: w / r }); return } // tall card: copy beside it, size by width
      if (H < 40 || !isFinite(H)) { setSz({ w: W, h: W / r }); return }
      setSz(W / H > r ? { w: Math.floor(H * r), h: Math.floor(H) } : { w: Math.floor(W), h: Math.floor(W / r) })
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [boxRef, f.w, f.h, f.wide])
  return (
    <div ref={boxRef} className={`fcard-live fcard-live-${f.live}`} style={sz ? { width: sz.w, height: sz.h } : { width: "100%", aspectRatio: `${f.w} / ${f.h}` }}>
      {children}
    </div>
  )
}

function CardBody({ f, landed }: { f: Feature; landed?: boolean }) {
  // Wide cards: the screenshot is centred, so line the copy up with the screenshot's left edge
  // (its width depends on the card height, so measure it and follow resizes).
  const box = useRef<HTMLDivElement>(null)
  const copy = useRef<HTMLDivElement>(null)
  const img = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!f.wide) return
    const b = box.current, c = copy.current, i = img.current
    if (!b || !c || !i) return
    const align = () => {
      const pad = parseFloat(getComputedStyle(b).paddingLeft) || 0
      c.style.marginLeft = `${Math.max(0, i.offsetLeft - pad)}px`
    }
    align()
    const ro = new ResizeObserver(align)
    ro.observe(b)
    ro.observe(i)
    return () => ro.disconnect()
  }, [f.wide])
  return (
    <div ref={box} className={`fcard ${f.wide ? "fcard-wide" : "fcard-tall"}`}>
      <div ref={copy} className="fcard-copy">
        <h3 className="fcard-title">{f.title}</h3>
        <p className="fcard-body">{f.body}</p>
      </div>
      <figure className="fcard-shot">
        {f.live ? (
          <LiveBox boxRef={img as React.RefObject<HTMLDivElement>} f={f}>
            {f.live === "surface" && <SurfaceTile landed={landed} />}
            {f.live === "analytics" && <LiveAnalytics landed={landed} />}
            {f.live === "chart" && <LiveChart landed={landed} />}
            {f.live === "heat" && <LiveHeat landed={landed} />}
            {f.live === "range" && <LiveRange landed={landed} />}
          </LiveBox>
        ) : (
          <img ref={img as React.RefObject<HTMLImageElement>} src={f.img} alt={f.alt} width={f.w} height={f.h} loading="lazy" decoding="async" />
        )}
      </figure>
    </div>
  )
}

function Card({ f, i, count, progress, still }: { f: Feature; i: number; count: number; progress: MotionValue<number>; still: boolean }) {
  // cards now lying on top of this one, counted smoothly
  const above = (v: number) => {
    let n = 0
    for (let j = i + 1; j < count; j++) n += arrived(j, v, count)
    return Math.min(3, n)
  }
  const y = useTransform(progress, (v) => `${(1 - arrived(i, v, count)) * 108 - above(v) * 4}svh`)
  const rotateX = useTransform(progress, (v) => -(1 - arrived(i, v, count)) * 30 + above(v) * 5)
  const scale = useTransform(progress, (v) => 0.9 + 0.1 * arrived(i, v, count) - above(v) * 0.05)
  const filter = useTransform(progress, (v) => `blur(${((1 - arrived(i, v, count)) ** 2 * 12 + above(v) * 1.1).toFixed(2)}px)`)
  const dim = useTransform(progress, (v) => above(v) * 0.07)
  const stillY = useTransform(progress, (v) => (arrived(i, v, count) >= 0.5 ? "0svh" : "110svh"))
  // live cards start their animation once the card has landed and sits on top
  const isLanded = (v: number) => arrived(i, v, count) > 0.97 && above(v) < 0.3
  const [landed, setLanded] = useState(false)
  useMotionValueEvent(progress, "change", (v) => { if (f.live) setLanded(isLanded(v)) })
  useEffect(() => { if (f.live) setLanded(isLanded(progress.get())) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <motion.article
      className="deck-card"
      aria-label={f.title}
      style={{ zIndex: i + 1, ...(still ? { y: stillY } : { y, rotateX, scale, filter }) }}
    >
      <CardBody f={f} landed={landed} />
      <motion.div aria-hidden className="deck-dim" style={{ opacity: still ? 0 : dim }} />
    </motion.article>
  )
}

export default function Features() {
  const deck = useRef<HTMLElement>(null)
  const reduce = useReducedMotion() ?? false
  const phone = useIsPhone()
  const count = FEATURES.length
  const { scrollYProgress } = useScroll({ target: deck, offset: ["start start", "end end"] })
  // light, critically damped smoothing: follows the wheel closely and never overshoots
  const progress = useSpring(scrollYProgress, { stiffness: 380, damping: 48, mass: 0.35 })

  if (phone) {
    return (
      <section className="features-list" aria-label="What Mako does">
        {FEATURES.map((f) => (
          <article key={f.img} className="deck-card deck-card-static" aria-label={f.title}>
            <CardBody f={f} />
          </article>
        ))}
      </section>
    )
  }

  return (
    <MotionConfig reducedMotion="user">
      {/* STEP svh of scroll per card; the stage stays pinned while they are dealt onto it */}
      <section ref={deck} className="deck" style={{ height: `${100 + (count - 1) * STEP}svh` }} aria-label="What Mako does">
        <div className="deck-stage">
          {FEATURES.map((f, i) => (
            <Card key={f.img} f={f} i={i} count={count} progress={progress} still={reduce} />
          ))}
        </div>
      </section>
    </MotionConfig>
  )
}
