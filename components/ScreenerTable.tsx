"use client"
import { useEffect, useMemo, useRef, useState } from "react"
import { ROWS, type Row } from "@/components/screener-rows"

// The app's Screener table as real text. It re-sorts itself while on screen; click a heading to sort it yourself.
type Key = "h1" | "h4" | "h24" | "vol" | "oi" | "oi4" | "fund"
const SHOWN = 9
const TURNS: Key[] = ["vol", "h24", "oi4"]

const usd = (m: number) => (m >= 1000 ? `$${(m / 1000).toFixed(2)}B` : `$${m.toFixed(1)}M`)
const pct = (v: number) => <span className={v < 0 ? "sc-dn" : "sc-up"}>{`${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(2)}%`}</span>
const COLS: { id: Key; label: string; cell: (r: Row) => React.ReactNode }[] = [
  { id: "h1", label: "1h", cell: (r) => pct(r.h1) },
  { id: "h4", label: "4h", cell: (r) => pct(r.h4) },
  { id: "h24", label: "24h", cell: (r) => pct(r.h24) },
  { id: "vol", label: "Volume 24h", cell: (r) => usd(r.vol) },
  { id: "oi", label: "Open interest", cell: (r) => usd(r.oi) },
  { id: "oi4", label: "OI 4h", cell: (r) => pct(r.oi4) },
  { id: "fund", label: "Funding 8h", cell: (r) => <span className="sc-mut">{`${r.fund < 0 ? "−" : "+"}${Math.abs(r.fund).toFixed(4)}%`}</span> },
]

function Line({ v }: { v: number[] }) {
  const d = v.map((y, i) => `${i ? "L" : "M"}${((i / (v.length - 1)) * 104).toFixed(1)},${(2 + (1 - y / 99) * 26).toFixed(1)}`).join("")
  return (
    <svg viewBox="0 0 104 30" width={104} height={30} aria-hidden="true">
      <path d={`${d}L104,30L0,30Z`} fill="url(#sc-fill)" />
      <path d={d} fill="none" stroke="#1fb880" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

export default function ScreenerTable({ active }: { active: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const over = useRef(false)
  const [key, setKey] = useState<Key>("vol")
  const [auto, setAuto] = useState(true)
  const place = useMemo(() => new Map([...ROWS].sort((a, b) => b[key] - a[key]).map((r, i) => [r.coin, i])), [key])

  useEffect(() => {
    const el = box.current
    if (!el || !active || !auto || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    let seen = false
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting }, { threshold: 0.5 })
    io.observe(el)
    let left = 2600
    const id = setInterval(() => {
      if (!seen || over.current || document.hidden) return
      left -= 100
      if (left <= 0) setKey((k) => TURNS[(TURNS.indexOf(k) + 1) % TURNS.length])
    }, 100)
    return () => { io.disconnect(); clearInterval(id) }
  }, [active, auto, key])

  return (
    <div ref={box} className="sc" role="table" aria-label="Mako Screener: Hyperliquid perps, example data" data-sort={key}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") over.current = true }} onPointerLeave={() => { over.current = false }}>
      <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}>
        <defs><linearGradient id="sc-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1fb880" stopOpacity="0.24" /><stop offset="1" stopColor="#1fb880" stopOpacity="0" /></linearGradient></defs>
      </svg>
      <div className="sc-row sc-head" role="row">
        <span role="columnheader">Market</span><span role="columnheader">Price</span><span role="columnheader" className="c-line">24h chart</span>
        {COLS.map((c) => (
          <span key={c.id} role="columnheader" aria-sort={c.id === key ? "descending" : undefined} className={`c-${c.id}`}>
            <button type="button" tabIndex={active ? 0 : -1} data-on={c.id === key || undefined} onClick={() => { setAuto(false); setKey(c.id) }}>
              {c.id === "vol" ? <>Volume<i>24h</i></> : c.label}
              <svg viewBox="0 0 10 12" width={10} height={12} aria-hidden="true"><path d="M5 1v9M1.5 7 5 10.5 8.5 7" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          </span>
        ))}
      </div>
      <div className="sc-body" role="rowgroup">
        {ROWS.map((r) => {
          const i = place.get(r.coin)!
          return (
            <div key={r.coin} className="sc-row" role="row" aria-hidden={i >= SHOWN || undefined} style={{ "--y": Math.min(i, SHOWN + 1), opacity: i < SHOWN ? 1 : 0 } as React.CSSProperties}>
              <span role="cell" className="sc-coin"><img src={r.coin === "kPEPE" ? "https://app.hyperliquid.xyz/coins/PEPE.svg" : `/coins/${r.coin}.webp`} data-ink={r.coin === "XRP" || r.coin === "NEAR" || undefined} alt="" width={24} height={24} loading="lazy" />{r.coin}</span>
              <span role="cell">{r.price}</span>
              <span role="cell" className="c-line"><Line v={r.line} /></span>
              {COLS.map((c) => <span key={c.id} role="cell" className={`c-${c.id}`}>{c.cell(r)}</span>)}
            </div>
          )
        })}
      </div>
    </div>
  )
}
