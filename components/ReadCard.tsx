"use client"
import { useEffect, useRef, useState } from "react"

// The hero card: one Mako card that reads three coins in turn, morphing from one read to the next.
// Every value is a real read from app.makoapp.xyz on 24 Dec 2026, 16:21 to 16:28 IST (a fixed snapshot, not live):
// BTC from the flow card, HYPE and ZEC from the 4h range card. Colours follow the app: green for net buying,
// white for Breakout likely, ice blue for Expanded.
type Num = { v: number; pre?: string; suf?: string; dec?: number; ord?: boolean }
type Read = {
  coin: string; icon: string; tone: string; glow: string
  kind: string; title: string; big: Num; under: string
  at: number; ends: [string, string, string]; line: string
  tiles: { label: string; num: Num; note: string; tone?: string }[]
  say: string
}
const GREEN = "#1fb880", WHITE = "#ededef", ICE = "#a9c7ec"
const pct = (v: number, more?: Partial<Num>): Num => ({ v, suf: "%", ...more })

const READS: Read[] = [
  {
    coin: "BTC", icon: "/coin-btc.svg", tone: GREEN, glow: "rgba(31,184,128,0.34)",
    kind: "Flow · last 15m", title: "Buyers aggressing", big: pct(27, { pre: "+" }), under: "of volume net buy",
    at: 84, ends: ["Sellers", "Balanced", "Buyers"],
    line: "Buying outweighs selling on every window, from the last 5 minutes to the last hour.",
    tiles: [
      { label: "5m", num: pct(52, { pre: "+" }), note: "Net buying", tone: GREEN },
      { label: "15m", num: pct(27, { pre: "+" }), note: "Net buying", tone: GREEN },
      { label: "1h", num: pct(14, { pre: "+" }), note: "Net buying", tone: GREEN },
    ],
    say: "BTC: buyers aggressing, 27% of volume net buy over the last 15 minutes.",
  },
  {
    coin: "HYPE", icon: "/coin-hype.svg", tone: WHITE, glow: "rgba(255,255,255,0.3)",
    kind: "Expected range · next 4h", title: "Breakout likely", big: pct(1.9, { pre: "≈", dec: 1 }), under: "usual 2.2%",
    at: 81.5, ends: ["68.904 low", "4h range", "69.899 high"],
    line: "Volatility is low for this coin. Edges usually get taken out, and breaks tend to run.",
    tiles: [
      { label: "Edge taken out", num: pct(84), note: "Usual 72%" },
      { label: "Breaks run far", num: pct(49), note: "Usual 37%" },
      { label: "Recent vol", num: { v: 4, ord: true }, note: "Very quiet" },
    ],
    say: "HYPE: breakout likely, about 1.9% expected range over the next 4 hours.",
  },
  {
    coin: "ZEC", icon: "/coin-zec.svg", tone: ICE, glow: "rgba(150,195,250,0.42)",
    kind: "Expected range · next 4h", title: "Expanded", big: pct(4.2, { pre: "≈", dec: 1 }), under: "usual 3.5%",
    at: 74.6, ends: ["719.40 low", "4h range", "765.97 high"],
    line: "Volatility is high for this coin. The next range is usually narrower, but moves stay large.",
    tiles: [
      { label: "Edge taken out", num: pct(62), note: "Usual 72%" },
      { label: "Breaks run far", num: pct(26), note: "Usual 37%" },
      { label: "Recent vol", num: { v: 87, ord: true }, note: "Hot" },
    ],
    say: "ZEC: expanded, about 4.2% expected range over the next 4 hours.",
  },
]
const FIRST = 1500 // the first change comes early, so people see it before they scroll
const HOLD = 2400
const MOVE = 650 // ms, one clock for the numbers; the marker, pill, colours and glow match it in CSS

