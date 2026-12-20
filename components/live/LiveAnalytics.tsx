"use client"
import { useMemo, useRef } from "react"
import { Panel, TimeChart, type SeriesSpec } from "../app/charts"
import Fit from "./Fit"
import { usePlay } from "./usePlay"
import SNAP from "@/lib/snap-analytics.json"
import SES from "@/lib/snap-sessions.json"

// Analytics → Overview for BTC, the app's own panels and draw-in motion, on a fixed real
// snapshot (one week to 20 Dec 2026). Replays each time the card lands.

const H = 3_600_000
const C = { blue: "#4C8DFF", violet: "#B26BFF", amber: "#F5B83D", silver: "#E4E4E7", pos: "#1FB880", neg: "#EF4444" }
const usd = (x: number) => {
  const a = Math.abs(x), s = x < 0 ? "-" : ""
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(2)}b`
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1)}m`
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(0)}k`
  return `${s}$${a.toFixed(0)}`
}
const fmtPct1 = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(1)}%`
const fmtPct2 = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}%`
const fmtSigned = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v)}`
const fmtPrice = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: v >= 1000 ? 0 : 2 })
const sgnPct = (v: number, d = 1) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}%`
const shortPx = (v: number) => (v >= 10000 ? `${+(v / 1000).toFixed(1)}k` : fmtPrice(v))
const VIEWS = ["Overview", "Key levels", "Market pulse", "Volatility", "Options", "Cost basis"]

function useData() {
  return useMemo(() => {
    const T0 = SNAP.T0
    const hourly = SNAP.h.map(([c, v], i) => ({ t: T0 + (i + 1) * H, c, v: v * 1e6 }))
    const funding = SNAP.f.map((apr, i) => ({ t: T0 + (i + 1) * H, apr }))
    const oi = SNAP.oi.map(([i, v]) => ({ t: T0 + i * H, oiUsd: v * 1e6 }))
    const cohort = SNAP.co.map(([i, d, r]) => ({ t: T0 + i * H, divergence: d, relative: r as number | null }))
    const price: SeriesSpec[] = [{ kind: "area", color: C.silver, fill: ["30", "02"], data: hourly.map((x) => ({ t: x.t, v: x.c })) }]
    const volume: SeriesSpec[] = [{ kind: "histogram", color: C.blue, data: hourly.map((x) => ({ t: x.t, v: x.v })) }]
    const fund: SeriesSpec[] = [{ kind: "baseline", color: C.pos, negColor: C.neg, data: funding.map((x) => ({ t: x.t, v: x.apr })) }]
    const oiS: SeriesSpec[] = [{ kind: "area", color: C.violet, data: oi.map((x) => ({ t: x.t, v: x.oiUsd })) }]
    const co: SeriesSpec[] = [
      { kind: "baseline", color: C.pos, negColor: C.neg, data: cohort.map((x) => ({ t: x.t, v: x.divergence })) },
      { kind: "line", color: C.violet, data: cohort.filter((x) => x.relative != null).map((x) => ({ t: x.t, v: x.relative as number })) },
    ]
    // The app's plain reads (same wording rules as analytics-module overviewReads).
    const a = hourly[0].c, z = hourly[hourly.length - 1].c
    const lo = Math.min(...hourly.map((x) => x.c)), hi = Math.max(...hourly.map((x) => x.c))
    const pxChg = (z / a - 1) * 100
    const pos = (z - lo) / (hi - lo)
    const where = pos < 0.25 ? "near the bottom of it" : pos > 0.75 ? "near the top of it" : "mid-range"
    const oc = (oi[oi.length - 1].oiUsd / oi[0].oiUsd - 1) * 100
    const who = Math.abs(oc) < 1 ? "positioning roughly unchanged" : oc > 0 ? (pxChg >= 0 ? "new longs behind the move" : "new shorts pressing it") : (pxChg >= 0 ? "shorts covering, not fresh buying" : "longs closing out, not new shorts")
    const fNow = funding[funding.length - 1].apr, fAvg = funding.reduce((s, x) => s + x.apr, 0) / funding.length
    const posShare = Math.round((funding.filter((x) => x.apr > 0).length / funding.length) * 100)
    const last24 = hourly.slice(-24).reduce((s, x) => s + x.v, 0), perDay = hourly.reduce((s, x) => s + x.v, 0) / (hourly.length / 24), vx = last24 / perDay
    const last = cohort[cohort.length - 1], sn = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)}`
    const lean = Math.abs(last.divergence) < 10 ? "sharps and donors are positioned alike" : last.divergence > 0 ? "sharps are longer than donors" : "sharps are shorter than donors"
    const bh = SNAP.bh.map((avg, hour) => ({ hour, avg }))
    const b = bh.reduce((m, x) => (x.avg > m.avg ? x : m)), w = bh.reduce((m, x) => (x.avg < m.avg ? x : m))
    const reads = {
      price: `BTC ${sgnPct(pxChg)} this week. Range ${shortPx(lo)}–${shortPx(hi)}; price is ${where}.`,
      oi: `OI ${sgnPct(oc)} while price ${pxChg >= 0 ? "rose" : "fell"} ${Math.abs(pxChg).toFixed(1)}%: ${who}.`,
      funding: `${sgnPct(fNow)} APR now, ${sgnPct(fAvg)} on average this week. Longs paid shorts ${posShare}% of the time.`,
      volume: `Last 24h ${usd(last24)}, ${vx.toFixed(1)}× the daily average this week${vx > 1.5 ? ": busy" : vx < 0.7 ? ": quiet" : ""}.`,
      cohort: `Divergence ${sn(last.divergence)}: ${lean}${last.relative != null && Math.abs(last.relative) >= 10 ? ` (${sn(last.relative)} vs the market average)` : ""}.`,
      hour: `Strongest hour ${String(b.hour).padStart(2, "0")}:00 UTC (${sgnPct(b.avg, 2)}), weakest ${String(w.hour).padStart(2, "0")}:00 (${sgnPct(w.avg, 2)}). A tendency, not a rule.`,
    }
    const ses = (k: "us" | "eu" | "asia", color: string): SeriesSpec => ({ kind: "line", color, data: (SES.S[k] as number[][]).map(([hh, v]) => ({ t: T0 + hh * H, v })) })
    const sessions: SeriesSpec[] = [ses("us", C.blue), ses("eu", C.violet), ses("asia", C.amber)]
    return { price, volume, fund, oiS, co, sessions, bars: bh.map((x) => ({ label: String(x.hour).padStart(2, "0"), value: x.avg })), reads }
  }, [])
}

