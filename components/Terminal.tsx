"use client"
import dynamic from "next/dynamic"
import { useEffect, useRef, useState } from "react"
import { Ico, type IconName } from "@/components/terminal-icons"
import type { Ind, Tf } from "@/components/TerminalChart"

const Chart = dynamic(() => import("@/components/TerminalChart"), { ssr: false })

// The app's Terminal (Bias open, order book hidden): same layout, sizes, icons and wording as app.makoapp.xyz.
// One real moment, BTC on 24 Dec 2026 at 18:30 IST (a fixed snapshot, not live). The range read is the app's own regime code
// on candles up to 18:30 and equals the recorder's row; flow is summed from the recorder's bars; OI reads follow engine.ts.
const TFS: Tf[] = ["5m", "15m", "30m", "1h"]
type Win = "5m" | "15m" | "1h"
const WIN: Record<Tf, Win> = { "5m": "5m", "15m": "15m", "30m": "15m", "1h": "1h" }
const FLOW: Record<Win, { net: string; share: number; read: string }> = {
  "5m": { net: "+$3.98M", share: 47, read: "OI barely changed — moves are not being driven by new positions." },
  "15m": { net: "+$4.64M", share: 34, read: "Price up with rising OI — new longs are opening." },
  "1h": { net: "+$14.61M", share: 26, read: "Price up with rising OI — new longs are opening." },
}
const TOOLS: (IconName | "fib" | "xabcd" | "sep")[] = ["cursor", "line", "fib", "xabcd", "frvp", "brush", "rect", "arrow", "text", "ruler", "sep", "magnet", "stay", "trash"]
const DRAWN = { fib: ["M3 4h14M3 8h14M3 12h14M3 16h14", "M5 16L15 4"], xabcd: ["M2 14L6 4L10 11L14 6L18 16", "M2 14L10 11M10 11L18 16"] }

function Tool({ n }: { n: (typeof TOOLS)[number] }) {
  if (n === "sep") return <hr />
  if (n === "fib" || n === "xabcd")
    return <span><svg width="21" height="21" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d={DRAWN[n][0]} /><path d={DRAWN[n][1]} strokeDasharray="1.5 2" strokeWidth="1" /></svg></span>
  return <span data-on={n === "cursor" || undefined}><Ico n={n} size={21} /></span>
}
const Stat = ({ k, v, c, up }: { k: string; v: string; c: string; up?: boolean }) => <div className={c} data-up={up || undefined}><dt>{k}</dt><dd>{v}</dd></div>

