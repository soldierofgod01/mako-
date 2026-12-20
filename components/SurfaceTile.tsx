"use client"
import { useEffect, useRef, useState } from "react"
import { Surface3D, surfaceRead } from "./Surface3D"
import type { SurfaceRow } from "@/lib/options"
import { SNAPSHOT } from "@/lib/surface-snapshot"

// The app's Volatility Surface tile on a fixed real snapshot. The 3D rise plays each time the card lands.

export default function SurfaceTile({ landed }: { landed?: boolean }) {
  // Fixed snapshot (a real BTC surface), not live data: Volatility/Options are Pro in the app.
  // Expiry dates are re-anchored to today so the axis never shows past dates.
  const [grid] = useState<SurfaceRow[]>(() => {
    const DAY = 864e5, today = Math.floor(Date.now() / DAY) * DAY + 8 * 36e5
    return SNAPSHOT.map((r) => ({ ...r, expiry: today + Math.round(r.days + 0.346) * DAY }))
  })
  const [play, setPlay] = useState(0)
  const box = useRef<HTMLDivElement>(null)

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
        <span className="surf-meta num">BTC</span>
      </div>
      <div className="surf-body">
        <Surface3D grid={grid} play={play} />
      </div>
      {read && <div className="surf-read">{read}</div>}
    </div>
  )
}
