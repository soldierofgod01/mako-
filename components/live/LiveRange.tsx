"use client"
import { useEffect, useRef, useState } from "react"
import Fit from "./Fit"
import { usePlay } from "./usePlay"

// The Terminal's range card (app: components/bias/regime-card.tsx), floating, looping between two
// real BTC reads from 20 Dec 2026, computed with the app's own regime code:
//   07:30 IST  4h Breakout likely (quiet range 46,800–47,237)
//   22:30 IST  4h Expanded (after the ~$1.1k flush broke it)
// Numbers tween, words cross-fade, colour and glow shift white ↔ ice blue.

type Read = {
  title: string; color: [number, number, number]; glow: [number, number, number]; mid: number; usual: number
  run: number; line: string; pDown: number; pUp: number; lo: number; hi: number; pos: number; wide: number
  any: number; vol: string; h1Title: string; h1Color: string; h1Mid: number; h1Lo: number; h1Hi: number; when: string
}
const A: Read = {
  title: "Breakout likely", color: [237, 237, 239], glow: [255, 255, 255], mid: Math.sqrt(0.891 * 1.669), usual: 1.5,
  run: 0.49, line: "Volatility is low for this coin. Edges usually get taken out, and breaks tend to run.",
  pDown: 0.49, pUp: 0.33, lo: 46800, hi: 47237, pos: 0.432, wide: 0.93, any: 0.74, vol: "quiet · 22nd pct",
  h1Title: "Normal", h1Color: "#9B9BA0", h1Mid: Math.sqrt(0.486 * 0.881), h1Lo: 46890, h1Hi: 47067, when: "BTC · 20 Dec, 07:30 IST",
}
const B: Read = {
  title: "Expanded", color: [169, 199, 236], glow: [169, 199, 236], mid: Math.sqrt(1.25 * 2.35), usual: 1.46,
  run: 0.26, line: "Volatility is high for this coin. The next range is usually narrower, but moves stay large.",
  pDown: 0.36, pUp: 0.23, lo: 45936, hi: 47405, pos: 0.419, wide: 3.16, any: 0.54, vol: "very hot · 99th pct",
  h1Title: "Breakout likely", h1Color: "#EDEDEF", h1Mid: Math.sqrt(0.63 * 1.13), h1Lo: 46307, h1Hi: 46589, when: "BTC · 20 Dec, 22:30 IST",
}

const HOLD = 3600, MOVE = 1300, CYCLE = 2 * (HOLD + MOVE)
const smooth = (x: number) => x * x * x * (x * (6 * x - 15) + 10) // smootherstep
/** 0 = read A, 1 = read B, smooth in between. */
function blendAt(t: number) {
  const p = t % CYCLE
  if (p < HOLD) return 0
  if (p < HOLD + MOVE) return smooth((p - HOLD) / MOVE)
  if (p < 2 * HOLD + MOVE) return 1
  return 1 - smooth((p - 2 * HOLD - MOVE) / MOVE)
}
const mix = (a: number, b: number, k: number) => a + (b - a) * k
const rgb = (a: [number, number, number], b: [number, number, number], k: number) => a.map((v, i) => Math.round(mix(v, b[i], k))).join(",")
const rng = (x: number) => x.toFixed(x < 1 ? 2 : 1)
const pct = (p: number) => `${Math.round(p * 100)}%`
const px = (v: number) => Math.round(v).toLocaleString("en-US")

/** Two words in the same spot: the outgoing one fades and lifts, the incoming one settles in. */
function Swap({ a, b, k, className, style }: { a: string; b: string; k: number; className?: string; style?: React.CSSProperties }) {
  if (a === b) return <span className={className} style={style}>{a}</span>
  return (
    <span className={`relative inline-grid ${className ?? ""}`} style={style}>
      <span style={{ gridArea: "1/1", opacity: 1 - k, transform: `translateY(${-6 * k}px)`, filter: `blur(${(3 * k).toFixed(2)}px)` }}>{a}</span>
      <span aria-hidden style={{ gridArea: "1/1", opacity: k, transform: `translateY(${6 * (1 - k)}px)`, filter: `blur(${(3 * (1 - k)).toFixed(2)}px)` }}>{b}</span>
    </span>
  )
}

