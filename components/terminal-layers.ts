// The app's own chart layers and maths (primitives.ts, chart-math.ts), cut down to what this page draws.
import type { IChartApi, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive, SeriesAttachedParameter, SeriesType, Time } from "lightweight-charts"
import type { Bar } from "@/components/terminal-data"

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0]

abstract class Layer implements ISeriesPrimitive<Time> {
  protected chart: IChartApi | null = null
  protected series: ISeriesApi<SeriesType> | null = null
  private request: (() => void) | null = null
  on = true
  protected abstract z: "bottom" | "normal"
  protected abstract draw(t: Target): void
  private view: IPrimitivePaneView = { zOrder: () => this.z, renderer: () => ({ draw: (t) => this.draw(t) }) }
  attached(p: SeriesAttachedParameter<Time>) { this.chart = p.chart as IChartApi; this.series = p.series as ISeriesApi<SeriesType>; this.request = p.requestUpdate }
  detached() { this.chart = this.series = this.request = null }
  refresh() { this.request?.() }
  paneViews() { return this.on ? [this.view] : [] }
}

export interface Profile { bins: { lo: number; hi: number; vol: number; buy: number }[]; poc: number; vah: number; val: number }

/** Volume spread across each candle's range, split by who was aggressive. Value area = 70%. */
export function volumeProfile(bars: Bar[], n = 80): Profile | null {
  const cs = bars.filter((c) => c.v > 0)
  if (cs.length < 5) return null
  const lo = Math.min(...cs.map((c) => c.l)), hi = Math.max(...cs.map((c) => c.h)), step = (hi - lo) / n
  const bins = Array.from({ length: n }, (_, i) => ({ lo: lo + i * step, hi: lo + (i + 1) * step, vol: 0, buy: 0 }))
  for (const c of cs) {
    const share = c.b >= 0 ? c.b / 100 : c.h > c.l ? (c.c - c.l) / (c.h - c.l) : 0.5
    const a = Math.max(0, Math.floor((c.l - lo) / step)), b = Math.min(n - 1, Math.floor((c.h - lo) / step))
    for (let i = a; i <= b; i++) {
      const over = Math.min(c.h, bins[i].hi) - Math.max(c.l, bins[i].lo)
      if (over > 0) { const v = (c.v * over) / (c.h - c.l || 1); bins[i].vol += v; bins[i].buy += v * share }
    }
  }
  const total = bins.reduce((s, b) => s + b.vol, 0)
  let p = 0
  bins.forEach((b, i) => { if (b.vol > bins[p].vol) p = i })
  let up = p, dn = p, acc = bins[p].vol
  while (acc < total * 0.7 && (up < n - 1 || dn > 0)) {
    const u = up < n - 1 ? bins[up + 1].vol : -1, d = dn > 0 ? bins[dn - 1].vol : -1
    if (u >= d) { up++; acc += u } else { dn--; acc += d }
  }
  return { bins, poc: (bins[p].lo + bins[p].hi) / 2, vah: bins[up].hi, val: bins[dn].lo }
}

/** VWAP from each UTC day's start, with one volume-weighted standard deviation either side. */
export function vwap(bars: Bar[]) {
  let day = -1, pv = 0, pv2 = 0, vol = 0
  return bars.flatMap((c) => {
    const d = Math.floor(c.t / 86400)
    if (d !== day) { day = d; pv = pv2 = vol = 0 }
    const tp = (c.h + c.l + c.c) / 3
    pv += tp * c.v; pv2 += tp * tp * c.v; vol += c.v
    if (!vol) return []
    const v = pv / vol
    return [{ t: c.t, v, sd: Math.sqrt(Math.max(0, pv2 / vol - v * v)), day: d }]
  })
}

export class ProfileLayer extends Layer {
  protected z = "normal" as const
  data: Profile | null = null
  frac = 0.22
  protected draw(target: Target) {
    const s = this.series, p = this.data
    if (!s || !p) return
    const max = Math.max(...p.bins.map((b) => b.vol))
    target.useMediaCoordinateSpace(({ context: x, mediaSize }) => {
      for (const b of p.bins) {
        const ya = s.priceToCoordinate(b.hi), yb = s.priceToCoordinate(b.lo)
        if (ya == null || yb == null) continue
        const top = Math.min(ya, yb), gap = Math.abs(yb - ya), h = Math.max(1, gap - (gap > 3 ? 1 : 0)), w = (b.vol / max) * mediaSize.width * this.frac
        if (w < 0.5) continue
        const mid = (b.lo + b.hi) / 2, poc = p.poc >= b.lo && p.poc <= b.hi, a = poc ? 0.62 : mid >= p.val && mid <= p.vah ? 0.36 : 0.15
        const x0 = mediaSize.width - 2 - w, wb = w * (b.buy / b.vol)
        x.fillStyle = `rgba(31,184,128,${a})`; x.fillRect(x0, top, wb, h)
        x.fillStyle = `rgba(239,68,68,${a})`; x.fillRect(x0 + wb, top, w - wb, h)
        if (poc) { x.fillStyle = "rgba(237,237,239,0.85)"; x.fillRect(x0, top, 1.5, h) }
      }
    })
  }
}

export class BandLayer extends Layer {
  protected z = "bottom" as const
  points: ReturnType<typeof vwap> = []
  protected draw(target: Target) {
    const s = this.series, ts = this.chart?.timeScale()
    if (!s || !ts) return
    target.useMediaCoordinateSpace(({ context: x }) => {
      let seg: { x: number; lo: number; hi: number }[] = [], day = -1
      const flush = () => {
        if (seg.length > 1) {
          x.beginPath()
          seg.forEach((p, i) => (i ? x.lineTo(p.x, p.hi) : x.moveTo(p.x, p.hi)))
          for (let i = seg.length - 1; i >= 0; i--) x.lineTo(seg[i].x, seg[i].lo)
          x.closePath(); x.fillStyle = "rgba(237,237,239,0.055)"; x.fill()
        }
        seg = []
      }
      for (const p of this.points) {
        if (p.day !== day) { flush(); day = p.day }
        const px = ts.timeToCoordinate(p.t as Time), hi = s.priceToCoordinate(p.v + p.sd), lo = s.priceToCoordinate(p.v - p.sd)
        if (px != null && hi != null && lo != null) seg.push({ x: px, hi, lo })
      }
      flush()
    })
  }
}
