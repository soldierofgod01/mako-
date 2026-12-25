"use client"
import dynamic from "next/dynamic"
import { Component, useEffect, useRef, useState, type ReactNode } from "react"
import { Ico } from "@/components/terminal-icons"
import { ASKS, BIDS } from "@/components/terminal-data"
import type { Tf } from "@/components/TerminalChart"

const Chart = dynamic(() => import("@/components/TerminalChart"), { ssr: false })

/** If the chart ever fails, only the chart goes blank, never the page. */
class Guard extends Component<{ children: ReactNode }, { bad: boolean }> {
  state = { bad: false }
  static getDerivedStateFromError() { return { bad: true } }
  render() { return this.state.bad ? null : this.props.children }
}

// The app's Terminal (order book and Bias open, no indicators): same sizes, icons and wording as app.makoapp.xyz, without the nav rail and with a slimmer Bias panel.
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
/** Phones show one of these at a time. */
const PANES = ["Chart", "Book", "Bias"] as const
const size = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : v >= 100 ? v.toFixed(1) : v.toFixed(3))

/** The app's order book panel on the recorder's book. */
function Book({ ti }: { ti: number }) {
  const [usd, setUsd] = useState(false)
  const rows = 11, u = usd ? "USD" : "BTC"
  const cum = (s: typeof BIDS) => { let t = 0; return s.slice(0, rows).map((l) => { const v = usd ? l.usd : l.usd / l.px; t += v; return { px: l.px, v, t } }) }
  const asks = cum(ASKS), bids = cum(BIDS), max = Math.max(asks[rows - 1].t, bids[rows - 1].t)
  const b = BIDS.reduce((t, l) => t + l.usd, 0), a = ASKS.reduce((t, l) => t + l.usd, 0), share = Math.round((b / (a + b)) * 100)
  const row = (l: (typeof bids)[number], ask?: boolean) => <li key={l.px} data-ask={ask || undefined}><i style={{ width: `${(l.t / max) * 100}%` }} /><b>{l.px.toLocaleString("en-US")}</b><span>{size(l.v)}</span><em>{size(l.t)}</em></li>
  return (
    <section className="tm-panel tm-book" aria-label="Order book, a snapshot from 24 December 2026">
      <header><h3>Order book</h3><div role="group" aria-label="Show sizes in"><button type="button" tabIndex={ti} aria-pressed={!usd} onClick={() => setUsd(false)}>BTC</button><button type="button" tabIndex={ti} aria-pressed={usd} onClick={() => setUsd(true)}>USD</button></div></header>
      <p className="tm-cols"><span>Price</span><span>Size ({u})</span><span>Total ({u})</span></p>
      <div>
        <ul>{[...asks].reverse().map((l) => row(l, true))}</ul>
        <div className="tm-mid">
          <p><b>48,491</b><span>$10 steps</span></p>
          <div><i style={{ width: `${share}%` }} /></div>
          <p><span>Bids {share}%</span><span>Imbalance</span><span>Asks {100 - share}%</span></p>
        </div>
        <ul>{bids.map((l) => row(l))}</ul>
      </div>
    </section>
  )
}
const Stat = ({ k, v, c, up }: { k: string; v: string; c: string; up?: boolean }) => <div className={c} data-up={up || undefined}><dt>{k}</dt><dd>{v}</dd></div>

export default function Terminal({ active }: { active: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [tf, setTf] = useState<Tf>("5m")
  const [bias, setBias] = useState(true)
  const [book, setBook] = useState(true)
  const [scale, setScale] = useState<"normal" | "pct" | "log">("normal")
  const [reset, setReset] = useState(0)
  const [pane, setPane] = useState<(typeof PANES)[number]>("Chart")
  useEffect(() => {
    const el = box.current
    if (!el || !active || near) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect() } }, { rootMargin: "700px 0px" })
    io.observe(el)
    return () => io.disconnect()
  }, [active, near])
  const ti = active ? 0 : -1, win = WIN[tf], f = FLOW[win]

  return (
    <div ref={box} className="tm">
      <div className="tm-app">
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
              <button type="button" className="tm-bookbtn" tabIndex={ti} aria-pressed={book} onClick={() => setBook((v) => !v)}><Ico n="book" size={16} />Book</button>
              <button type="button" tabIndex={ti} aria-pressed={bias} onClick={() => setBias((v) => !v)}><i><Ico n="bias" size={16} /></i>Bias</button>
            </div>
          </div>

          <div className="tm-panes" role="group" aria-label="Show" style={{ "--i": PANES.indexOf(pane) } as React.CSSProperties}>
            {PANES.map((p) => <button key={p} type="button" tabIndex={ti} aria-pressed={p === pane} onClick={() => setPane(p)}>{p}</button>)}
          </div>
          <div className="tm-body" data-pane={pane} data-bias={bias || undefined} data-book={book || undefined}>
            <section className="tm-panel tm-chart" aria-label="BTC chart, a snapshot from 24 December 2026">
              <div className="tm-tools">
                <div className="tm-tfs" role="group" aria-label="Timeframe" style={{ "--i": TFS.indexOf(tf) } as React.CSSProperties}>
                  {TFS.map((t) => <button key={t} type="button" tabIndex={ti} aria-pressed={t === tf} onClick={() => setTf(t)}>{t}</button>)}
                </div>
                <hr />
                <span className="tm-type" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.12" strokeLinecap="round"><path d="M5 2v2.5M5 11v3M11 1.5v3.5M11 10v4" /><rect x="3.3" y="4.5" width="3.4" height="6.5" rx="0.6" fill="currentColor" /><rect x="9.3" y="5" width="3.4" height="5" rx="0.6" fill="currentColor" /></svg></span>
                <div className="tm-scale">
                  <button type="button" tabIndex={ti} aria-label="Percentage scale" aria-pressed={scale === "pct"} onClick={() => setScale((s) => (s === "pct" ? "normal" : "pct"))}>%</button>
                  <button type="button" tabIndex={ti} aria-label="Logarithmic scale" aria-pressed={scale === "log"} onClick={() => setScale((s) => (s === "log" ? "normal" : "log"))}>log</button>
                  <button type="button" tabIndex={ti} aria-label="Reset chart view" className="tm-sq" onClick={() => { setScale("normal"); setReset((n) => n + 1) }}><Ico n="reset" size={18} /></button>
                  <hr />
                  <span className="tm-sq" aria-hidden="true"><Ico n="cam" size={18} /></span>
                  <span className="tm-sq" aria-hidden="true"><Ico n="gear" size={18} /></span>
                </div>
              </div>
              <div className="tm-view">{near && <Guard><Chart tf={tf} scale={scale} reset={reset} /></Guard>}</div>
            </section>

            {book && <Book ti={ti} />}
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