export default function LiveRange({ landed }: { landed?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const play = usePlay(landed, box)
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!play) return
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return
    let id = 0
    const t0 = performance.now()
    const step = (now: number) => { setT(now - t0); id = requestAnimationFrame(step) }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [play])

  const k = play ? blendAt(t) : 0
  const col = `rgb(${rgb(A.color, B.color, k)})`
  const glow = `radial-gradient(120% 70% at 85% -10%, rgba(${rgb(A.glow, B.glow, k)},0.12), transparent 65%)`
  const lo = mix(A.lo, B.lo, k), hi = mix(A.hi, B.hi, k)
  // float: slow bob and sway (seconds), independent of the state loop
  const s = t / 1000
  const bob = Math.sin(s * 1.1) * 7
  const ry = -9 + Math.sin(s * 0.55) * 2.5, rx = 7 + Math.sin(s * 0.8 + 1) * 1.5

  return (
    <div ref={box} className="live-wrap" role="img" aria-label="Mako range card for BTC on 20 Dec 2026, switching between the 07:30 read (next 4h Breakout likely) and the 22:30 read after the flush (next 4h Expanded)">
      <Fit w={440} h={560}>
        <div className="h-full flex flex-col items-center justify-center" style={{ perspective: 1300 }}>
          <div style={{ width: 372, transform: `translateY(${bob.toFixed(2)}px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`, transformStyle: "preserve-3d" }}>
            <div className="ds-panel p-4 relative overflow-hidden" style={{ boxShadow: "inset 0 1px 0 0 rgba(255,255,255,0.06), 0 50px 80px -28px rgba(11,18,32,0.55), 0 20px 36px -20px rgba(11,18,32,0.45)" }}>
              <div className="absolute inset-0 pointer-events-none" style={{ background: glow }} />
              <div className="relative">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="ds-label mb-1">Next 4h · range</div>
                    <Swap a={A.title} b={B.title} k={k} className="text-[24px] font-semibold tracking-[-0.02em] leading-[1.05]" style={{ color: col }} />
                  </div>
                  <div className="text-right shrink-0">
                    <div className="ds-num text-[24px] font-semibold leading-none" style={{ color: col }}>≈{rng(mix(A.mid, B.mid, k))}%</div>
                    <div className="ds-label mt-1">expected range</div>
                    <div className="ds-micro mt-0.5">usual ≈ {rng(mix(A.usual, B.usual, k))}%</div>
                  </div>
                </div>
                <div className="ds-num text-[12px] text-txt-secondary mt-1.5 whitespace-nowrap">
                  Runs ≥ ½ range past an edge: <span style={{ color: col }}>{pct(mix(A.run, B.run, k))}</span> · usual 37%
                </div>
                <div className="grid mt-2">
                  <p className="text-[13px] text-txt-primary leading-[1.45]" style={{ gridArea: "1/1", opacity: 1 - k }}>{A.line}</p>
                  <p aria-hidden className="text-[13px] text-txt-primary leading-[1.45]" style={{ gridArea: "1/1", opacity: k }}>{B.line}</p>
                </div>

                <div className="mt-5">
                  <div className="flex justify-between ds-micro mb-1.5">
                    <span>4h low · <span className="ds-num text-txt-secondary">{pct(mix(A.pDown, B.pDown, k))}</span> taken</span>
                    <span><span className="ds-num text-txt-secondary">{pct(mix(A.pUp, B.pUp, k))}</span> taken · 4h high</span>
                  </div>
                  <div className="relative h-2 rounded-full bg-elevated">
                    <div className="absolute inset-y-0 left-0 w-[12%] rounded-l-full bg-white/[0.06]" />
                    <div className="absolute inset-y-0 right-0 w-[12%] rounded-r-full bg-white/[0.06]" />
                    <div className="absolute -top-[3px] w-[3px] h-[14px] rounded-full bg-txt-primary" style={{ left: `calc(${mix(A.pos, B.pos, k) * 100}% - 1.5px)` }} />
                  </div>
                  <div className="flex justify-between mt-1.5 ds-num text-[12px] text-txt-primary">
                    <span>{px(lo)}</span>
                    <span className="text-txt-muted">{mix(A.wide, B.wide, k).toFixed(2)}% wide</span>
                    <span>{px(hi)}</span>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2">
                  <div className="rounded-[8px] bg-void border border-border px-2.5 py-2">
                    <div className="ds-label text-[11px] whitespace-nowrap truncate">An edge taken out</div>
                    <div className="ds-num text-[13px] text-txt-primary mt-0.5">{pct(mix(A.any, B.any, k))} · usual 72%</div>
                  </div>
                  <div className="rounded-[8px] bg-void border border-border px-2.5 py-2">
                    <div className="ds-label text-[11px] whitespace-nowrap truncate">Recent vol</div>
                    <Swap a={A.vol} b={B.vol} k={k} className="ds-num text-[13px] text-txt-primary mt-0.5" />
                  </div>
                </div>

                <div className="mt-2 rounded-[8px] border border-border bg-void px-2.5 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="ds-label text-[11px]">Next 1h · range</div>
                      <div className="grid text-[12.5px] font-medium">
                        <span style={{ gridArea: "1/1", opacity: 1 - k, color: A.h1Color }}>{A.h1Title}</span>
                        <span aria-hidden style={{ gridArea: "1/1", opacity: k, color: B.h1Color }}>{B.h1Title}</span>
                      </div>
                    </div>
                    <div className="text-right ds-num text-[11.5px] text-txt-secondary leading-[1.4]">
                      <div><span className="text-txt-primary">≈{rng(mix(A.h1Mid, B.h1Mid, k))}%</span> expected</div>
                      <div>{px(mix(A.h1Lo, B.h1Lo, k))} – {px(mix(A.h1Hi, B.h1Hi, k))}</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
          {/* soft ground shadow that breathes with the bob */}
          <div aria-hidden style={{ width: 300, height: 26, marginTop: 26, borderRadius: "50%", background: "radial-gradient(closest-side, rgba(11,18,32,0.22), transparent)", transform: `scale(${(1 - bob / 90).toFixed(3)})`, opacity: 0.9 - bob / 40 }} />
          <div className="grid mt-1 text-[12px] font-medium" style={{ color: "#6B7280" }}>
            <span style={{ gridArea: "1/1", textAlign: "center", opacity: 1 - k }}>{A.when}</span>
            <span aria-hidden style={{ gridArea: "1/1", textAlign: "center", opacity: k }}>{B.when}</span>
          </div>
        </div>
      </Fit>
    </div>
  )
}
