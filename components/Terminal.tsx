"use client"
import dynamic from "next/dynamic"
import { useEffect, useRef, useState } from "react"
import type { Tf } from "@/components/TerminalChart"

const Chart = dynamic(() => import("@/components/TerminalChart"), { ssr: false })

// The app's Terminal with the Bias panel open, on one real moment: BTC, 24 Dec 2026, 18:30 IST (a fixed snapshot, not live).
// Range read: the app's own regime code on candles up to 18:30, equal to what the recorder logged then. Flow: the recorder's 18:29 read.
const TFS: Tf[] = ["5m", "15m", "1h"]
const FLOW = { "5m": 0.51, "15m": 0.36, "1h": 0.26 } as const
type Win = keyof typeof FLOW
const STATS: [string, string, string?][] = [["24h change", "+1,256", "up"], ["24h volume", "$2.05B"], ["Open interest", "$2.39B"], ["Funding 8h", "+0.0100%"], ["Vol · IV / RV", "63 / 89"]]
const I = ({ d, size = 20 }: { d: string; size?: number }) => <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>

export default function Terminal({ active, onView }: { active: boolean; onView: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [tf, setTf] = useState<Tf>("5m")
  const [vwap, setVwap] = useState(true)
  const [profile, setProfile] = useState(true)
  const [edges, setEdges] = useState(false)
  const [win, setWin] = useState<Win>("15m")
  useEffect(() => {
    const el = box.current
    if (!el || !active || near) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect() } }, { rootMargin: "700px 0px" })
    io.observe(el)
    return () => io.disconnect()
  }, [active, near])
  const share = Math.round(FLOW[win] * 100)
  const tab = active ? 0 : -1
  return (
    <div ref={box} className="tm">
      <div className="tm-rail">
        <img src="/mako-star.webp" alt="" width={26} height={26} />
        <button type="button" tabIndex={tab} onClick={() => onView("screener")}><I d="M3 4.5h14v4H3zM3 11.5h14v4H3z" />Screener</button>
        <span data-on=""><I d="M2.5 10.5h3l2.5-6 4 11 2.5-5h3" />Terminal</span>
        <button type="button" tabIndex={tab} onClick={() => onView("analytics")}><I d="M2.5 16.5h15M4 16.5v-5h3v5M8.5 16.5v-8h3v8M13 16.5v-12h3v12" />Analytics</button>
      </div>
      <div className="tm-main">
        <div className="tm-bar">
          <span className="an-coin"><img src="/coins/BTC.webp" alt="" width={22} height={22} />BTC<i>-PERP</i></span>
          <div className="tm-px"><b>48,491</b><small>+2.66%</small></div>
          <dl>{STATS.map(([k, v, up]) => <div key={k}><dt>{k}</dt><dd data-up={up}>{v}</dd></div>)}</dl>
        </div>
        <div className="tm-body">
          <section className="tm-chart" aria-label="BTC chart, a snapshot from 24 December 2026">
            <div className="tm-tools">
              <div role="group" aria-label="Timeframe">{TFS.map((t) => <button key={t} type="button" tabIndex={tab} aria-pressed={t === tf} onClick={() => setTf(t)}>{t}</button>)}</div>
              <div role="group" aria-label="Indicators" className="tm-ind">
                <button type="button" tabIndex={tab} aria-pressed={vwap} onClick={() => setVwap((v) => !v)}>VWAP</button>
                <button type="button" tabIndex={tab} aria-pressed={profile} onClick={() => setProfile((v) => !v)}><span className="tm-w">Volume&nbsp;</span><span className="tm-p">profile</span></button>
              </div>
            </div>
            <div className="tm-plot">{near && <Chart tf={tf} showVwap={vwap} showProfile={profile} edges={edges} />}</div>
          </section>
          <div className="tm-bias">
            <section className="tm-card tm-range" onPointerEnter={(e) => { if (e.pointerType === "mouse") setEdges(true) }} onPointerLeave={() => setEdges(false)}>
              <div className="tm-head"><div><small>Next 4h · range</small><h3>Breakout likely</h3></div><div><strong>≈1.2%</strong><small>expected range</small></div></div>
              <p>Volatility is low for this coin. Edges usually get taken out, and breaks tend to run.</p>
              <div className="tm-ends"><span>4h low · <b>17%</b> taken</span><span><b>81%</b> taken · 4h high</span></div>
              <div className="tm-track"><i style={{ left: "89.9%" }} /></div>
              <div className="tm-ends tm-px2"><span>48,030</span><span>48,543</span></div>
              <div className="tm-minis"><div><small>An edge taken out</small><b>90% · usual 72%</b></div><div><small>Recent vol</small><b>very quiet · 8th pct</b></div></div>
            </section>
            <section className="tm-card tm-flow">
              <div className="tm-head"><div><small>Flow · last {win}</small><h4>Buyers aggressing</h4></div><div><strong>+{share}%</strong><small>of volume net buy</small></div></div>
              <div className="tm-track tm-mid"><i style={{ left: `${50 + Math.min(1, FLOW[win] / 0.4) * 49}%` }} /></div>
              <div className="tm-ends"><span>Sellers</span><span>Balanced</span><span>Buyers</span></div>
              <div className="tm-wins" role="group" aria-label="Flow window">
                {(Object.keys(FLOW) as Win[]).map((w) => <button key={w} type="button" tabIndex={tab} aria-pressed={w === win} onClick={() => setWin(w)}><small>{w}</small><b>+{Math.round(FLOW[w] * 100)}%</b><span>Net buying</span></button>)}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}
