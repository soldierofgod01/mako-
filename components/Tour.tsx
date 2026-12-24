"use client"
import { useRef, useState } from "react"
import AnalyticsBoard from "@/components/AnalyticsBoard"
import ScreenerTable from "@/components/ScreenerTable"
import Terminal from "@/components/Terminal"

const TABS: { id: string; name: string; title: string; body: string }[] = [
  { id: "terminal", name: "Terminal", title: "The chart, with the context", body: "How far price could move in the next 4 hours, whether a breakout is likely, and whether buyers or sellers are in control right now." },
  { id: "screener", name: "Screener", title: "Every perp, sorted by what matters", body: "Price, volume, open interest and funding for every Hyperliquid perp in one table. Click a column to see what’s moving." },
  { id: "analytics", name: "Analytics", title: "Know who’s behind the move", body: "A move is only as strong as the positions behind it. See who’s crowded, who’s underwater, what volatility is pricing in, and where the big levels sit." },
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
      <div className="tour-stage" id="tour-panel" role="tabpanel" aria-labelledby={`tab-${TABS[on].id}`}>
        {TABS.map((t, i) => (
          <div key={t.id} className="tour-live" data-on={i === on || undefined} aria-hidden={i !== on}>
            {t.id === "terminal" ? <Terminal active={i === on} onView={(id) => go(TABS.findIndex((x) => x.id === id))} /> : t.id === "screener" ? <ScreenerTable active={i === on} /> : <AnalyticsBoard />}
          </div>
        ))}
      </div>
    </section>
  )
}
