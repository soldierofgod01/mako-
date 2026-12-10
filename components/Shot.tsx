"use client"
import { useEffect, useRef, useState } from "react"

// Hero: a looping guided tour of the terminal (chart -> order book -> bias card).
// The motion is an animation drawn over the real hero screenshot; the still is the poster
// and the fallback for reduced motion.
// Files: public/terminal-tour.webm (VP9), public/terminal-tour.mp4 (H.264), public/terminal-tour-poster.webp
const ALT = "The Mako terminal on BTC 15m: live chart, real-time order book with bid/ask imbalance, and the Bias panel reading Breakout likely with buyers aggressing"

export default function Shot() {
  const [still, setStill] = useState(false)
  const ref = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)")
    const apply = () => setStill(mq.matches)
    apply()
    mq.addEventListener("change", apply)
    return () => mq.removeEventListener("change", apply)
  }, [])

  // Only play while the hero is on screen (saves battery/CPU once you scroll into the features).
  useEffect(() => {
    const v = ref.current
    if (!v || still) return
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) v.play().catch(() => {})
      else v.pause()
    }, { threshold: 0.15 })
    io.observe(v)
    return () => io.disconnect()
  }, [still])

  return (
    <figure className="shot">
      {still ? (
        <img src="/terminal.webp" alt={ALT} width={1920} height={951} />
      ) : (
        <video
          ref={ref}
          autoPlay
          muted
          loop
          playsInline
          preload="auto"
          poster="/terminal-tour-poster.webp"
          width={1280}
          height={634}
          aria-label={ALT}
        >
          <source src="/terminal-tour.webm" type="video/webm" />
          <source src="/terminal-tour.mp4" type="video/mp4" />
        </video>
      )}
    </figure>
  )
}
