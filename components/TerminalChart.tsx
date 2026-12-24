"use client"
// Loaded only when the Terminal comes near the screen: the app's chart library on a fixed BTC snapshot.
import { useEffect, useRef } from "react"
import { CandlestickSeries, ColorType, CrosshairMode, createChart, LineSeries, LineStyle, TickMarkType, type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp } from "lightweight-charts"
import { M15, M5, type Bar } from "@/components/terminal-data"
import { BandLayer, ProfileLayer, volumeProfile, vwap } from "@/components/terminal-layers"

const UP = "#1fb880", DN = "#ef4444"
export type Tf = "5m" | "15m" | "1h"
export const RANGE = { hi: 48543, lo: 48030 }

const hours: Bar[] = []
for (const k of M15) {
  const t = Math.floor(k.t / 3600) * 3600, b = hours[hours.length - 1]
  if (b?.t === t) {
    const v = b.v + k.v
    b.b = b.b < 0 || k.b < 0 ? -1 : v ? (b.b * b.v + k.b * k.v) / v : 50
    b.h = Math.max(b.h, k.h); b.l = Math.min(b.l, k.l); b.c = k.c; b.v = v
  } else hours.push({ ...k, t })
}
const DATA: Record<Tf, Bar[]> = { "5m": M5, "15m": M15, "1h": hours }
const BARS: Record<Tf, number> = { "5m": 118, "15m": 130, "1h": 110 }
const n0 = (v: number) => Math.round(v).toString()

