"use client"
import { useEffect, useRef } from "react"
import DotField from "@/components/DotField"

// MAKO in Barlow Condensed Bold as outlines: [transform, path]. Drawn in the page colour, so it reads as cut out of the dots.
const LETTERS: [string, string][] = [
  ["translate(543.85 300) scale(0.39396 -0.39396)", "M379 700H495Q500 700 503.5 696.5Q507 693 507 688V12Q507 7 503.5 3.5Q500 0 495 0H378Q373 0 369.5 3.5Q366 7 366 12V461Q366 465 364.0 465.0Q362 465 360 462L282 324Q277 316 274 316Q271 316 266 324L188 462Q186 465 184.0 465.0Q182 465 182 461V12Q182 7 178.5 3.5Q175 0 170 0H53Q48 0 44.5 3.5Q41 7 41 12V688Q41 693 44.5 696.5Q48 700 53 700H168Q178 700 183 692L272 533Q275 529 278 533L364 692Q368 700 379 700Z"],
  ["translate(759.74 300) scale(0.39396 -0.39396)", "M325 11 309 107Q309 112 303 112H176Q170 112 170 107L154 11Q153 0 141 0H24Q11 0 14 13L161 689Q163 700 174 700H309Q320 700 322 689L468 13L469 9Q469 0 458 0H338Q326 0 325 11ZM194 221H284Q289 221 288 226L241 499Q240 502 238.0 502.0Q236 502 235 499L190 226Q190 221 194 221Z"],
  ["translate(949.62 300) scale(0.39396 -0.39396)", "M44 12V688Q44 693 47.5 696.5Q51 700 56 700H173Q178 700 181.5 696.5Q185 693 185 688V436Q185 432 187.5 431.5Q190 431 191 435L320 691Q325 700 334 700H458Q465 700 467.5 696.5Q470 693 467 686L319 398Q318 394 318 392L475 14Q476 12 476 8Q476 0 466 0H341Q330 0 327 9L223 271Q222 274 220.0 273.5Q218 273 216 271L187 219Q185 215 185 213V12Q185 7 181.5 3.5Q178 0 173 0H56Q51 0 47.5 3.5Q44 7 44 12Z"],
  ["translate(1143.05 300) scale(0.39396 -0.39396)", "M34 190V510Q34 600 89.0 654.0Q144 708 236 708Q328 708 383.5 654.0Q439 600 439 510V190Q439 100 383.5 46.0Q328 -8 236 -8Q144 -8 89.0 46.0Q34 100 34 190ZM298 184V516Q298 548 281.0 567.5Q264 587 236 587Q208 587 191.5 567.5Q175 548 175 516V184Q175 152 191.5 132.5Q208 113 236 113Q264 113 281.0 132.5Q298 152 298 184Z"],
]

function Mark({ className, viewBox, star }: { className: string; viewBox: string; star: { x: number; y: number; width: number; height: number } }) {
  return (
    <svg className={`mark ${className}`} viewBox={viewBox} aria-hidden="true">
      <image className="mark-star" href="/mako-star-half.webp" {...star} />
      {LETTERS.map(([t, d], i) => (
        <g key={i} className="mark-l" style={{ transitionDelay: `${0.25 + i * 0.09}s` }}>
          <path transform={t} d={d} />
        </g>
      ))}
    </svg>
  )
}

/** The end of the page: half the star and the name rising out of the bottom edge, in front of the dots. */
export default function DotName() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    // Hidden only once the script runs, so the name is there without it.
    el.classList.add("wait")
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      el.classList.remove("wait")
      io.disconnect()
    }, { threshold: 0.35 })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div className="dn" ref={ref}>
      <DotField />
      <Mark className="mark-w" viewBox="0 0 1440 300" star={{ x: -11.1, y: 24.2, width: 559.1, height: 275.8 }} />
      <Mark className="mark-n" viewBox="540 -330 796 630" star={{ x: 638, y: -285.7, width: 600, height: 296.0 }} />
    </div>
  )
}
