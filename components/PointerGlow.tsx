"use client"
import { useEffect } from "react"

// Feeds the cursor position to CSS (--gx / --gy on <html>) for the .glow cards.
// One listener for the whole page, written once per frame.
export default function PointerGlow() {
  useEffect(() => {
    const root = document.documentElement
    let raf = 0, x = 0, y = 0
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return
      x = e.clientX; y = e.clientY
      if (!raf) raf = requestAnimationFrame(() => {
        raf = 0
        root.style.setProperty("--gx", `${x}px`)
        root.style.setProperty("--gy", `${y}px`)
      })
    }
    const leave = () => { root.style.setProperty("--gx", "-9999px"); root.style.setProperty("--gy", "-9999px") }
    document.addEventListener("pointermove", move, { passive: true })
    document.documentElement.addEventListener("pointerleave", leave)
    return () => {
      document.removeEventListener("pointermove", move)
      document.documentElement.removeEventListener("pointerleave", leave)
      cancelAnimationFrame(raf)
    }
  }, [])
  return null
}