export default function TerminalChart({ tf, showVwap, showProfile, edges }: { tf: Tf; showVwap: boolean; showProfile: boolean; edges: boolean }) {
  const box = useRef<HTMLDivElement>(null), ohlc = useRef<HTMLSpanElement>(null), vw = useRef<HTMLElement>(null), poc = useRef<HTMLElement>(null)
  const api = useRef<{ chart: IChartApi; s: ISeriesApi<"Candlestick">; lines: ISeriesApi<"Line">[]; band: BandLayer; prof: ProfileLayer; bars: Bar[]; marks: IPriceLine[]; edges: IPriceLine[]; legend: (b: Bar) => void; profile: () => void } | null>(null)
  const want = useRef({ showProfile })
  want.current = { showProfile }

  useEffect(() => {
    const el = box.current!
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#a6a6ad", fontFamily: getComputedStyle(el).fontFamily, fontSize: 12, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: "rgba(255,255,255,0.035)" } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "rgba(237,237,239,0.35)", style: LineStyle.Dashed, labelBackgroundColor: "#26262b" }, horzLine: { color: "rgba(237,237,239,0.35)", style: LineStyle.Dashed, labelBackgroundColor: "#26262b" } },
      rightPriceScale: { borderVisible: false, entireTextOnly: true, scaleMargins: { top: 0.17, bottom: 0.06 } },
      // The wheel and a vertical swipe always belong to the page.
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true, axisDoubleClickReset: true },
      kineticScroll: { mouse: true, touch: true },
      timeScale: {
        borderVisible: false, timeVisible: true, fixLeftEdge: true,
        tickMarkFormatter: (t: number, k: TickMarkType) => k <= TickMarkType.DayOfMonth ? new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : new Date(t * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
      },
      localization: { priceFormatter: n0, timeFormatter: (t: number) => new Date(t * 1000).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) },
    })
    const s = chart.addSeries(CandlestickSeries, { upColor: UP, downColor: DN, borderVisible: false, wickUpColor: UP, wickDownColor: DN, priceFormat: { type: "price", precision: 0, minMove: 1 }, priceLineColor: UP })
    const line = (o: object) => chart.addSeries(LineSeries, { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, lineWidth: 1, autoscaleInfoProvider: () => null, ...o })
    const lines = [line({ color: "#f4f4f5" }), line({ color: "rgba(237,237,239,0.4)", lineStyle: LineStyle.Dotted }), line({ color: "rgba(237,237,239,0.4)", lineStyle: LineStyle.Dotted })]
    const band = new BandLayer(), prof = new ProfileLayer()
    s.attachPrimitive(band); s.attachPrimitive(prof)
    const legend = (b: Bar) => {
      const d = b.c - b.o
      if (ohlc.current) {
        ohlc.current.style.color = d >= 0 ? UP : DN
        ohlc.current.innerHTML = [["O", b.o], ["H", b.h], ["L", b.l], ["C", b.c]].map(([k, v]) => `<i>${k}</i> ${v}`).join(" ") + ` <u>${d >= 0 ? "+" : "−"}${Math.abs(d)} (${d >= 0 ? "+" : "−"}${Math.abs((d / b.o) * 100).toFixed(2)}%)</u>`
      }
      const p = band.points.find((q) => q.t === b.t)
      if (vw.current && p) vw.current.textContent = n0(p.v)
    }
    // As in the app: the profile is built from the candles in view, so it changes while you drag.
    const profile = () => {
      const a = api.current
      if (!a) return
      const r = chart.timeScale().getVisibleLogicalRange()
      a.marks.forEach((m) => s.removePriceLine(m)); a.marks = []
      prof.on = want.current.showProfile
      if (r && prof.on) {
        const p = volumeProfile(a.bars.slice(Math.max(0, Math.floor(r.from)), Math.ceil(r.to) + 1))
        prof.data = p
        if (p) {
          const m = (price: number, title: string, strong?: boolean) => s.createPriceLine({ price, title, lineWidth: 1, color: strong ? "rgba(237,237,239,0.55)" : "rgba(237,237,239,0.26)", lineStyle: strong ? LineStyle.Solid : LineStyle.Dashed, axisLabelColor: "#2a2a30", axisLabelTextColor: "#ededef" })
          a.marks = [m(p.poc, "POC", true), m(p.vah, "VAH"), m(p.val, "VAL")]
          if (poc.current) poc.current.textContent = `POC ${n0(p.poc)}`
        }
      }
      prof.refresh()
    }
    let raf = 0
    chart.timeScale().subscribeVisibleLogicalRangeChange(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; profile() }) })
    chart.subscribeCrosshairMove((e) => {
      const a = api.current
      if (!a) return
      legend((e.time != null && a.bars.find((b) => b.t === e.time)) || a.bars[a.bars.length - 1])
    })
    api.current = { chart, s, lines, band, prof, bars: [], marks: [], edges: [], legend, profile }
    return () => { cancelAnimationFrame(raf); api.current = null; chart.remove() }
  }, [])

  useEffect(() => {
    const a = api.current
    if (!a) return
    a.bars = DATA[tf]
    a.s.setData(a.bars.map((b) => ({ time: b.t as UTCTimestamp, open: b.o, high: b.h, low: b.l, close: b.c })))
    const v = vwap(a.bars)
    a.band.points = v
    a.lines.forEach((l, i) => l.setData(v.map((p) => ({ time: p.t as UTCTimestamp, value: p.v + (i ? (i === 1 ? p.sd : -p.sd) : 0) }))))
    a.chart.priceScale("right").applyOptions({ autoScale: true })
    // Narrow screens show fewer candles, never thinner ones. Room on the right for the profile.
    const seen = Math.min(BARS[tf], Math.round((box.current!.clientWidth - 60) / 6.4)), last = a.bars.length - 1
    a.chart.timeScale().setVisibleLogicalRange({ from: last - seen, to: last + seen * 0.3 })
    a.legend(a.bars[last])
    a.profile()
  }, [tf])

  useEffect(() => { api.current?.profile() }, [showProfile])
  useEffect(() => {
    const a = api.current
    if (!a) return
    a.band.on = showVwap; a.band.refresh()
    a.lines.forEach((l) => l.applyOptions({ visible: showVwap }))
  }, [showVwap, tf])
  useEffect(() => {
    const a = api.current
    if (!a) return
    a.edges.forEach((l) => a.s.removePriceLine(l))
    a.edges = edges ? ([[RANGE.hi, "4h high"], [RANGE.lo, "4h low"]] as const).map(([price, title]) => a.s.createPriceLine({ price, title, color: "#a9c7ec", lineWidth: 2, lineStyle: LineStyle.Solid, axisLabelColor: "#a9c7ec", axisLabelTextColor: "#0b1220" })) : []
  }, [edges])

  return (
    <>
      <div className="tm-legend">
        <p><b>BTC-PERP</b> <em>Hyperliquid · {tf}</em></p>
        <p><span ref={ohlc} className="tm-ohlc" /></p>
        {showVwap && <p>VWAP <b ref={vw} /></p>}
        {showProfile && <p>Volume profile <b ref={poc} /></p>}
      </div>
      <div ref={box} className="tm-canvas" />
    </>
  )
}
