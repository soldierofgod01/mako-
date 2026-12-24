"use client"
import { useEffect, useRef, useState } from "react"
import { Surface3D } from "@/components/Surface3D"
import type { SurfaceRow } from "@/lib/options"
import { SNAPSHOT } from "@/lib/surface-snapshot"

// The app's own 3D volatility surface on sample numbers (not market data). It rises when it scrolls into view; drag to turn it.
export default function SurfaceTile() {
  const box = useRef<HTMLDivElement>(null)
  const [play, setPlay] = useState(0)
  // Built after mount: the dates are counted from the visitor's today, so the axis never shows past expiries.
  const [grid, setGrid] = useState<SurfaceRow[] | null>(null)
  useEffect(() => {
    const DAY = 864e5, today = Math.floor(Date.now() / DAY) * DAY + 8 * 36e5
    setGrid(SNAPSHOT.map((r) => ({ ...r, expiry: today + Math.round(r.days + 0.346) * DAY })))
    const el = box.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setPlay(1); io.disconnect() } }, { threshold: 0.55 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div ref={box} className="tool-live surf" role="img" aria-label="Sample BTC implied volatility as a 3D surface, by expiry and strike">
      {grid && <Surface3D grid={grid} play={play} />}
    </div>
  )
}
