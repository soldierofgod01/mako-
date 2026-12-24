"use client"
// Loaded only when the Terminal comes near the screen: the app's chart library on a fixed BTC snapshot.
import { useEffect, useRef, useState } from "react"
import { CandlestickSeries, ColorType, createChart, createSeriesMarkers, CrosshairMode, LineSeries, LineStyle, TickMarkType, type IChartApi, type IPriceLine, type ISeriesApi, type ISeriesMarkersPluginApi, PriceScaleMode, type Time, type UTCTimestamp } from "lightweight-charts"
import { Ico } from "@/components/terminal-icons"
import { M15, M5, type Bar } from "@/components/terminal-data"
import { BandLayer, ProfileLayer, volumeProfile, vwap } from "@/components/terminal-layers"

const UP = "#1fb880", DN = "#ef4444"
export type Tf = "5m" | "15m" | "30m" | "1h"
export type Ind = "vwap" | "vpvr"

const roll = (sec: number) => {
  const out: Bar[] = []
  for (const k of M15) {
    const t = Math.floor(k.t / sec) * sec, b = out[out.length - 1]
    if (b?.t === t) {
      const v = b.v + k.v
      b.b = b.b < 0 || k.b < 0 ? -1 : v ? (b.b * b.v + k.b * k.v) / v : 50
      b.h = Math.max(b.h, k.h); b.l = Math.min(b.l, k.l); b.c = k.c; b.v = v
    } else out.push({ ...k, t })
  }
  return out
}
const DATA: Record<Tf, Bar[]> = { "5m": M5, "15m": M15, "30m": roll(1800), "1h": roll(3600) }
const n0 = (v: number) => Math.round(v).toString()
const SW = { vwap: "#ededef", vpvr: "linear-gradient(90deg, rgba(31,184,128,0.8) 50%, rgba(239,68,68,0.8) 50%)" }

type Api = { chart: IChartApi; s: ISeriesApi<"Candlestick">; lines: ISeriesApi<"Line">[]; band: BandLayer; prof: ProfileLayer; hl: ISeriesMarkersPluginApi<Time>; bars: Bar[]; marks: IPriceLine[]; legend: (b: Bar) => void; profile: () => void; fit: () => void }

