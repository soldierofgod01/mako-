"use client"
// Loaded only when the Terminal comes near the screen: the app's chart library on a fixed BTC snapshot.
import { useEffect, useRef } from "react"
import { CandlestickSeries, ColorType, createChart, createSeriesMarkers, CrosshairMode, LineStyle, PriceScaleMode, TickMarkType, type IChartApi, type ISeriesApi, type ISeriesMarkersPluginApi, type Time, type UTCTimestamp } from "lightweight-charts"
import { M15, M5, type Bar } from "@/components/terminal-data"

const UP = "#1fb880", DN = "#ef4444"
export type Tf = "5m" | "15m" | "30m" | "1h"

const roll = (sec: number) => {
  const out: Bar[] = []
  for (const k of M15) {
    const t = Math.floor(k.t / sec) * sec, b = out[out.length - 1]
    if (b?.t === t) { b.h = Math.max(b.h, k.h); b.l = Math.min(b.l, k.l); b.c = k.c } else out.push({ ...k, t })
  }
  return out
}
const DATA: Record<Tf, Bar[]> = { "5m": M5, "15m": M15, "30m": roll(1800), "1h": roll(3600) }
const n0 = (v: number) => Math.round(v).toString()

type Api = { chart: IChartApi; s: ISeriesApi<"Candlestick">; bars: Bar[]; legend: (b: Bar) => void; edges: () => void; fit: () => void }

export default function TerminalChart({ tf, scale, reset }: { tf: Tf; scale: "normal" | "pct" | "log"; reset: number }) {
  const box = useRef<HTMLDivElement>(null), ohlc = useRef<HTMLParagraphElement>(null)
  const api = useRef<Api | null>(null)

  useEffect(() => {
    const el = box.current!
    const chart = createChart(el, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#b4b4ba", fontFamily: getComputedStyle(el).fontFamily, fontSize: 11, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: "rgba(255,255,255,0.035)" } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "rgba(237,237,239,0.35)", style: LineStyle.Dashed, labelBackgroundColor: "#26262b" }, horzLine: { color: "rgba(237,237,239,0.35)", style: LineStyle.Dashed, labelBackgroundColor: "#26262b" } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.15, bottom: 0.08 } },
      // The wheel and a vertical swipe always belong to the page.
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true, axisDoubleClickReset: true },
      kineticScroll: { mouse: true, touch: true },
      timeScale: {
        borderVisible: false, timeVisible: true, fixLeftEdge: true,
        tickMarkFormatter: (t: number, k: TickMarkType) => k <= TickMarkType.DayOfMonth ? new Date(t * 1000).toLocaleDateString("en-GB", { day: "numeric" }) : new Date(t * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
      },
      localization: { priceFormatter: n0, timeFormatter: (t: number) => new Date(t * 1000).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) },
    })
    const s = chart.addSeries(CandlestickSeries, { upColor: UP, downColor: DN, borderVisible: false, wickUpColor: UP, wickDownColor: DN, priceFormat: { type: "price", precision: 0, minMove: 1 } })
    const hl = createSeriesMarkers(s, []) as ISeriesMarkersPluginApi<Time>
    const legend = (b: Bar) => {
      const d = b.c - b.o, pct = (d / b.o) * 100
      if (ohlc.current) {
        ohlc.current.style.setProperty("--c", d >= 0 ? UP : DN)
        ohlc.current.innerHTML = [["O", b.o], ["H", b.h], ["L", b.l], ["C", b.c]].map(([k, v]) => `<span>${k} <b>${v}</b></span>`).join("") + `<b>${d >= 0 ? "+" : ""}${d} (${d >= 0 ? "+" : ""}${pct.toFixed(2)}%)</b>`
      }
    }
    // As in the app: high and low come from the candles in view, so they change while you drag.
    const edges = () => {
      const a = api.current, r = chart.timeScale().getVisibleLogicalRange()
      const seen = a && r ? a.bars.slice(Math.max(0, Math.floor(r.from)), Math.ceil(r.to) + 1) : []
      if (!seen.length) return
      const hi = seen.reduce((m, b) => (b.h > m.h ? b : m)), lo = seen.reduce((m, b) => (b.l < m.l ? b : m)), mk = { color: "rgba(237,237,239,0.85)", size: 0 }
      hl.setMarkers([{ ...mk, time: hi.t as Time, position: "aboveBar" as const, shape: "arrowDown" as const, text: n0(hi.h) }, { ...mk, time: lo.t as Time, position: "belowBar" as const, shape: "arrowUp" as const, text: n0(lo.l) }].sort((x, y) => (x.time as number) - (y.time as number)))
    }
    let late = false
    const fit = () => {
      const a = api.current
      if (!a) return
      // On a hidden tab the chart has no width yet: wait until it does.
      if (el.clientWidth < 120) { late = true; return }
      late = false
      chart.priceScale("right").applyOptions({ autoScale: true })
      const slots = (el.clientWidth - 58) / 7, last = a.bars.length - 1
      chart.timeScale().setVisibleLogicalRange({ from: last - slots * 0.9, to: last + slots * 0.1 })
    }
    const seen = new ResizeObserver(() => { if (late && el.clientWidth >= 120) requestAnimationFrame(() => { if (api.current) { fit(); edges() } }) })
    seen.observe(el)
    let raf = 0
    chart.timeScale().subscribeVisibleLogicalRangeChange(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; edges() }) })
    chart.subscribeCrosshairMove((e) => {
      const a = api.current
      if (a?.bars.length) legend((e.time != null && a.bars.find((b) => b.t === e.time)) || a.bars[a.bars.length - 1])
    })
    api.current = { chart, s, bars: [], legend, edges, fit }
    return () => { seen.disconnect(); cancelAnimationFrame(raf); api.current = null; chart.remove() }
  }, [])

  useEffect(() => {
    const a = api.current
    if (!a) return
    a.bars = DATA[tf]
    a.s.setData(a.bars.map((b) => ({ time: b.t as UTCTimestamp, open: b.o, high: b.h, low: b.l, close: b.c })))
    a.fit(); a.legend(a.bars[a.bars.length - 1]); a.edges()
  }, [tf])
  useEffect(() => { if (reset) api.current?.fit() }, [reset])
  useEffect(() => { api.current?.chart.priceScale("right").applyOptions({ mode: scale === "pct" ? PriceScaleMode.Percentage : scale === "log" ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal, autoScale: true }) }, [scale])

  return (
    <>
      <div className="tm-legend">
        <p><b>BTC-PERP</b> <em>Hyperliquid</em> <em>·</em> {tf}</p>
        <p ref={ohlc} className="tm-ohlc" />
      </div>
      <div ref={box} className="tm-canvas" />
    </>
  )
}
