"use client"
import { useRef, useState } from "react"

const TABS = [
  { id: "terminal", name: "Terminal", title: "See who’s pushing", body: "Expected range, order book and net buying, next to the chart you’re trading.", img: "/terminal.webp", w: 1920, h: 951, alt: "The Mako Terminal on BTC 15m: chart, live order book and the Bias panel reading Breakout likely with buyers aggressing" },
  { id: "screener", name: "Screener", title: "Every perp, screened for the setups that matter", body: "Price, volume, open interest and funding across every Hyperliquid perp in one table.", img: "/f-screener.webp", w: 1120, h: 559, alt: "Mako Screener listing Hyperliquid perps with price, 24h chart, returns, volume and open interest" },
  { id: "analytics", name: "Analytics", title: "Know who’s behind the move", body: "A move is only as strong as the positions behind it. See who’s crowded, who’s underwater, what volatility is pricing in, and where the big levels sit.", img: "/f-analytics.webp", w: 1842, h: 697, alt: "Mako Analytics for BTC: price, open interest, funding, volume, sharps vs donors and returns by session" },
]

export default function Tour() {
  const [on, setOn] = useState(0)
  const btns = useRef<(HTMLButtonElement | null)[]>([])
  const go = (i: number) => { const n = (i + TABS.length) % TABS.length; setOn(n); btns.current[n]?.focus() }
  return (
    <section className="tour wrap" aria-label="Inside Mako">
      {/* all three headings share one cell, so switching never moves the tabs */}
      <div className="tour-copy">
        {TABS.map((t, i) => (
          <div key={t.id} data-on={i === on || undefined} aria-hidden={i !== on}>
            <h2 className="h2">{t.title}</h2>
            <p className="lede">{t.body}</p>
          </div>
        ))}
      </div>
      <div className="tour-tabs" role="tablist" aria-label="Mako screens" style={{ "--i": on } as React.CSSProperties}>
        {TABS.map((t, i) => (
          <button key={t.id} ref={(el) => { btns.current[i] = el }} type="button" role="tab" id={`tab-${t.id}`} aria-controls="tour-panel" aria-selected={i === on} tabIndex={i === on ? 0 : -1} onClick={() => setOn(i)}
            onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); go(i + 1) } if (e.key === "ArrowLeft") { e.preventDefault(); go(i - 1) } }}>
            {t.name}
          </button>
        ))}
      </div>
      <div className="tour-stage" id="tour-panel" role="tabpanel" aria-labelledby={`tab-${TABS[on].id}`} style={{ aspectRatio: `${TABS[on].w} / ${TABS[on].h}` }}>
        {TABS.map((t, i) => <img key={t.id} src={t.img} width={t.w} height={t.h} alt={i === on ? t.alt : ""} data-on={i === on || undefined} />)}
      </div>
    </section>
  )
}