export default function TerminalChart({ tf, ind, setInd, scale, reset }: { tf: Tf; ind: Record<Ind, "on" | "hidden" | "off">; setInd: (id: Ind, v: "on" | "hidden" | "off") => void; scale: "normal" | "pct" | "log"; reset: number }) {
  const box = useRef<HTMLDivElement>(null), ohlc = useRef<HTMLParagraphElement>(null)
  const api = useRef<Api | null>(null)
  const [val, setVal] = useState<Record<Ind, string>>({ vwap: "", vpvr: "" })
  const [rows, setRows] = useState(true)
  const want = useRef(ind)
  want.current = ind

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
    const line = (o: object) => chart.addSeries(LineSeries, { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, lineWidth: 1, autoscaleInfoProvider: () => null, ...o })
    const edge = { color: "rgba(237,237,239,0.45)", lineStyle: LineStyle.Dotted }
    const lines = [line({ color: "#ededef", lastValueVisible: true }), line(edge), line(edge)]
    const band = new BandLayer(), prof = new ProfileLayer()
    s.attachPrimitive(band); s.attachPrimitive(prof)
    const hl = createSeriesMarkers(s, []) as ISeriesMarkersPluginApi<Time>
    const legend = (b: Bar) => {
      const d = b.c - b.o, pct = (d / b.o) * 100
      if (ohlc.current) {
        ohlc.current.style.setProperty("--c", d >= 0 ? UP : DN)
        ohlc.current.innerHTML = [["O", b.o], ["H", b.h], ["L", b.l], ["C", b.c]].map(([k, v]) => `<span>${k} <b>${v}</b></span>`).join("") + `<b>${d >= 0 ? "+" : ""}${d} (${d >= 0 ? "+" : ""}${pct.toFixed(2)}%)</b>`
      }
      const p = band.points.find((q) => q.t === b.t)
      if (p) setVal((v) => (v.vwap === n0(p.v) ? v : { ...v, vwap: n0(p.v) }))
    }
    // As in the app: profile, high and low come from the candles in view, so they change while you drag.
    const profile = () => {
      const a = api.current, r = chart.timeScale().getVisibleLogicalRange()
      if (!a || !r || !a.bars.length) return
      const seen = a.bars.slice(Math.max(0, Math.floor(r.from)), Math.ceil(r.to) + 1)
      if (!seen.length) return
      const hi = seen.reduce((m, b) => (b.h > m.h ? b : m)), lo = seen.reduce((m, b) => (b.l < m.l ? b : m)), mk = { color: "rgba(237,237,239,0.85)", size: 0 }
      hl.setMarkers([{ ...mk, time: hi.t as Time, position: "aboveBar" as const, shape: "arrowDown" as const, text: n0(hi.h) }, { ...mk, time: lo.t as Time, position: "belowBar" as const, shape: "arrowUp" as const, text: n0(lo.l) }].sort((x, y) => (x.time as number) - (y.time as number)))
      a.marks.forEach((m) => s.removePriceLine(m)); a.marks = []
      prof.on = want.current.vpvr === "on"
      const p = want.current.vpvr === "off" ? null : volumeProfile(seen, 80)
      prof.data = p
      if (p) {
        if (prof.on) {
          const m = (price: number, title: string, strong?: boolean) => s.createPriceLine({ price, title, lineWidth: 1, color: strong ? "rgba(237,237,239,0.6)" : "rgba(237,237,239,0.28)", lineStyle: strong ? LineStyle.Solid : LineStyle.Dashed, axisLabelColor: "#26262b", axisLabelTextColor: "#ededef" })
          a.marks = [m(p.poc, "POC", true), m(p.vah, "VAH"), m(p.val, "VAL")]
        }
        const real = seen.reduce((t, b) => t + (b.b >= 0 ? b.v : 0), 0) / seen.reduce((t, b) => t + b.v, 0)
        const text = `POC ${n0(p.poc)} · ${real >= 0.5 ? "buy/sell from trades" : "buy/sell estimated"}`
        setVal((v) => (v.vpvr === text ? v : { ...v, vpvr: text }))
      }
      prof.refresh()
    }
    const fit = () => {
      const a = api.current
      if (!a) return
      chart.priceScale("right").applyOptions({ autoScale: true })
      const slots = (el.clientWidth - 58) / 7, last = a.bars.length - 1
      chart.timeScale().setVisibleLogicalRange({ from: last - slots * 0.76, to: last + slots * 0.24 })
    }
    let raf = 0
    chart.timeScale().subscribeVisibleLogicalRangeChange(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; profile() }) })
    chart.subscribeCrosshairMove((e) => {
      const a = api.current
      if (a?.bars.length) legend((e.time != null && a.bars.find((b) => b.t === e.time)) || a.bars[a.bars.length - 1])
    })
    api.current = { chart, s, lines, band, prof, hl, bars: [], marks: [], legend, profile, fit }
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
    a.fit(); a.legend(a.bars[a.bars.length - 1]); a.profile()
  }, [tf])
  useEffect(() => { if (reset) api.current?.fit() }, [reset])
  useEffect(() => { api.current?.chart.priceScale("right").applyOptions({ mode: scale === "pct" ? PriceScaleMode.Percentage : scale === "log" ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal, autoScale: true }) }, [scale])
  useEffect(() => {
    const a = api.current
    if (!a) return
    a.band.on = ind.vwap === "on"; a.band.refresh()
    a.lines.forEach((l) => l.applyOptions({ visible: ind.vwap === "on" }))
    a.profile()
  }, [ind])

  const shown = (["vwap", "vpvr"] as const).filter((id) => ind[id] !== "off")
  return (
    <>
      <div className="tm-legend">
        <p><b>BTC-PERP</b> <em>Hyperliquid</em> <em>·</em> {tf}</p>
        <p ref={ohlc} className="tm-ohlc" />
        {rows && shown.map((id) => (
          <div key={id} className="tm-ind" data-hidden={ind[id] === "hidden" || undefined}>
            <i style={{ background: SW[id] }} />{id === "vwap" ? "VWAP" : "Volume profile"} <b>{val[id]}</b>
            <span>
              <button type="button" aria-label={ind[id] === "hidden" ? "Show" : "Hide"} onClick={() => setInd(id, ind[id] === "hidden" ? "on" : "hidden")}><Ico n={ind[id] === "hidden" ? "off" : "eye"} size={15} /></button>
              <button type="button" aria-label="Remove" onClick={() => setInd(id, "off")}><Ico n="x" size={14} /></button>
            </span>
          </div>
        ))}
        {shown.length > 0 && <button type="button" className="tm-fold" aria-label={rows ? "Hide indicator list" : "Show indicator list"} onClick={() => setRows((v) => !v)}><Ico n={rows ? "up" : "caret"} size={14} />{!rows && shown.length}</button>}
      </div>
      <div ref={box} className="tm-canvas" />
    </>
  )
}
