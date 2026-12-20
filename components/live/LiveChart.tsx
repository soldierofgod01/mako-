"use client"
import { useEffect, useMemo, useRef, useState } from "react"
import { usePlay, useProgress } from "./usePlay"
import SNAP from "@/lib/snap-chart.json"

// The Terminal chart, as on the old card screenshot: BTC-PERP 15m with daily VWAP ±1σ, a volume
// profile split into buys and sells, and the delta pane. Real data to 20 Dec 2026 (Hyperliquid
// candles + Mako's recorded buy/sell volume per bar). When the card lands the candles print left
// to right, the VWAP draws along and the profile builds from what has printed. Then it holds.

const UP = "#1FB880", DN = "#EF4444"
const FONT = `"Inter Variable", Inter, sans-serif`
const BAR = 900_000
type K = { o: number; h: number; l: number; c: number; buy: number; sell: number; t: number }

function useBars() {
  return useMemo(() => {
    const ks: K[] = SNAP.C.split(";").map((s, i) => {
      const [o, h, l, c, b, se] = s.split(",").map(Number)
      return { o, h, l, c, buy: b * 1e5, sell: se * 1e5, t: SNAP.t0 + i * BAR }
    })
    // daily (UTC) anchored VWAP and ±1σ
    const vw: { v: number; sd: number; day: number }[] = []
    let day = -1, pv = 0, vv = 0, p2 = 0
    for (const k of ks) {
      const d = Math.floor(k.t / 86_400_000)
      if (d !== day) { day = d; pv = 0; vv = 0; p2 = 0 }
      const tp = (k.h + k.l + k.c) / 3, v = k.buy + k.sell
      pv += tp * v; vv += v; p2 += tp * tp * v
      const m = pv / vv
      vw.push({ v: m, sd: Math.sqrt(Math.max(0, p2 / vv - m * m)), day: d })
    }
    const lo = Math.min(...ks.map((k) => k.l)), hi = Math.max(...ks.map((k) => k.h))
    const dmax = Math.max(...ks.map((k) => Math.abs(k.buy - k.sell)))
    return { ks, vw, lo, hi, dmax }
  }, [])
}

const fmtK = (v: number) => {
  const a = Math.abs(v), s = v < 0 ? "−" : "+"
  return a >= 1e6 ? `${s}$${(a / 1e6).toFixed(1)}M` : `${s}$${(a / 1e3).toFixed(0)}K`
}

