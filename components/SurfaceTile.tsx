"use client"
import { useEffect, useRef, useState } from "react"
import { Surface3D, surfaceRead } from "./Surface3D"
import { buildSurface, toRows, type DeribitSummary, type SurfaceRow } from "@/lib/options"
import { SNAPSHOT } from "@/lib/surface-snapshot"

// The app's Volatility Surface tile, live: one public Deribit call from the visitor's browser
// (same as the app), falling back to a real snapshot. The 3D rise plays each time the card lands.
const URL = "https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option"

export default function SurfaceTile({ landed }: { landed?: boolean }) {
  const [grid, setGrid] = useState<SurfaceRow[]>(SNAPSHOT)
  const [live, setLive] = useState(false)
  const [play, setPlay] = useState(0)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), 5000)
    fetch(URL, { signal: ctl.signal })
      .then((r) => r.json())
      .then((j: { result?: DeribitSummary[] }) => {
        const s = j.result ? buildSurface(toRows(j.result, "BTC"), null) : null
        if (s && s.grid.length >= 4) { setGrid(s.grid); setLive(true) }
      })
      .catch(() => {})
      .finally(() => clearTimeout(t))
    return () => { clearTimeout(t); ctl.abort() }
  }, [])

  // Replay the rise each time the card lands (deck), or scrolls into view (phone list: no `landed`).
  useEffect(() => { if (landed) setPlay((p) => p + 1) }, [landed])
  useEffect(() => {
    const el = box.current
    if (!el || landed !== undefined) return
    let seen = false
    const io = new IntersectionObserver(([e]) => {
      if (e.intersectionRatio >= 0.6 && !seen) { seen = true; setPlay((p) => p + 1) }
      else if (e.intersectionRatio === 0) seen = false
    }, { threshold: [0, 0.6] })
    io.observe(el)
    return () => io.disconnect()
  }, [landed])

  const read = surfaceRead(grid)
  return (
    <div ref={box} className="surf-tile" role="img" aria-label="Mako's 3D volatility surface for BTC options: implied volatility across every expiry and delta">
      <div className="surf-head">
        <span className="surf-title">Volatility Surface</span>
        <span className="surf-meta num">BTC · {live ? "live from Deribit" : "Deribit"}</span>
      </div>
      <div className="surf-body">
        <Surface3D grid={grid} play={play} />
      </div>
      {read && <div className="surf-read">{read}</div>}
    </div>
  )
}
