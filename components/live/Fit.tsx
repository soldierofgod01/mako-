"use client"
import { useEffect, useRef, useState, type ReactNode } from "react"

/**
 * Lays its child out at the app's own size (w × h, as on a laptop) and scales it down to fit
 * the card, like a screenshot, so the app components keep their real proportions.
 * The scaled view is display-only (pointer events off: hovers would land on the wrong spot).
 */
export default function Fit({ w, h, children, className }: { w: number; h: number; children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [k, setK] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => {
      // layout size, not getBoundingClientRect: the deck card is scaled and tilted while it flies in
      setK(Math.min(el.clientWidth / w, el.clientHeight / h))
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [w, h])
  return (
    <div ref={box} className={`live-fit ${className ?? ""}`}>
      {k > 0 && (
        <div className="live-fit-in app-ui" style={{ width: w, height: h, transform: `scale(${k})` }}>
          {children}
        </div>
      )}
    </div>
  )
}
