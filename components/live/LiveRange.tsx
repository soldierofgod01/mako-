"use client"
import { useRef } from "react"
import Fit from "./Fit"
import { usePlay, useProgress } from "./usePlay"

// The Terminal's range card (app: components/bias/regime-card.tsx), on BTC's real read from
// 20 Dec 2026 ~22:30 IST (just after a ~$1.1k flush: 4h Expanded, 1h Breakout likely).
// When the card lands: the glow comes up, the expected range counts up, the range bar fills
// and price slides to where it sits in the range.

const R4 = { state: "expanded", pct: 0.99, rangeHi: 47405, rangeLo: 45936, bandLo: 1.25, bandHi: 2.35, usualPct: 1.46, pUp: 0.23, pDown: 0.36, pAny: 0.54, base: 0.72, lastClose: 46551 }
const R1 = { rangeHi: 46589, rangeLo: 46307, bandLo: 0.63, bandHi: 1.13 }
const ICE = "#A9C7EC"
const rng = (x: number) => x.toFixed(x < 1 ? 2 : 1)
const pctTxt = (p: number) => `${Math.round(p * 100)}%`
const fmt = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 0 })
const ease = (t: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3)
const mid4 = Math.sqrt(R4.bandLo * R4.bandHi), mid1 = Math.sqrt(R1.bandLo * R1.bandHi)

export default function LiveRange({ landed }: { landed?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const play = usePlay(landed, box)
  const p = useProgress(play, 1500)
  const k = play ? p : 0
  const e = ease(k / 0.75)              // numbers + bar
  const pos = (R4.lastClose - R4.rangeLo) / (R4.rangeHi - R4.rangeLo)
  const glow = `radial-gradient(120% 70% at 85% -10%, rgba(169,199,236,${(0.12 * ease(k / 0.6)).toFixed(3)}), transparent 65%)`
  return (
    <div ref={box} className="live-wrap" role="img" aria-label="Mako range card for BTC: next 4 hours Expanded, about 1.7% expected range against a usual 1.5%; next hour Breakout likely">
      <Fit w={372} h={430}>
        <div key={play} className={play ? "" : "live-paused"}>
          <div className="ds-panel p-4 relative overflow-hidden">
            <div className="absolute inset-0 pointer-events-none" style={{ background: glow }} />
            <div className="relative">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 mako-rise">
                  <div className="ds-label mb-1">Next 4h · range</div>
                  <div className="text-[24px] font-semibold tracking-[-0.02em] leading-[1.05]" style={{ color: ICE }}>Expanded</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="ds-num text-[24px] font-semibold leading-none" style={{ color: ICE }}>≈{rng(mid4 * e)}%</div>
                  <div className="ds-label mt-1">expected range</div>
                  <div className="ds-micro mt-0.5">usual ≈ {rng(R4.usualPct)}%</div>
                </div>
              </div>
              <div className="ds-num text-[12px] text-txt-secondary mt-1.5 whitespace-nowrap mako-rise" style={{ animationDelay: "120ms" }}>
                Runs ≥ ½ range past an edge: <span style={{ color: ICE }}>26%</span> · usual 37%
              </div>
              <p className="text-[13px] text-txt-primary mt-2 leading-[1.45] mako-rise" style={{ animationDelay: "180ms" }}>
                Volatility is high for this coin. The next range is usually narrower, but moves stay large.
              </p>

              <div className="mt-5">
                <div className="flex justify-between ds-micro mb-1.5">
                  <span>4h low · <span className="ds-num text-txt-secondary">{pctTxt(R4.pDown * e)}</span> taken</span>
                  <span><span className="ds-num text-txt-secondary">{pctTxt(R4.pUp * e)}</span> taken · 4h high</span>
                </div>
                <div className="relative h-2 rounded-full bg-elevated overflow-visible">
                  <div className="absolute inset-y-0 left-0 rounded-l-full bg-white/[0.06]" style={{ width: `${12 * e}%` }} />
                  <div className="absolute inset-y-0 right-0 rounded-r-full bg-white/[0.06]" style={{ width: `${12 * e}%` }} />
                  <div className="absolute -top-[3px] w-[3px] h-[14px] rounded-full bg-txt-primary" style={{ left: `calc(${pos * e * 100}% - 1.5px)`, opacity: k > 0 ? 1 : 0 }} />
                </div>
                <div className="flex justify-between mt-1.5 ds-num text-[12px] text-txt-primary">
                  <span>{fmt(R4.rangeLo)}</span>
                  <span className="text-txt-muted">{(((R4.rangeHi - R4.rangeLo) / R4.lastClose) * 100).toFixed(2)}% wide</span>
                  <span>{fmt(R4.rangeHi)}</span>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2">
                <div className="rounded-[8px] bg-void border border-border px-2.5 py-2 mako-rise" style={{ animationDelay: "260ms" }}>
                  <div className="ds-label text-[11px] whitespace-nowrap truncate">An edge taken out</div>
                  <div className="ds-num text-[13px] text-txt-primary mt-0.5">{pctTxt(R4.pAny)} · usual {pctTxt(R4.base)}</div>
                </div>
                <div className="rounded-[8px] bg-void border border-border px-2.5 py-2 mako-rise" style={{ animationDelay: "320ms" }}>
                  <div className="ds-label text-[11px] whitespace-nowrap truncate">Recent vol</div>
                  <div className="ds-num text-[13px] text-txt-primary mt-0.5">very hot · 99th pct</div>
                </div>
              </div>

              <div className="mt-2 rounded-[8px] border border-border bg-void px-2.5 py-2 mako-rise" style={{ animationDelay: "400ms" }}>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="ds-label text-[11px]">Next 1h · range</div>
                    <div className="text-[12.5px] font-medium text-txt-primary">Breakout likely</div>
                  </div>
                  <div className="text-right ds-num text-[11.5px] text-txt-secondary leading-[1.4]">
                    <div><span className="text-txt-primary">≈{rng(mid1)}%</span> expected</div>
                    <div>{fmt(R1.rangeLo)} – {fmt(R1.rangeHi)}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Fit>
    </div>
  )
}