export default function LiveAnalytics({ landed }: { landed?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const play = usePlay(landed, box)
  const S = useData()
  const X = SES.ctx
  const stat = (label: string, value: string, tone?: string) => (
    <div className="flex flex-col items-center">
      <span className="text-[10.5px] uppercase tracking-[0.05em] text-txt-muted">{label}</span>
      <span className="ds-num text-[15px] font-semibold" style={{ color: tone ?? "#EDEDEF" }}>{value}</span>
    </div>
  )
  return (
    <div ref={box} className="live-wrap" role="img" aria-label="Mako Analytics Overview for BTC over one week: price, open interest, funding, volume, sharps vs donors and cumulative return by session">
      <Fit w={1840} h={720}>
        <div className="h-full bg-bg-base rounded-xl border border-border overflow-hidden flex flex-col">
          <div className="h-14 px-4 flex items-center gap-4 border-b border-border shrink-0">
            <span className="flex items-center gap-2">
              <span className="w-[22px] h-[22px] rounded-full flex items-center justify-center text-[13px] font-bold text-white" style={{ background: "#F7931A" }}>₿</span>
              <span className="text-[15px] font-semibold text-txt-primary">BTC</span>
              <span className="text-[11px] text-txt-muted">-PERP</span>
            </span>
            <div className="flex items-center gap-1">
              {VIEWS.map((v, i) => (
                <span key={v} className={`h-7 px-3 rounded-full text-[13px] font-medium flex items-center whitespace-nowrap ${i === 0 ? "bg-elevated-2 text-txt-primary" : "text-txt-secondary"}`}>{v}</span>
              ))}
            </div>
            <div className="flex items-center rounded-md border border-border p-0.5">
              <span className="h-6 px-2.5 rounded text-[12px] font-medium bg-elevated text-txt-primary flex items-center">1W</span>
              <span className="h-6 px-2.5 rounded text-[12px] font-medium text-txt-muted flex items-center">1M</span>
            </div>
            <div className="ml-auto flex items-center gap-7 pr-2">
              {stat("Price", X.px.toLocaleString("en-US"))}
              {stat("24h", `${X.ch > 0 ? "+" : ""}${X.ch.toFixed(2)}%`, X.ch >= 0 ? C.pos : C.neg)}
              {stat("Open interest", `$${(X.oi / 1000).toFixed(2)}b`)}
              {stat("Funding APR", `${X.fr > 0 ? "+" : ""}${X.fr.toFixed(1)}%`)}
              {stat("24h volume", `$${(X.vol / 1000).toFixed(2)}b`)}
            </div>
          </div>
          {/* key={play}: remount so every draw-in plays again when the card lands */}
          <div key={play} className={`flex-1 p-3 grid gap-3 grid-cols-3 grid-rows-2 min-h-0 ${play ? "" : "live-paused"}`}>
            <Panel rise={0} title="BTC Price" height={232}>
              <TimeChart series={S.price} format={fmtPrice} />
            </Panel>
            <Panel rise={1} title="BTC Open Interest" height={232}>
              <TimeChart series={S.oiS} format={usd} />
            </Panel>
            <Panel rise={2} title="BTC Funding Rate (APR)" height={232} legend={[{ label: "Longs pay", color: C.pos }, { label: "Shorts pay", color: C.neg }]}>
              <TimeChart series={S.fund} format={fmtPct1} zeroLine />
            </Panel>
            <Panel rise={3} title="BTC Volume" height={232} note="Hourly, Hyperliquid">
              <TimeChart series={S.volume} format={usd} />
            </Panel>
            <Panel rise={4} title="BTC Sharps vs Donors" height={232} legend={[{ label: "Sharps longer", color: C.pos }, { label: "Sharps shorter", color: C.neg }, { label: "vs market", color: C.violet }]}>
              <TimeChart series={S.co} format={fmtSigned} zeroLine />
            </Panel>
            <Panel rise={5} title="BTC Cumulative Return by Session" height={232} legend={[{ label: "US", color: C.blue }, { label: "Europe", color: C.violet }, { label: "Asia", color: C.amber }]} note="30d · UTC hours: Asia 0–8, EU 8–14, US 14–24">
              <TimeChart series={S.sessions} format={fmtPct1} zeroLine />
            </Panel>
          </div>
        </div>
      </Fit>
    </div>
  )
}
