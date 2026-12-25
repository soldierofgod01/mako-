"use client"
import { useState } from "react"

// Drag between the same BTC 5m candles without and with Mako's order flow: two screenshots from the app, 24 Dec 2026, 17:43 IST (not live).
// Phones get their own pair, drawn at phone size with the app's layers: BTC 15m, 24 Dec 2026, 18:30 IST.
// A real range input does the work, so click, drag, touch and arrow keys all behave.
const PHONE = "(max-width: 640px)"

export default function ChartSlider() {
  const [v, setV] = useState(44)
  return (
    <div className="cs" style={{ "--v": `${v}%` } as React.CSSProperties}>
      <picture><source media={PHONE} srcSet="/chart-mako-m.webp" /><img src="/chart-mako.webp" width={2608} height={1400} alt="BTC in Mako with VWAP and its bands, a buy and sell volume profile, and the point of control and value area marked" /></picture>
      <picture><source media={PHONE} srcSet="/chart-price-m.webp" /><img className="cs-top" src="/chart-price.webp" width={2608} height={1400} alt="The same BTC candles with nothing on them" /></picture>
      <span className="cs-tag cs-tag-l" data-off={v < 14 || undefined}>Price only</span>
      <span className="cs-tag cs-tag-r" data-off={v > 86 || undefined}>With Mako</span>
      <input type="range" min={0} max={100} step={0.5} value={v} onChange={(e) => setV(+e.target.value)} aria-label="Compare price only with Mako" aria-valuetext={`${Math.round(v)}% price only`} />
      <span className="cs-line" aria-hidden="true"><span className="cs-grip"><svg width="18" height="12" viewBox="0 0 18 12"><path d="M6 1 1 6l5 5M12 1l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></span></span>
    </div>
  )
}