export default function Terminal({ active, onView }: { active: boolean; onView: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null), menu = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [tf, setTf] = useState<Tf>("5m")
  const [ind, setInd] = useState<Record<Ind, "on" | "hidden" | "off">>({ vwap: "on", vpvr: "on" })
  const [bias, setBias] = useState(true)
  const [open, setOpen] = useState(false)
  const [scale, setScale] = useState<"normal" | "pct" | "log">("normal")
  const [reset, setReset] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el || !active || near) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect() } }, { rootMargin: "700px 0px" })
    io.observe(el)
    return () => io.disconnect()
  }, [active, near])
  useEffect(() => {
    if (!open) return
    const out = (e: PointerEvent) => { if (!menu.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false) }
    addEventListener("pointerdown", out); addEventListener("keydown", esc)
    return () => { removeEventListener("pointerdown", out); removeEventListener("keydown", esc) }
  }, [open])
  const ti = active ? 0 : -1, win = WIN[tf], f = FLOW[win]
  const count = Object.values(ind).filter((v) => v !== "off").length

  return (
    <div ref={box} className="tm">
      <div className="tm-app">
        <div className="tm-rail">
          <img src="/mako-star.webp" alt="" width={28} height={28} />
          <span aria-hidden="true"><Ico n="search" />Search</span>
          <hr />
          <button type="button" tabIndex={ti} onClick={() => onView("screener")}><Ico n="screener" />Screener</button>
          <span data-on=""><Ico n="terminal" />Terminal</span>
          <button type="button" tabIndex={ti} onClick={() => onView("analytics")}><Ico n="analytics" />Analytics</button>
          <div aria-hidden="true"><Ico n="help" /><b>S</b><small>Beta</small></div>
        </div>

        <div className="tm-main">
          <div className="tm-panel tm-bar">
            <div className="tm-coin"><img src="/coins/BTC.webp" alt="" width={22} height={22} /><b>BTC</b><small>-PERP</small><Ico n="caret" size={14} /></div>
            <div className="tm-px"><b>48,491</b><span>+2.66%</span></div>
            <hr />
            <dl>
              <Stat c="tm-wide" k="24h change" v="+1,256.00" up />
              <Stat c="tm-wide" k="Mark" v="48,497" />
              <Stat c="" k="24h volume" v="$2.05B" />
              <Stat c="" k="Open interest" v="$2.39B" />
              <Stat c="" k="Funding 8h / countdown" v="+0.0100%  30:00" />
              <Stat c="tm-wide" k="Vol · IV / RV" v="63 / 89" />
            </dl>
            <div className="tm-pills">
              <span aria-hidden="true"><Ico n="setups" size={16} />Setups<Ico n="caret" size={12} /></span>
              <span aria-hidden="true"><Ico n="book" size={16} />Book</span>
              <button type="button" tabIndex={ti} aria-pressed={bias} onClick={() => setBias((v) => !v)}><i><Ico n="bias" size={16} /></i>Bias</button>
            </div>
          </div>

          <div className="tm-body" data-bias={bias || undefined}>
            <section className="tm-panel tm-chart" aria-label="BTC chart, a snapshot from 24 December 2026">
              <div className="tm-tools">
                <div className="tm-tfs" role="group" aria-label="Timeframe" style={{ "--i": TFS.indexOf(tf) } as React.CSSProperties}>
                  {TFS.map((t) => <button key={t} type="button" tabIndex={ti} aria-pressed={t === tf} onClick={() => setTf(t)}>{t}</button>)}
                </div>
                <hr />
                <span className="tm-type" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.12" strokeLinecap="round"><path d="M5 2v2.5M5 11v3M11 1.5v3.5M11 10v4" /><rect x="3.3" y="4.5" width="3.4" height="6.5" rx="0.6" fill="currentColor" /><rect x="9.3" y="5" width="3.4" height="5" rx="0.6" fill="currentColor" /></svg></span>
                <hr className="tm-type" />
                <div ref={menu} className="tm-menu">
                  <button type="button" tabIndex={ti} aria-expanded={open} onClick={() => setOpen((v) => !v)}><Ico n="ind" size={18} />Indicators{count > 0 && <small>{count}</small>}</button>
                  {open && (
                    <div role="group" aria-label="Indicators">
                      {([["vwap", "VWAP", "Average price by volume, from the start of each day"], ["vpvr", "Volume profile", "Visible range · POC and value area"]] as const).map(([id, name, desc]) => (
                        <button key={id} type="button" role="switch" aria-checked={ind[id] !== "off"} onClick={() => setInd((s) => ({ ...s, [id]: s[id] === "off" ? "on" : "off" }))}><span>{name}<small>{desc}</small></span><i>{ind[id] !== "off" && <Ico n="check" size={13} />}</i></button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="tm-scale">
                  <button type="button" tabIndex={ti} aria-label="Percentage scale" aria-pressed={scale === "pct"} onClick={() => setScale((s) => (s === "pct" ? "normal" : "pct"))}>%</button>
                  <button type="button" tabIndex={ti} aria-label="Logarithmic scale" aria-pressed={scale === "log"} onClick={() => setScale((s) => (s === "log" ? "normal" : "log"))}>log</button>
                  <button type="button" tabIndex={ti} aria-label="Reset chart view" className="tm-sq" onClick={() => { setScale("normal"); setReset((n) => n + 1) }}><Ico n="reset" size={18} /></button>
                  <hr />
                  <span className="tm-sq" aria-hidden="true"><Ico n="cam" size={18} /></span>
                  <span className="tm-sq" aria-hidden="true"><Ico n="gear" size={18} /></span>
                </div>
              </div>
              <div className="tm-plot">
                <div className="tm-draw" aria-hidden="true">{TOOLS.map((n) => <Tool key={n} n={n} />)}</div>
                <div className="tm-view">{near && <Chart tf={tf} ind={ind} setInd={(id, v) => setInd((s) => ({ ...s, [id]: v }))} scale={scale} reset={reset} />}</div>
              </div>
            </section>

            {bias && (
              <aside className="tm-side" aria-label="Bias panel">
                <section className="tm-panel tm-card" style={{ "--glow": "rgba(255,255,255,0.12)" } as React.CSSProperties}>
                  <div className="tm-row">
                    <div><p className="tm-l">Next 4h · range</p><h3>Breakout likely</h3></div>
                    <div className="tm-r"><strong>≈1.2%</strong><p className="tm-l">expected range</p><p className="tm-m">usual ≈ 1.4%</p></div>
                  </div>
                  <p className="tm-runs">Runs ≥ ½ range past an edge: <b>49%</b> · usual 37%</p>
                  <p className="tm-line">Volatility is low for this coin. Edges usually get taken out, and breaks tend to run.</p>
                  <div className="tm-row tm-m tm-odds"><span>4h low · <b>17%</b> taken</span><span><b>81%</b> taken · 4h high</span></div>
                  <div className="tm-track tm-ends"><i style={{ left: "89.9%" }} /></div>
                  <div className="tm-row tm-lohi"><span>48,030</span><span>1.06% wide</span><span>48,543</span></div>
                  <div className="tm-minis"><div><p className="tm-l">An edge taken out</p>90% · usual 72%</div><div><p className="tm-l">Recent vol</p>very quiet · 8th pct</div></div>
                </section>
                <section className="tm-panel tm-card" style={{ "--glow": "rgba(31,184,128,0.16)" } as React.CSSProperties}>
                  <div className="tm-row">
                    <div><p className="tm-l">Flow · last {win}</p><h4>Buyers aggressing</h4></div>
                    <div className="tm-r"><strong className="tm-pos">{f.net}</strong><p className="tm-l">{f.share}% of volume net buy</p></div>
                  </div>
                  <div className="tm-track tm-gauge"><i style={{ left: `${50 + Math.min(1, f.share / 40) * 50}%` }} /></div>
                  <div className="tm-row tm-m tm-sb"><span>Sellers</span><span>Balanced</span><span>Buyers</span></div>
                  <p className="tm-read">{f.read}</p>
                  <div className="tm-wins">
                    {(Object.keys(FLOW) as Win[]).map((w) => <div key={w} data-on={w === win || undefined}><small>{w}</small><strong className="tm-pos">+{FLOW[w].share}%</strong><span>Net buying</span></div>)}
                  </div>
                </section>
              </aside>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