export default function LiveChart({ landed }: { landed?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const cv = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const play = usePlay(landed, box)
  const p = useProgress(play, 4200)
  const D = useBars()

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const c = cv.current
    const { w, h } = size
    if (!c || !w || !h) return
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr)
    const g = c.getContext("2d")!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, h)

    const AX = 70, TOP = 78, TB = 24
    const pw = w - AX
    const mainH = Math.round((h - TOP - TB) * 0.74), gap = 10
    const dTop = TOP + mainH + gap, dH = h - TB - dTop
    const N = D.ks.length
    const e = play ? (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2) : 0 // ease in-out
    const shown = N * e
    const full = Math.floor(shown), frac = shown - full
    const pad = (D.hi - D.lo) * 0.06
    const pLo = D.lo - pad, pHi = D.hi + pad
    const Y = (v: number) => TOP + mainH - ((v - pLo) / (pHi - pLo)) * mainH
    const cw = pw / (N + 6)
    const X = (i: number) => i * cw + cw / 2

    // grid + price axis
    g.font = `11px ${FONT}`; g.textBaseline = "middle"
    for (let v = Math.ceil(pLo / 400) * 400; v <= pHi; v += 400) {
      const y = Math.round(Y(v)) + 0.5
      g.fillStyle = "rgba(255,255,255,0.035)"; g.fillRect(0, y, pw, 1)
      g.fillStyle = "#8A8A91"; g.fillText(String(v), pw + 10, y)
    }
    // time axis: day starts
    g.textAlign = "center"; g.textBaseline = "alphabetic"
    D.ks.forEach((k, i) => {
      const d = new Date(k.t)
      if (d.getUTCMinutes() === 0 && (d.getUTCHours() === 0 || d.getUTCHours() === 12)) {
        g.fillStyle = d.getUTCHours() === 0 ? "#9B9BA0" : "#6B6B72"
        g.fillText(d.getUTCHours() === 0 ? String(d.getUTCDate()) : "12:00", X(i), h - 7)
      }
    })
    g.textAlign = "left"

    // volume profile from what has printed (rows over the whole range; split sell | buy)
    const ROWS = 64, rowP = (pHi - pLo) / ROWS
    const buy = new Float64Array(ROWS), sell = new Float64Array(ROWS)
    for (let i = 0; i < Math.min(N, full + 1); i++) {
      const k = D.ks[i], f = i === full ? frac : 1
      const r0 = Math.max(0, Math.floor((k.l - pLo) / rowP)), r1 = Math.min(ROWS - 1, Math.floor((k.h - pLo) / rowP))
      const n = r1 - r0 + 1
      for (let r = r0; r <= r1; r++) { buy[r] += (k.buy * f) / n; sell[r] += (k.sell * f) / n }
    }
    let maxV = 0, poc = 0, tot = 0
    for (let r = 0; r < ROWS; r++) { const v = buy[r] + sell[r]; tot += v; if (v > maxV) { maxV = v; poc = r } }
    if (maxV > 0) {
      // value area 70% around the POC
      let a = poc, b = poc, acc = buy[poc] + sell[poc]
      while (acc < tot * 0.7 && (a > 0 || b < ROWS - 1)) {
        const up = b < ROWS - 1 ? buy[b + 1] + sell[b + 1] : -1, dn = a > 0 ? buy[a - 1] + sell[a - 1] : -1
        if (up >= dn) { b++; acc += up } else { a--; acc += dn }
      }
      const PW = pw * 0.22
      for (let r = 0; r < ROWS; r++) {
        const v = buy[r] + sell[r]
        if (!v) continue
        const len = (v / maxV) * PW, ls = (sell[r] / v) * len
        const y1 = Y(pLo + (r + 1) * rowP) + 1, hh = Math.max(1, Y(pLo + r * rowP) - y1 - 1)
        const inVA = r >= a && r <= b
        g.fillStyle = inVA ? "rgba(239,68,68,0.38)" : "rgba(239,68,68,0.18)"
        g.fillRect(pw - ls, y1, ls, hh)
        g.fillStyle = inVA ? "rgba(31,184,128,0.42)" : "rgba(31,184,128,0.2)"
        g.fillRect(pw - len, y1, len - ls, hh)
      }
      const lvl = (r: number, name: string, solid: boolean) => {
        const v = pLo + (r + 0.5) * rowP, y = Math.round(Y(v)) + 0.5
        g.strokeStyle = solid ? "rgba(237,237,239,0.45)" : "rgba(237,237,239,0.22)"; g.setLineDash(solid ? [] : [3, 4]); g.lineWidth = 1
        g.beginPath(); g.moveTo(0, y); g.lineTo(pw, y); g.stroke(); g.setLineDash([])
        g.fillStyle = "rgba(20,20,24,0.92)"; g.fillRect(pw - 40, y - 8, 38, 16)
        g.fillStyle = "#D4D4D8"; g.font = `600 10.5px ${FONT}`; g.textBaseline = "middle"; g.fillText(name, pw - 36, y + 0.5)
        // price tag on the axis, over the grid numbers
        g.fillStyle = "#070709"; g.fillRect(pw + 1, y - 11, AX - 1, 22); g.fillStyle = "#1A1A20"; g.fillRect(pw + 2, y - 8, AX - 6, 16)
        g.fillStyle = "#D4D4D8"; g.font = `11px ${FONT}`; g.fillText(String(Math.round(v)), pw + 9, y + 0.5)
      }
      if (e > 0.25) { lvl(b, "VAH", false); lvl(a, "VAL", false); lvl(poc, "POC", true) }
    }

    // VWAP band + line (current day segments only, up to the print edge)
    const upto = Math.min(N - 1, full)
    const seg = (fn: (i: number) => number) => {
      g.beginPath()
      let started = false, lastDay = -1
      for (let i = 0; i <= upto; i++) {
        const v = D.vw[i]
        const x = X(i), y = fn(i)
        if (!started || v.day !== lastDay) { g.moveTo(x, y); started = true } else g.lineTo(x, y)
        lastDay = v.day
      }
    }
    if (shown > 1) {
      // band fill per day
      let s0 = 0
      for (let i = 1; i <= upto + 1; i++) {
        if (i > upto || D.vw[i].day !== D.vw[s0].day) {
          g.beginPath()
          for (let j = s0; j < i; j++) g.lineTo(X(j), Y(D.vw[j].v + D.vw[j].sd))
          for (let j = i - 1; j >= s0; j--) g.lineTo(X(j), Y(D.vw[j].v - D.vw[j].sd))
          g.closePath(); g.fillStyle = "rgba(255,255,255,0.05)"; g.fill()
          s0 = i
        }
      }
      g.strokeStyle = "rgba(255,255,255,0.85)"; g.lineWidth = 1.2
      seg((i) => Y(D.vw[i].v)); g.stroke()
    }

    // candles
    const bw = Math.max(1.5, cw * 0.62)
    for (let i = 0; i <= Math.min(N - 1, full); i++) {
      const k = D.ks[i], f = i === full ? frac : 1
      if (f <= 0) continue
      const c2 = k.o + (k.c - k.o) * f, h2 = Math.max(k.o, c2) + (k.h - Math.max(k.o, k.c)) * f, l2 = Math.min(k.o, c2) - (Math.min(k.o, k.c) - k.l) * f
      const col = c2 >= k.o ? UP : DN, x = X(i)
      g.fillStyle = col
      g.fillRect(Math.round(x) - 0.5, Y(h2), 1, Math.max(1, Y(l2) - Y(h2)))
      const yt = Y(Math.max(k.o, c2)), yb = Y(Math.min(k.o, c2))
      g.fillRect(x - bw / 2, yt, bw, Math.max(1, yb - yt))
    }

    // delta pane
    g.fillStyle = "rgba(255,255,255,0.06)"; g.fillRect(0, dTop - gap / 2, w, 1)
    const zero = dTop + dH / 2
    g.fillStyle = "rgba(255,255,255,0.08)"; g.fillRect(0, Math.round(zero), pw, 1)
    for (let i = 0; i <= Math.min(N - 1, full); i++) {
      const k = D.ks[i], f = i === full ? frac : 1
      const d = (k.buy - k.sell) * f, hh = (d / D.dmax) * (dH / 2 - 4)
      g.fillStyle = d >= 0 ? UP : DN
      g.fillRect(X(i) - bw / 2, d >= 0 ? zero - hh : zero, bw, Math.max(0.5, Math.abs(hh)))
    }
    g.fillStyle = "#8A8A91"; g.font = `11px ${FONT}`; g.textBaseline = "middle"
    g.fillText(fmtK(D.dmax / 2), pw + 10, zero - dH / 4); g.fillText("$0", pw + 10, zero); g.fillText(fmtK(-D.dmax / 2), pw + 10, zero + dH / 4)

    // last price pill
    const li = Math.min(N - 1, Math.max(0, full))
    if (shown > 0) {
      const k = D.ks[li], f = li === full ? frac : 1, lc = k.o + (k.c - k.o) * f
      const y = Y(lc), up = lc >= D.ks[0].o
      g.fillStyle = up ? UP : DN; g.globalAlpha = 0.45; g.fillRect(0, Math.round(y), pw, 1); g.globalAlpha = 1
      g.beginPath(); g.roundRect(pw + 2, y - 9, AX - 6, 18, 4); g.fill()
      g.fillStyle = "#fff"; g.font = `600 11px ${FONT}`; g.fillText(String(Math.round(lc)), pw + 9, y + 0.5)
    }

    // legend (app style)
    const k = D.ks[li], v = D.vw[li]
    g.textBaseline = "middle"
    g.font = `600 13px ${FONT}`; g.fillStyle = "#EDEDEF"; g.fillText("BTC-PERP", 14, 18)
    g.font = `12.5px ${FONT}`; g.fillStyle = "#8A8A91"; g.fillText("Hyperliquid · 15m", 90, 18)
    const kc = k.c >= k.o ? UP : DN
    let x = 14
    for (const [lab, val] of [["O", k.o], ["H", k.h], ["L", k.l], ["C", k.c]] as const) {
      g.fillStyle = "#8A8A91"; g.fillText(lab, x, 38); x += g.measureText(lab).width + 3
      g.fillStyle = kc; const s = String(Math.round(val)); g.fillText(s, x, 38); x += g.measureText(s).width + 9
    }
    g.fillStyle = "#EDEDEF"; g.fillRect(14, 58, 8, 2)
    g.fillStyle = "#9B9BA0"; g.fillText("VWAP", 28, 59)
    g.fillStyle = "#EDEDEF"; g.font = `600 12.5px ${FONT}`; g.fillText(String(Math.round(v.v)), 66, 59)
    g.font = `12.5px ${FONT}`
    g.fillStyle = UP; g.fillRect(118, 58, 8, 2)
    g.fillStyle = "#9B9BA0"; g.fillText("Volume profile · buy/sell from trades", 132, 59)
    g.fillStyle = "#6B6B72"; g.fillText("Delta", 14, dTop + 10)
  }, [size, p, play, D])

  return (
    <div ref={box} className="live-heat" role="img" aria-label="Mako chart on BTC-PERP 15m: candles with a daily VWAP and bands, a buy/sell volume profile with POC, VAH and VAL, and recorded delta per bar">
      <canvas ref={cv} style={{ width: size.w, height: size.h }} />
    </div>
  )
}
