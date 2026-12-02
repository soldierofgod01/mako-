"use client"
import { useRef } from "react"
import { motion, useReducedMotion, useScroll, useTransform } from "framer-motion"

// Scroll-linked feature rows (adapted from 21st.dev "parallax scroll feature section"):
// as a row scrolls into view its text rises into place and its screenshot wipes in
// from the left (the clip extends 140px past the image so its shadow isn't cut).
// Tall shots sit beside the copy and alternate sides; wide shots run full width under it.
// Reduced motion shows everything static.

type Feature = { title: string; body: string; img: string; w: number; h: number; alt: string; wide?: boolean }

const FEATURES: Feature[] = [
  {
    title: "Know the range before you trade it.",
    body: "Mako reads volatility on any Hyperliquid perp, tells you how far price is likely to travel in the next 4 hours, and flags quiet ranges, where breakouts have run further than usual.",
    img: "/f-regime.webp",
    w: 348,
    h: 389,
    alt: "Mako range card reading Breakout likely: about 2.4% expected range over the next 4 hours against a usual 2.6%, with breaks running at least half a range 49% of the time against a usual 37%",
  },
  {
    title: "A chart built for order flow.",
    body: "Delta, VWAP bands, volume profiles and options gamma strikes, with open interest, funding, absorption and large-trade bubbles a click away. Every indicator has full settings, plus 50+ drawing tools and one-click snapshots to share.",
    img: "/f-chart.webp",
    w: 1120,
    h: 526,
    alt: "The Mako chart on BTC-PERP 15m with VWAP bands, a volume profile marking POC, VAH and VAL, options gamma strikes at 58,000, 60,000 and 62,000, and a delta pane below",
    wide: true,
  },
  {
    title: "Every perp, screened for the setups that matter.",
    body: "Price, volume, open interest and funding across every Hyperliquid perp in one table. Or flip to the Positioning map to see which coins are rising into a short crowd or falling on a long one.",
    img: "/f-screener.webp",
    w: 1120,
    h: 559,
    alt: "Mako Screener listing Hyperliquid perps with price, 24h chart, returns, volume, relative volume, volatility and open interest",
    wide: true,
  },
  {
    title: "The numbers behind the move.",
    body: "See whether a move has real positioning behind it. Market pulse shows what's unusual right now, Volatility tracks implied and realised vol, Cost basis shows where top traders break even, and Key levels ranks the gamma, cost-basis and liquidation levels that matter most.",
    img: "/f-analytics.webp",
    w: 1120,
    h: 424,
    alt: "Mako Analytics for BTC with Overview, Key levels, Market pulse, Volatility and Cost basis tabs: price, open interest, funding, volume, sharps vs donors and cumulative returns by session",
    wide: true,
  },
]

function Row({ f, reverse }: { f: Feature; reverse: boolean }) {
  const cls = f.wide ? "feat feat-wide" : `feat ${reverse ? "feat-rev" : ""}`
  const ref = useRef<HTMLDivElement>(null)
  const reduce = useReducedMotion()
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "center center"] })
  const y = useTransform(scrollYProgress, [0, 1], [50, 0])
  const opacity = useTransform(scrollYProgress, [0, 0.7], [0, 1])
  const clipPath = useTransform(scrollYProgress, [0, 0.7], ["inset(-140px 100% -140px -140px)", "inset(-140px -140px -140px -140px)"])

  return (
    <div ref={ref} className={cls}>
      <motion.div className="feat-copy" style={reduce ? undefined : { y }}>
        <h3 className="feat-title">{f.title}</h3>
        <p className="feat-body">{f.body}</p>
      </motion.div>
      <motion.figure className="feat-shot" style={reduce ? undefined : { opacity, clipPath }}>
        <img src={f.img} alt={f.alt} width={f.w} height={f.h} loading="lazy" style={{ maxWidth: f.w }} />
      </motion.figure>
    </div>
  )
}

export default function Features() {
  return (
    <section className="features" aria-label="What Mako does">
      {FEATURES.map((f, i) => (
        <Row key={f.img} f={f} reverse={i % 2 === 1} />
      ))}
    </section>
  )
}
