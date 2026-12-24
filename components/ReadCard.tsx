"use client"
import { useEffect, useRef, useState } from "react"

// The hero card: one Mako card that reads three coins in turn.
// Every value is a real read from app.makoapp.xyz, all taken 24 Dec 2026, 16:21 IST (a fixed snapshot, not live):
// BTC from the flow card (recorder), HYPE from the 4h range card, PUMP from the Screener (Crowded longs screen).
type Read = {
  coin: string; icon: string; tone: "up" | "plain" | "warn"; glow: string
  kind: string; title: string; big: string; under: string
  at: number; ends: [string, string, string]; line: string
  tiles: [string, string, string, boolean?][] // label, value, note, coloured
  say: string
}

const READS: Read[] = [
  {
    coin: "BTC", icon: "/coin-btc.svg", tone: "up", glow: "rgba(31,184,128,0.3)",
    kind: "Flow · last 15m", title: "Buyers aggressing", big: "+27%", under: "of volume net buy",
    at: 84, ends: ["Sellers", "Balanced", "Buyers"],
    line: "Buying outweighs selling on every window, from the last 5 minutes to the last hour.",
    tiles: [["5m", "+52%", "Net buying", true], ["15m", "+27%", "Net buying", true], ["1h", "+14%", "Net buying", true]],
    say: "BTC: buyers aggressing, 27% of volume net buy over the last 15 minutes.",
  },
  {
    coin: "HYPE", icon: "/coin-hype.svg", tone: "plain", glow: "rgba(255,255,255,0.15)",
    kind: "Expected range · next 4h", title: "Breakout likely", big: "≈1.9%", under: "usual 2.2%",
    at: 76.7, ends: ["68.904 low", "4h range", "69.899 high"],
    line: "Volatility is low for this coin. Edges usually get taken out, and breaks tend to run.",
    tiles: [["Edge taken out", "84%", "Usual 72%"], ["Breaks run far", "49%", "Usual 37%"], ["Recent vol", "4th pct", "Very quiet"]],
    say: "HYPE: breakout likely, about 1.9% expected range over the next 4 hours.",
  },
  {
    coin: "PUMP", icon: "/coin-pump.webp", tone: "warn", glow: "rgba(233,180,76,0.26)",
    kind: "Positioning · now", title: "Crowded longs", big: "59% APR", under: "longs pay shorts",
    at: 87, ends: ["Shorts pay", "Balanced", "Longs pay"],
    line: "Longs are paying up to stay in while open interest builds. The best wallets lean the other way.",
    tiles: [["Funding 8h", "0.054%", "Longs pay", true], ["OI, 24h", "+16%", "Building"], ["Best wallets", "65%", "Net short"]],
    say: "PUMP: crowded longs, paying 59% a year in funding while the best wallets are net short.",
  },
]
const HOLD = 4000
const tone = { up: "rc-up", plain: "", warn: "rc-warn" }

/** All three texts share one spot; the current one fades in. */
function Swap({ i, of }: { i: number; of: string[] }) {
  return <span className="sw">{of.map((t, k) => <span key={k} data-on={k === i || undefined}>{t}</span>)}</span>
}

/** Same for numbers, but each character rolls. */
function Roll({ i, prev, of, cls }: { i: number; prev: number; of: string[]; cls: string[] }) {
  return (
    <span className="sw">
      {of.map((t, k) => (
        <span key={k} className={`roll ${cls[k]}`} data-on={k === i || undefined} data-past={(k === prev && k !== i) || undefined}>
          {[...t].map((ch, c) => <i key={c} style={{ "--c": c } as React.CSSProperties}>{ch}</i>)}
        </span>
      ))}
    </span>
  )
}

export default function ReadCard() {
  const box = useRef<HTMLDivElement>(null)
  const hold = useRef(false)
  const [[i, prev], go] = useState([0, 0])
  const pick = (k: number) => go(([a, b]) => (k === a ? [a, b] : [k, a]))

  // Moves on every 4s while on screen; waits while the pointer or keyboard focus is on the card.
  useEffect(() => {
    const el = box.current
    if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    let seen = false, left = HOLD
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting }, { threshold: 0.4 })
    io.observe(el)
    const id = setInterval(() => {
      if (!seen || hold.current || document.hidden) return
      left -= 200
      if (left <= 0) go(([a]) => [(a + 1) % READS.length, a])
    }, 200)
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
        <span key={r.coin} className="rd-glow" data-on={k === i || undefined} style={{ background: `radial-gradient(110% 65% at 88% -8%, ${r.glow}, transparent 65%)` }} />
      ))}
      <div className="rd-top">
        <div className="rd-coins">
          {READS.map((r, k) => (
            <button key={r.coin} type="button" className="rd-coin" aria-pressed={k === i} aria-label={r.say} onClick={() => pick(k)}>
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
            <div className="rc-big"><Swap i={i} of={all((r) => r.title)} /></div>
          </div>
          <div className="rc-r">
            <div className="rc-big"><Roll i={i} prev={prev} of={all((r) => r.big)} cls={all((r) => tone[r.tone])} /></div>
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
              <div className="rc-l"><Swap i={i} of={all((r) => r.tiles[n][0])} /></div>
              <div className="rc-v"><Roll i={i} prev={prev} of={all((r) => r.tiles[n][1])} cls={all((r) => (r.tiles[n][3] ? tone[r.tone] : ""))} /></div>
              <Swap i={i} of={all((r) => r.tiles[n][2])} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