const nth = (n: number) => (n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th")
const show = (n: Num, v = n.v) => {
  const t = v.toFixed(n.dec ?? 0)
  return `${n.pre ?? ""}${t}${n.ord ? `${nth(+t)} pct` : n.suf ?? ""}`
}

/** All texts share one spot and cross-fade. A text two reads have in common stays put. */
function Swap({ i, of }: { i: number; of: string[] }) {
  return <span className="sw">{[...new Set(of)].map((t) => <span key={t} data-on={t === of[i] || undefined}>{t}</span>)}</span>
}

/** Counts from the value on screen to the next one. */
function Count({ n, color }: { n: Num; color: string }) {
  const el = useRef<HTMLSpanElement>(null)
  const at = useRef(n.v)
  useEffect(() => {
    const from = at.current
    const put = (v: number) => { at.current = v; if (el.current) el.current.textContent = show(n, v) }
    if (from === n.v || matchMedia("(prefers-reduced-motion: reduce)").matches) return put(n.v)
    let raf = 0
    const t0 = performance.now()
    const tick = (t: number) => {
      const p = Math.max(0, Math.min(1, (t - t0) / MOVE))
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2
      put(p === 1 ? n.v : from + (n.v - from) * e)
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [n])
  // The first text is fixed; after that only the effect writes to it.
  const [first] = useState(() => show(n))
  return <span ref={el} className="rd-n" style={{ color }}>{first}</span>
}

export default function ReadCard() {
  const box = useRef<HTMLDivElement>(null)
  const hold = useRef(false)
  const fresh = useRef(true)
  const [i, go] = useState(0)

  // Moves on every 2.4s while on screen; waits while the pointer or keyboard focus is on the card.
  useEffect(() => {
    const el = box.current
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    let seen = false, left = fresh.current ? FIRST : HOLD
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting }, { threshold: 0.4 })
    io.observe(el)
    const id = setInterval(() => {
      if (!seen || hold.current || document.hidden) return
      left -= 100
      if (left > 0) return
      fresh.current = false
      go((a) => (a + 1) % READS.length)
    }, 100)
    return () => { io.disconnect(); clearInterval(id) }
  }, [i])

  const all = <T,>(f: (r: Read) => T) => READS.map(f)
  return (
    <div
      ref={box}
      className="rc rd"
      role="group"
      aria-label="Example Mako reads"
      onPointerEnter={(e) => { if (e.pointerType === "mouse") hold.current = true }}
      onPointerLeave={() => { hold.current = false }}
      onFocus={(e) => { if (e.target.matches(":focus-visible")) hold.current = true }}
      onBlur={() => { hold.current = false }}
    >
      {READS.map((r, k) => (
        <span key={r.coin} className="rd-glow" data-on={k === i || undefined} style={{ background: `radial-gradient(115% 78% at 86% -10%, ${r.glow}, transparent 68%)` }} />
      ))}
      <div className="rd-top">
        <div className="rd-coins">
          <span className="rd-pill" style={{ transform: `translateX(${i * 100}%)` }} />
          {READS.map((r, k) => (
            <button key={r.coin} type="button" className="rd-coin" aria-pressed={k === i} aria-label={r.say} onClick={() => { fresh.current = false; go(k) }}>
              <img src={r.icon} alt="" width={20} height={20} />
              {r.coin}
            </button>
          ))}
        </div>
      </div>
      <div aria-hidden="true">
        <div className="rc-row">
          <div>
            <div className="rc-l"><Swap i={i} of={all((r) => r.kind)} /></div>
            <div className="rc-big rd-title" style={{ color: READS[i].tone === GREEN ? WHITE : READS[i].tone }}><Swap i={i} of={all((r) => r.title)} /></div>
          </div>
          <div className="rc-r">
            <div className="rc-big"><Count n={READS[i].big} color={READS[i].tone} /></div>
            <div className="rc-m"><Swap i={i} of={all((r) => r.under)} /></div>
          </div>
        </div>
        <div className="rc-bar"><i style={{ left: `${READS[i].at}%` }} /></div>
        <div className="rd-ends rc-m">
          {[0, 1, 2].map((n) => <Swap key={n} i={i} of={all((r) => r.ends[n])} />)}
        </div>
        <p className="rc-line"><Swap i={i} of={all((r) => r.line)} /></p>
        <div className="rd-tiles">
          {[0, 1, 2].map((n) => (
            <div key={n} className="rc-tile">
              <div className="rc-l"><Swap i={i} of={all((r) => r.tiles[n].label)} /></div>
              <div className="rc-v"><Count n={READS[i].tiles[n].num} color={READS[i].tiles[n].tone ?? WHITE} /></div>
              <Swap i={i} of={all((r) => r.tiles[n].note)} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
