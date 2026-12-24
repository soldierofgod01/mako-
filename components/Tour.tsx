"use client"
import { useRef, useState } from "react"
import AnalyticsBoard from "@/components/AnalyticsBoard"
import ScreenerTable from "@/components/ScreenerTable"

const TABS: { id: string; name: string; title: string; body: string; img: string; w: number; h: number; alt: string }[] = [
  { id: "terminal", name: "Terminal", title: "The answer, next to your chart", body: "How far price could move in the next 4 hours, whether a breakout is likely and who’s in control right now, without leaving the chart.", img: "/terminal.webp", w: 1920, h: 951, alt: "The Mako Terminal on BTC 15m: chart, live order book and the Bias panel reading Breakout likely with buyers aggressing" },
  { id: "screener", name: "Screener", title: "Every perp, sorted by what matters", body: "Price, volume, open interest and funding for every Hyperliquid perp in one table. Click a column to see what’s moving.", img: "", w: 0, h: 0, alt: "" },
  { id: "analytics", name: "Analytics", title: "Know who’s behind the move", body: "A move is only as strong as the positions behind it. See who’s crowded, who’s underwater, what volatility is pricing in, and where the big levels sit.", img: "", w: 0, h: 0, alt: "" },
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
      <div className="tour-stage" id="tour-panel" role="tabpanel" aria-labelledby={`tab-${TABS[on].id}`} style={TABS[on].img ? ({ "--ar": `${TABS[on].w} / ${TABS[on].h}` } as React.CSSProperties) : { aspectRatio: "auto" }}>
        {TABS.map((t, i) => !t.img ? <div key={t.id} className="tour-live" data-on={i === on || undefined} aria-hidden={i !== on}>{t.id === "screener" ? <ScreenerTable active={i === on} /> : <AnalyticsBoard />}</div> : <img key={t.id} src={t.img} width={t.w} height={t.h} alt={i === on ? t.alt : ""} data-on={i === on || undefined} />)}
      </div>
    </section>
  )
}
