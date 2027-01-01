// ════════════════════════════════════════════════════════════════
// Custom lightweight-charts layers (series primitives). They draw INSIDE
// the chart canvas, so they pan / zoom / rescale exactly with the candles.
//   HeatmapLayer   — resting order-book liquidity over time (behind candles)
//   FootprintLayer — buy × sell volume per price row inside each candle
//   BubbleLayer    — large trades at their exact price and time
// ════════════════════════════════════════════════════════════════

import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import type { Trade } from "@/lib/bias/engine";
import { imbalanceAt, type FootprintBar, type HeatFrame } from "@/lib/bias/footprint";
import { bandLevels, type LiqBand, type LiqHeatFrame, type LiqRow } from "@/lib/liqmap/liqmap";
import { mergeRows, rowAlpha, snapRow, splitGap } from "./profile-paint";

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];

const k = (usd: number) => {
  const a = Math.abs(usd);
  if (a >= 1e6) return `${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e3) return `${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}K`;
  return a >= 1 ? a.toFixed(0) : "";
};

/** Maps an epoch-ms time to an x coordinate, including inside a bar and past the last bar. */
class TimeMap {
  private lastT: number;
  private lastX: number | null;
  readonly spacing: number;
  constructor(private chart: IChartApi, private times: number[], private iv: number) {
    const ts = chart.timeScale();
    this.lastT = times[times.length - 1] ?? 0;
    this.lastX = times.length ? ts.timeToCoordinate((this.lastT / 1000) as Time) : null;
    const prevX = times.length > 1 ? ts.timeToCoordinate((times[times.length - 2] / 1000) as Time) : null;
    this.spacing = this.lastX != null && prevX != null ? Math.max(0.5, this.lastX - prevX) : 6;
  }
  barX(bt: number): number | null {
    const x = this.chart.timeScale().timeToCoordinate((bt / 1000) as Time);
    if (x != null) return x;
    if (this.lastX == null) return null;
    return this.lastX + ((bt - this.lastT) / this.iv) * this.spacing;
  }
  x(t: number): number | null {
    const bt = Math.floor(t / this.iv) * this.iv;
    const c = this.barX(bt);
    if (c == null) return null;
    return c - this.spacing / 2 + ((t - bt) / this.iv) * this.spacing;
  }
}

abstract class Layer implements ISeriesPrimitive<Time> {
  protected chart: IChartApi | null = null;
  protected series: ISeriesApi<SeriesType> | null = null;
  private request: (() => void) | null = null;
  times: number[] = [];
  iv = 60_000;
  enabled = true;
  /** Legend size (media px, top left): heatmaps fade out behind it so the text stays readable. */
  legendBox = { w: 0, h: 0 };

  attached(p: SeriesAttachedParameter<Time>) {
    this.chart = p.chart;
    this.series = p.series;
    this.request = p.requestUpdate;
  }
  detached() {
    this.chart = null;
    this.series = null;
    this.request = null;
  }
  refresh() {
    this.request?.();
  }
  protected timeMap() {
    return this.chart && this.times.length ? new TimeMap(this.chart, this.times, this.iv) : null;
  }
  abstract paneViews(): readonly IPrimitivePaneView[];
}

/** Fade a heatmap image behind the legend: most of it goes, with a soft right edge. */
function fadeBehindLegend(img: CanvasRenderingContext2D, iw: number, ih: number, box: { w: number; h: number }, mediaW: number, mediaH: number) {
  if (!box.w || !box.h) return;
  const w = ((box.w + 40) / mediaW) * iw, h = (box.h / mediaH) * ih;
  const g = img.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, "rgba(0,0,0,0.85)");
  g.addColorStop(Math.max(0, 1 - 40 / (box.w + 40)), "rgba(0,0,0,0.85)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  img.save();
  img.globalCompositeOperation = "destination-out";
  img.fillStyle = g;
  img.fillRect(0, 0, w, h);
  img.restore();
}

class View implements IPrimitivePaneView {
  constructor(private z: PrimitivePaneViewZOrder, private draw: (t: Target) => void) {}
  zOrder() { return this.z; }
  renderer(): IPrimitivePaneRenderer {
    return { draw: (t) => { try { this.draw(t); } catch { /* never break the chart */ } } };
  }
}

// ─── Heatmap ─────────────────────────────────────────────────────
// Bookmap-style colour map: black → blue → yellow → orange → red, and white for
// sizes past the upper cut-off. Low sizes fade into the background.
const BOOK_STOPS: [number, number, number, number][] = [
  [0, 8, 18, 60], [0.3, 20, 70, 200], [0.55, 235, 215, 40], [0.75, 250, 140, 25], [0.95, 225, 35, 30], [1, 255, 255, 255],
];
// Ice: one ramp, so brighter only ever means bigger.
const ICE_STOPS: [number, number, number, number][] = [
  [0, 20, 48, 98], [0.35, 38, 96, 172], [0.7, 118, 180, 238], [1, 245, 250, 255],
];
function stopColor(stops: [number, number, number, number][], v: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, v));
  let i = 0;
  while (i < stops.length - 2 && x > stops[i + 1][0]) i++;
  const [a, ar, ag, ab] = stops[i];
  const [b, br, bg, bb] = stops[i + 1];
  const f = (x - a) / (b - a || 1);
  return [Math.round(ar + (br - ar) * f), Math.round(ag + (bg - ag) * f), Math.round(ab + (bb - ab) * f)];
}
/**
 * Colour table: 256 RGBA entries for t = 0..1 (t = position between the cut-offs; the last
 * entry is "past the upper cut-off"). `curve` and the alpha ramp are baked in, so drawing a
 * cell is one table read instead of a colour calculation (the hot loop runs ~1M times a frame).
 */
function colorLUT(stops: [number, number, number, number][], curve: number, a0: number, a1: number, alphaMul: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const v = i === 255 ? 1 : Math.pow(i / 254, curve) * 0.95;
    const [r, g, b] = stopColor(stops, v);
    out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b;
    out[i * 4 + 3] = Math.round(255 * Math.min(1, (a0 + a1 * Math.sqrt(v)) * alphaMul));
  }
  return out;
}

/**
 * Value at a percentile of a list. Big lists (a heatmap can hold 1M+ cells) are sampled
 * evenly down to ~20k first: same percentile within a fraction of a percent, ~50× faster.
 */
function pctOf(vals: number[], p: number): number {
  if (!vals.length) return 0;
  let v = vals;
  if (vals.length > 20_000) {
    const stride = vals.length / 20_000;
    v = new Array(20_000);
    for (let i = 0; i < 20_000; i++) v[i] = vals[Math.floor(i * stride)];
  }
  v.sort((a, b) => a - b);
  return v[Math.min(v.length - 1, Math.max(0, Math.floor(v.length * p)))];
}

/** Magnifier (hover grid, OpenMarket-style): 3 time columns × 7 price rows around the cursor. */
export interface MagGrid {
  key: string;                 // changes when the centre cell changes
  times: (number | null)[];    // column times (ms), left → right
  rows: { px: number; vals: (number | null)[]; est?: boolean[] }[]; // top (high price) → bottom
}

// Two-tone (OpenMarket-style): bids in teal, asks in rose; brightest = white.
const BID_STOPS: [number, number, number, number][] = [[0, 6, 30, 40], [0.45, 20, 140, 150], [0.8, 90, 230, 210], [1, 240, 255, 250]];
const ASK_STOPS: [number, number, number, number][] = [[0, 40, 12, 22], [0.45, 170, 40, 70], [0.8, 250, 120, 120], [1, 255, 245, 240]];

export class HeatmapLayer extends Layer {
  frames: HeatFrame[] = [];
  /** Candle closes aligned with `times` (to split bids from asks in two-tone). */
  closes: number[] = [];
  /** Percentile (0..1) above which a cell is white. */
  upper = 0.97;
  /** Percentile (0..1) below which a cell isn't drawn. */
  lower = 0.4;
  /** 0 = full brightness, 0.8 = heavily dimmed. */
  dim = 0;
  /** Contrast from cells on screen (Bookmap) or the last 5 minutes. */
  scope: "view" | "recent" = "view";
  tone: "ice" | "bookmap" | "two" = "ice";
  private view = new View("bottom", (target) => this.drawHeat(target));
  private img: HTMLCanvasElement | null = null;
  // Buffers reused across draws (a draw used to allocate thousands of small arrays).
  private bufVals = new Float32Array(0);
  private bufMask = new Uint8Array(0);
  private bufPrev = new Float32Array(0);
  private bufNext = new Float32Array(0);
  private bufMed = new Float32Array(0);
  /** Persistence filter: each cell = median of itself and its neighbours in time. */
  steady = true;
  /** Columns from the last draw (media px), for the magnifier. */
  private lastCols: { x1: number; x2: number; f: HeatFrame; c: HeatFrame | null }[] = [];
  paneViews() { return this.enabled ? [this.view] : []; }

  /**
   * Hover grid in the book's own ticks: the fine book's exact sizes where it reaches,
   * the coarse book's estimate (its size spread per fine tick, flagged `est`) beyond.
   */
  magnify(x: number, y: number): MagGrid | null {
    const s = this.series;
    if (!this.enabled || !s || !this.lastCols.length) return null;
    const price = s.coordinateToPrice(y) as number | null;
    if (price == null) return null;
    const idx = this.lastCols.findIndex((c) => x >= c.x1 && x < c.x2);
    if (idx < 0) return null;
    const tick = this.lastCols[idx].f.tick;
    if (!(tick > 0)) return null;
    const k0 = Math.round(price / tick);
    const look = (col: { f: HeatFrame; c: HeatFrame | null } | undefined, p: number): [number | null, boolean] => {
      if (!col) return [null, false];
      const hit = col.f.levels.find(([lp]) => Math.abs(lp - p) < tick / 2);
      if (hit) return [hit[1], false];
      let flo = Infinity, fhi = -Infinity;
      for (const [lp] of col.f.levels) { flo = Math.min(flo, lp); fhi = Math.max(fhi, lp); }
      if (p >= flo && p <= fhi) return [0, false];
      const c = col.c;
      if (!c) return [null, false];
      const ch = c.levels.find(([lp]) => Math.abs(lp - p) <= c.tick / 2);
      return ch ? [(ch[1] * tick) / c.tick, true] : [0, true];
    };
    const cols = [this.lastCols[idx - 1], this.lastCols[idx], this.lastCols[idx + 1]];
    const rows: MagGrid["rows"] = [];
    for (let k = k0 + 3; k >= k0 - 3; k--) {
      const p = Number((k * tick).toPrecision(10));
      const cells = cols.map((c) => look(c, p));
      rows.push({ px: p, vals: cells.map((c) => c[0]), est: cells.map((c) => c[1]) });
    }
    return { key: `b:${idx}:${k0}`, times: cols.map((c) => c?.f.t ?? null), rows };
  }

  /** Close of the candle at time t (for the bid/ask split). */
  private closeAt(t: number): number {
    const ts = this.times;
    if (!ts.length || !this.closes.length) return 0;
    let lo = 0, hi = ts.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ts[m] <= t) lo = m; else hi = m - 1; }
    return this.closes[lo] ?? 0;
  }

  // How it draws (Bookmap / OpenMarket parity):
  //  • Every frame is re-binned onto ONE price grid of ~2px rows for the current
  //    zoom, so rows are the same height whatever tick the data came in at (no
  //    $100 blocks from the coarse book), and they get finer as you zoom in.
  //  • Values are dollars per row: a coarse level is spread evenly over the rows
  //    it covers, so a $100 bin is only as bright as its density — not as bright
  //    as a real wall. Where the fine book reaches, it replaces the coarse one.
  //  • Cut-offs are percentiles of the rows on screen (or the last 5 min).
  //  • Built as one image (a pixel per column × row) and drawn in one go.
  //  • A frame stretches to the next one, but never more than 5 min, so short
  //    recording gaps are filled and long ones stay honest (dark).
  private drawHeat(target: Target) {
    const tm = this.timeMap();
    const s = this.series;
    if (!tm || !s || this.frames.length < 2) return;
    target.useBitmapCoordinateSpace(({ context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr, bitmapSize }) => {
      const W = bitmapSize.width, H = bitmapSize.height;
      const mediaH = H / vr;
      const pTop = s.coordinateToPrice(0), pBot = s.coordinateToPrice(mediaH);
      if (pTop == null || pBot == null) return;
      const hiP = Math.max(pTop as number, pBot as number), loP = Math.min(pTop as number, pBot as number);
      const nRows = Math.max(40, Math.min(600, Math.floor(mediaH / 2)));
      const rowP = (hiP - loP) / nRows;
      if (!(rowP > 0)) return;

      // Columns: fine frames lead; the latest coarse frame at or before each fills beyond the fine book's reach.
      const fine = this.frames.filter((f) => !f.coarse);
      const coarse = this.frames.filter((f) => f.coarse);
      const lead = fine.length >= 2 ? fine : coarse;
      // History mixes 15-min rollups (older than 6h), 1-min frames and 1s live frames, so a
      // frame's reach is set by its own spacing: up to 2.5× the gap since the frame before it.
      // (A fixed 5-min cap drew 15-min frames a third wide → dotted columns.) Real recording
      // gaps still stay dark. Coarse frames pair with fine ones within 20 min.
      const reach = (list: HeatFrame[], i: number) => {
        const prev = i > 0 ? list[i].t - list[i - 1].t : (list[i + 1]?.t ?? list[i].t + 60_000) - list[i].t;
        return Math.max(90_000, 2.5 * Math.min(prev, 15 * 60_000));
      };
      const MAX_SPAN = 20 * 60_000;
      type Col = { x1: number; x2: number; vals: Float32Array; t: number; tick: number };
      const cols: Col[] = [];
      let ci = 0;
      let prevX2 = -Infinity;
      const spread = (vals: Float32Array, f: HeatFrame, skip: { lo: number; hi: number } | null) => {
        const half = f.tick / 2;
        for (const [px, u] of f.levels) {
          const a = px - half, b = px + half;
          if (b < loP || a > hiP || !(u > 0)) continue;
          const r0 = Math.max(0, Math.floor((a - loP) / rowP)), r1 = Math.min(nRows - 1, Math.floor((b - loP) / rowP));
          for (let r = r0; r <= r1; r++) {
            const rl = loP + r * rowP, rh = rl + rowP;
            if (skip && rl >= skip.lo && rh <= skip.hi) continue;
            const ov = Math.min(b, rh) - Math.max(a, rl);
            if (ov > 0) vals[r] += (u * ov) / f.tick;
          }
        }
      };
      // Pass 1: one column per lead frame — fine values, which rows the fine book covers, and its coarse frame.
      type Raw = { x1: number; x2: number; t: number; fineVals: Float32Array; mask: Uint8Array; coarse: HeatFrame | null };
      const raws: Raw[] = [];
      // At most one column per bitmap pixel; buffers sized for that and reused.
      const maxCols = Math.min(lead.length, W) + 1;
      const need = maxCols * nRows;
      if (this.bufVals.length < need) {
        this.bufVals = new Float32Array(need); this.bufMask = new Uint8Array(need);
        this.bufPrev = new Float32Array(need); this.bufNext = new Float32Array(need);
      }
      const leadIdx: number[] = [];
      for (let i = 0; i < lead.length; i++) {
        const f = lead[i];
        const t2 = Math.min(lead[i + 1]?.t ?? (f.span ? f.t + f.span : Math.min(Date.now(), f.t + 60_000)), f.t + reach(lead, i));
        const xa = tm.x(f.t), xb = tm.x(t2);
        if (xa == null || xb == null) continue;
        let x1 = Math.round(xa * hr);
        const x2 = Math.round(xb * hr);
        if (x2 <= 0 || x1 >= W) continue;
        if (x1 < prevX2) x1 = prevX2;
        if (x2 - x1 < 1) continue;
        prevX2 = x2;
        if (raws.length >= maxCols) break;
        const off = raws.length * nRows;
        const fineVals = this.bufVals.subarray(off, off + nRows); fineVals.fill(0);
        const mask = this.bufMask.subarray(off, off + nRows); mask.fill(0);
        let cf: HeatFrame | null = null;
        if (lead === fine) {
          let fl = Infinity, fh = -Infinity;
          for (const [px] of f.levels) { fl = Math.min(fl, px - f.tick / 2); fh = Math.max(fh, px + f.tick / 2); }
          if (isFinite(fl)) for (let r = 0; r < nRows; r++) { const rl = loP + r * rowP; if (rl >= fl && rl + rowP <= fh) mask[r] = 1; }
          while (ci + 1 < coarse.length && coarse[ci + 1].t <= f.t) ci++;
          const c = coarse[ci];
          if (c && c.t <= f.t && f.t - c.t < MAX_SPAN) cf = c;
        }
        spread(fineVals, f, null);
        raws.push({ x1, x2, t: f.t, fineVals, mask, coarse: cf });
        leadIdx.push(i);
      }
      // Pass 2: for each row, the nearest fine reading in time (before or after, within 60 min).
      // Walls tend to sit at one price for hours, so this tells us WHERE inside a coarse
      // $100 bin its dollars belong — a thin line instead of a block.
      const MEM_MS = 60 * 60_000;
      const prevV = raws.map((_, i) => this.bufPrev.subarray(i * nRows, (i + 1) * nRows));
      const nextV = raws.map((_, i) => this.bufNext.subarray(i * nRows, (i + 1) * nRows));
      if (lead === fine) {
        const v = new Float32Array(nRows), vt = new Float64Array(nRows).fill(-Infinity);
        for (let i = 0; i < raws.length; i++) {
          const R = raws[i];
          for (let r = 0; r < nRows; r++) if (R.mask[r]) { v[r] = R.fineVals[r]; vt[r] = R.t; }
          if (R.coarse) { const snap = prevV[i]; for (let r = 0; r < nRows; r++) snap[r] = R.t - vt[r] <= MEM_MS ? v[r] : 0; }
        }
        v.fill(0); vt.fill(Infinity);
        for (let i = raws.length - 1; i >= 0; i--) {
          const R = raws[i];
          if (R.coarse) { const snap = nextV[i]; for (let r = 0; r < nRows; r++) snap[r] = vt[r] - R.t <= MEM_MS ? v[r] : 0; }
          for (let r = 0; r < nRows; r++) if (R.mask[r]) { v[r] = R.fineVals[r]; vt[r] = R.t; }
        }
      }
      // Pass 3: columns = fine rows + coarse dollars outside the fine book, placed by those weights.
      for (let i = 0; i < raws.length; i++) {
        const R = raws[i];
        const vals = R.fineVals;
        const c = R.coarse;
        if (c) {
          const half = c.tick / 2;
          const pv = prevV[i], nv = nextV[i];
          for (const [px, u] of c.levels) {
            const a = px - half, b = px + half;
            if (b < loP || a > hiP || !(u > 0)) continue;
            const r0 = Math.max(0, Math.floor((a - loP) / rowP)), r1 = Math.min(nRows - 1, Math.floor((b - loP) / rowP));
            // Share of this bin the fine book doesn't already cover.
            let open = 0, wsum = 0;
            for (let r = r0; r <= r1; r++) {
              if (R.mask[r]) continue;
              const rl = loP + r * rowP;
              const ov = Math.min(b, rl + rowP) - Math.max(a, rl);
              if (ov <= 0) continue;
              open += ov;
              wsum += Math.max(pv[r] ?? 0, nv[r] ?? 0);
            }
            if (open <= 0) continue;
            const usd = (u * open) / c.tick;
            for (let r = r0; r <= r1; r++) {
              if (R.mask[r]) continue;
              const rl = loP + r * rowP;
              const ov = Math.min(b, rl + rowP) - Math.max(a, rl);
              if (ov <= 0) continue;
              // Mostly where the fine book saw size; a little spread evenly so nothing vanishes.
              const w = wsum > 0 ? 0.85 * (Math.max(pv[r] ?? 0, nv[r] ?? 0) / wsum) + 0.15 * (ov / open) : ov / open;
              vals[r] += usd * w;
            }
          }
        }
        cols.push({ x1: R.x1, x2: R.x2, vals, t: R.t, tick: lead[leadIdx[i]].tick });
      }
      this.lastCols = raws.map((R, i) => ({ x1: R.x1 / hr, x2: R.x2 / hr, f: lead[leadIdx[i]], c: R.coarse }));
      if (!cols.length) return;

      // Steady view: each cell becomes the median of itself and the columns either side.
      // Size that flashes for a single frame (market makers re-quoting near price) fades back
      // to its neighbours; size that holds — walls — is untouched. Bookmap reads calm for the
      // same reason: what persists stands out.
      if (this.steady && cols.length >= 3) {
        const needM = cols.length * nRows;
        if (this.bufMed.length < needM) this.bufMed = new Float32Array(needM);
        const med = this.bufMed;
        for (let i = 0; i < cols.length; i++) {
          const a = cols[i - 1]?.vals ?? cols[i].vals, b = cols[i].vals, c = cols[i + 1]?.vals ?? cols[i].vals;
          const o = i * nRows;
          for (let r = 0; r < nRows; r++) {
            const x = a[r], y = b[r], z = c[r];
            med[o + r] = x > y ? (y > z ? y : x > z ? z : x) : (x > z ? x : y > z ? z : y);
          }
        }
        for (let i = 0; i < cols.length; i++) cols[i].vals = med.subarray(i * nRows, (i + 1) * nRows);
      }

      // Cut-offs from the rows being drawn.
      const pool: number[] = [];
      const cutT = Date.now() - 5 * 60_000;
      for (const c of cols) {
        if (this.scope === "recent" && c.t < cutT) continue;
        for (let r = 0; r < nRows; r++) if (c.vals[r] > 0) pool.push(c.vals[r]);
      }
      if (pool.length < 8) return;
      const lo = pctOf(pool, this.lower), hi = pctOf(pool, this.upper) || 1;
      const span = Math.max(hi - lo, 1e-9);
      const alphaMul = 1 - this.dim;

      // One image: W columns × nRows rows (row 0 = top = highest price), then stretched to the pane.
      const iw = Math.min(W, 4096);
      const sx = iw / W;
      const img = (this.img ??= document.createElement("canvas"));
      if (img.width !== iw || img.height !== nRows) { img.width = iw; img.height = nRows; }
      const ictx = img.getContext("2d");
      if (!ictx) return;
      const data = ictx.createImageData(iw, nRows);
      const px = data.data;
      const lutMain = this.tone === "ice" ? colorLUT(ICE_STOPS, 0.55, 0.5, 0.5, alphaMul) : colorLUT(BOOK_STOPS, 1.7, 0.3, 0.7, alphaMul);
      const lutBid = this.tone === "two" ? colorLUT(BID_STOPS, 1.7, 0.3, 0.7, alphaMul) : lutMain;
      const lutAsk = this.tone === "two" ? colorLUT(ASK_STOPS, 1.7, 0.3, 0.7, alphaMul) : lutMain;
      for (const c of cols) {
        const cx1 = Math.max(0, Math.floor(c.x1 * sx)), cx2 = Math.min(iw, Math.max(cx1 + 1, Math.ceil(c.x2 * sx)));
        const mid = this.tone === "two" ? this.closeAt(c.t) : 0;
        const midRow = this.tone === "two" ? (mid - loP) / rowP - 0.5 : -1;
        // Zoomed in far enough that a price level spans 3+ rows: leave its top row dark,
        // so neighbouring levels read as separate lines (Bookmap's look), not one block.
        const gapTick = c.tick > 0 && c.tick / rowP >= 3 ? c.tick : 0;
        for (let r = 0; r < nRows; r++) {
          const u = c.vals[r];
          if (u <= lo) continue;
          if (gapTick) {
            const centre = loP + (r + 0.5) * rowP;
            const d = (((centre + gapTick / 2) % gapTick) + gapTick) % gapTick; // distance below the level's top edge
            if (gapTick - d < rowP) continue;
          }
          const li = (u >= hi ? 255 : Math.min(254, Math.floor(((u - lo) / span) * 254))) * 4;
          const lut = this.tone === "two" ? (r < midRow ? lutBid : lutAsk) : lutMain;
          const o0 = ((nRows - 1 - r) * iw) * 4;
          for (let x = cx1; x < cx2; x++) {
            const o = o0 + x * 4;
            px[o] = lut[li]; px[o + 1] = lut[li + 1]; px[o + 2] = lut[li + 2]; px[o + 3] = lut[li + 3];
          }
        }
      }
      ictx.putImageData(data, 0, 0);
      fadeBehindLegend(ictx, iw, nRows, this.legendBox, W / hr, mediaH);
      // Rows map to price linearly; place the image between the visible top and bottom prices.
      const yTop = s.priceToCoordinate(hiP), yBot = s.priceToCoordinate(loP);
      if (yTop == null || yBot == null) return;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, iw, nRows, 0, Math.round(yTop * vr), W, Math.round((yBot - yTop) * vr));
      ctx.restore();
    });
  }
}

// ─── Volume profile (session, right edge of the price pane) ──────
export class ProfileLayer extends Layer {
  bins: { lo: number; hi: number; vol: number; buy: number; sell: number }[] = [];
  poc = 0;
  vah = 0;
  val = 0;
  /** Share of the pane width the longest row takes. */
  widthFrac = 0.22;
  /** Which edge the rows grow from. */
  side: "right" | "left" = "right";
  /** split = buy | sell per row · total = one bar · delta = buy − sell, coloured by the winner. */
  display: "split" | "total" | "delta" = "split";
  up = "31,184,128";
  down = "239,68,68";
  /** Which indicator these rows belong to (for double-click → settings). */
  owner: "vpvr" | "profile" | null = null;
  // Under the candles, so price stays readable through the profile.
  private view = new View("bottom", (target) => this.drawProfile(target));
  paneViews() { return this.enabled ? [this.view] : []; }
  /** Rows as drawn at the current zoom. */
  private rows() {
    const s = this.series, b0 = this.bins[0];
    const a = b0 && s?.priceToCoordinate(b0.hi), b = b0 && s?.priceToCoordinate(b0.lo);
    return a == null || b == null ? this.bins : mergeRows(this.bins, Math.abs(b - a));
  }
  /** Is (x, y) — pane pixels — on a drawn row? Rows thinner than 12px count as 12px wide. */
  hit(x: number, y: number, paneWidth: number): boolean {
    const s = this.series;
    if (!this.enabled || !s || !this.bins.length) return false;
    const delta = this.display === "delta";
    const bins = this.rows();
    let maxV = 1;
    for (const b of bins) { const m = delta ? Math.abs(b.buy - b.sell) : b.vol; if (m > maxV) maxV = m; }
    const maxW = paneWidth * this.widthFrac;
    for (const b of bins) {
      const ya = s.priceToCoordinate(b.hi), yb = s.priceToCoordinate(b.lo);
      if (ya == null || yb == null || y < Math.min(ya, yb) - 1 || y > Math.max(ya, yb) + 1) continue;
      const w = Math.max(12, (((delta ? Math.abs(b.buy - b.sell) : b.vol) / maxV) * maxW));
      return this.side === "left" ? x <= 2 + w : x >= paneWidth - 2 - w;
    }
    return false;
  }

  // Rows are split buy | sell, anchored to the chosen edge. Value area brighter,
  // outside dimmer, POC row brightest.
  private drawProfile(target: Target) {
    const s = this.series;
    if (!s || !this.bins.length) return;
    const delta = this.display === "delta";
    const bins = this.rows();
    let maxV = 1;
    for (const b of bins) { const m = delta ? Math.abs(b.buy - b.sell) : b.vol; if (m > maxV) maxV = m; }
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const maxW = mediaSize.width * this.widthFrac;
      const left = this.side === "left";
      for (const b of bins) {
        const ya = s.priceToCoordinate(b.hi);
        const yb = s.priceToCoordinate(b.lo);
        if (ya == null || yb == null) continue;
        const { top, h } = snapRow(ctx, ya, yb);
        if (top > mediaSize.height || top + h < 0) continue;
        const net = b.buy - b.sell;
        const w = ((delta ? Math.abs(net) : b.vol) / maxV) * maxW;
        if (w < 0.5) continue;
        const mid = (b.lo + b.hi) / 2;
        const isPoc = this.poc >= b.lo && this.poc <= b.hi;
        const inVa = mid >= this.val && mid <= this.vah;
        const a = rowAlpha(inVa);
        // Row spans [x0, x0 + w]; buy part and POC mark sit on the inner (candle) side.
        const x0 = left ? 2 : mediaSize.width - 2 - w;
        if (this.display === "split") {
          const wb = b.vol > 0 ? w * (b.buy / b.vol) : 0;
          ctx.fillStyle = `rgba(${this.up},${a})`;
          ctx.fillRect(left ? x0 + w - wb : x0, top, wb, h);
          ctx.fillStyle = `rgba(${this.down},${a})`;
          const g = splitGap(wb, w - wb);
          ctx.fillRect(left ? x0 : x0 + wb + g, top, w - wb - g, h);
        } else if (delta) {
          ctx.fillStyle = `rgba(${net >= 0 ? this.up : this.down},${a})`;
          ctx.fillRect(x0, top, w, h);
        } else {
          // Neutral rows with the busiest price picked out, so the shape reads first.
          ctx.fillStyle = isPoc ? "rgb(140,196,245)" : `rgba(214,218,228,${inVa ? 0.78 : 0.3})`;
          ctx.fillRect(x0, top, w, h);
        }
        if (isPoc && this.display !== "total") {
          ctx.fillStyle = "rgb(140,196,245)";
          ctx.fillRect(left ? x0 + w - 2 : x0, top, 2, h);
        }
      }
    });
  }
}

// ─── Liquidation map (bars on the price-axis edge) ───────────────
// Each row is a price band; its length is the USD that gets force-closed
// there (longs = forced sells, shorts = forced buys), from ~10k tracked
// wallets. Bands are rebuilt for the visible range on every draw, so the
// map stays readable at any zoom.
// Bar length ∝ usd^0.7: one giant cluster no longer flattens every other row
// to a sliver. Labels and the hover card always show the real dollars.
const barLen = (usd: number, max: number) => Math.pow(usd / max, 0.7);

export class LiqMapLayer extends Layer {
  /** Height (px) of the legend at the top left. */
  quietTop = 0;
  levels: LiqRow[] = [];
  side: "right" | "left" = "right";
  widthFrac = 0.18;
  longRgb = "245,158,11";
  shortRgb = "96,165,250";
  /** Cursor in pane pixels (null = off the chart). */
  hover: { x: number; y: number } | null = null;
  /** Current price: rows below are long clusters, above short clusters. */
  price = 0;
  /** Rows smaller than this share of the biggest row near price are hidden. */
  minShare = 0.1;
  /** The nearest cluster each side (same numbers as the legend and axis pills): always drawn and labelled. */
  pinned: { px: number; usd: number; long: boolean }[] = [];
  private bands: LiqBand[] = [];
  private maxUsd = 1;
  private view = new View("normal", (target) => this.drawMap(target));
  paneViews() { return this.enabled ? [this.view] : []; }

  /** The band under (x, y), if the cursor is on a drawn bar (thin bars count as 14px). */
  bandAt(x: number, y: number, paneWidth: number): LiqBand | null {
    const s = this.series;
    if (!this.enabled || !s) return null;
    const maxW = paneWidth * this.widthFrac;
    for (const b of this.bands) {
      const tot = b.longUsd + b.shortUsd;
      if (tot <= 0) continue;
      const ya = s.priceToCoordinate(b.hi), yb = s.priceToCoordinate(b.lo);
      if (ya == null || yb == null || y < Math.min(ya, yb) || y > Math.max(ya, yb)) continue;
      const w = Math.max(14, barLen(tot, this.maxUsd) * maxW);
      return (this.side === "left" ? x <= 2 + w : x >= paneWidth - 2 - w) ? b : null;
    }
    return null;
  }

  private drawMap(target: Target) {
    const s = this.series;
    if (!s || !this.levels.length) { this.bands = []; return; }
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const H = mediaSize.height, Wd = mediaSize.width;
      const pTop = s.coordinateToPrice(0), pBot = s.coordinateToPrice(H);
      if (pTop == null || pBot == null) return;
      const hi = Math.max(pTop as number, pBot as number), lo = Math.min(pTop as number, pBot as number);
      // ~5px rows; log-scale charts still read fine at this density.
      const n = Math.max(20, Math.min(240, Math.floor(H / 5)));
      this.bands = bandLevels(this.levels, lo, hi, n);
      let max = 0;
      for (const b of this.bands) max = Math.max(max, b.longUsd + b.shortUsd);
      if (max <= 0) return;
      this.maxUsd = max;
      const maxW = Wd * this.widthFrac;
      const left = this.side === "left";
      // Rows under a tenth of the biggest row NEAR PRICE (±15%) are hidden so clusters stand
      // apart. Measured near price so one far-away giant can't hide the clusters that matter.
      let nearMax = 0;
      for (const b of this.bands) {
        const mid = (b.lo + b.hi) / 2;
        if (this.price > 0 && Math.abs(mid - this.price) / this.price <= 0.15) nearMax = Math.max(nearMax, b.longUsd + b.shortUsd);
      }
      const minShow = (nearMax || max) * this.minShare;
      // Bands holding a pinned (nearest) cluster are never hidden.
      const pinnedBand = new Map<LiqBand, { px: number; usd: number; long: boolean }>();
      for (const p of this.pinned) {
        let best: LiqBand | null = null, bestD = Infinity;
        for (const b of this.bands) {
          if (b.longUsd + b.shortUsd <= 0) continue;
          const d = p.px >= b.lo && p.px < b.hi ? 0 : Math.min(Math.abs(p.px - b.lo), Math.abs(p.px - b.hi));
          if (d < bestD) { bestD = d; best = b; }
        }
        if (best) pinnedBand.set(best, p);
      }
      for (const b of this.bands) if (!pinnedBand.has(b) && b.longUsd + b.shortUsd < minShow) { b.longUsd = 0; b.shortUsd = 0; b.sharpsUsd = 0; b.wallets = 0; }
      // Clusters: runs of adjacent visible rows on the same side of price. Each is
      // labelled with its whole total at its widest row; the 3 widest in view only.
      const clusters: { usd: number; widest: LiqBand; long: boolean; members: LiqBand[] }[] = [];
      let cur: { usd: number; widest: LiqBand; long: boolean; members: LiqBand[] } | null = null;
      for (const b of this.bands) {
        const tot = b.longUsd + b.shortUsd;
        const long = (b.lo + b.hi) / 2 < this.price;
        if (tot <= 0) { cur = null; continue; }
        if (cur && cur.long === long) {
          cur.usd += tot;
          cur.members.push(b);
          if (tot > cur.widest.longUsd + cur.widest.shortUsd) cur.widest = b;
        } else {
          cur = { usd: tot, widest: b, long, members: [b] };
          clusters.push(cur);
        }
      }
      // Labels: the nearest cluster each side first (its number matches the legend), then the widest others, 4 max.
      const labelOf = new Map<LiqBand, { usd: number; long: boolean }>();
      for (const [b, p] of pinnedBand) labelOf.set(b, { usd: p.usd, long: p.long });
      const pinnedClusters = new Set(clusters.filter((c) => c.members.some((b) => pinnedBand.has(b))));
      for (const c of clusters.sort((a, b) => (b.widest.longUsd + b.widest.shortUsd) - (a.widest.longUsd + a.widest.shortUsd))) {
        if (labelOf.size >= 4) break;
        if (pinnedClusters.has(c) || labelOf.has(c.widest)) continue;
        labelOf.set(c.widest, { usd: c.usd, long: c.long });
      }
      let hoverBand: LiqBand | null = null;
      const labels: { y: number; x0: number; w: number; cl: { usd: number; long: boolean }; pinned: boolean }[] = [];
      if (this.hover) hoverBand = this.bandAt(this.hover.x, this.hover.y, Wd);
      ctx.font = "500 10px Inter, system-ui, sans-serif";
      ctx.textBaseline = "middle";
      for (const b of this.bands) {
        const tot = b.longUsd + b.shortUsd;
        if (tot <= 0) continue;
        const ya = s.priceToCoordinate(b.hi), yb = s.priceToCoordinate(b.lo);
        if (ya == null || yb == null) continue;
        const { top, h } = snapRow(ctx, ya, yb);
        const w = barLen(tot, max) * maxW;
        if (w < 0.5) continue;
        const v = tot / max;
        // On the left edge the top rows share the legend's strip: faint there, and unlabelled,
        // so the legend stays readable. Hovering still shows the row in full.
        const quiet = left && top < this.quietTop;
        const a = hoverBand === b ? 0.95 : (0.22 + 0.6 * Math.sqrt(v)) * (quiet ? 0.28 : 1);
        const x0 = left ? 2 : Wd - 2 - w;
        const wl = w * (b.longUsd / tot);
        // Long part on the candle side, short part on the edge side.
        ctx.fillStyle = `rgba(${this.longRgb},${a})`;
        ctx.fillRect(left ? x0 + w - wl : x0, top, wl, h);
        ctx.fillStyle = `rgba(${this.shortRgb},${a})`;
        ctx.fillRect(left ? x0 : x0 + wl, top, w - wl, h);
        const cl = labelOf.get(b);
        if (cl && !quiet && hoverBand !== b) labels.push({ y: top + h / 2, x0, w, cl, pinned: pinnedBand.has(b) });
      }
      // Labels after the bars: nearest clusters first, then by size; skip any that would overlap one already drawn.
      ctx.font = "600 10px Inter, system-ui, sans-serif";
      const placed: number[] = [];
      for (const L of labels.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.cl.usd - a.cl.usd)) {
        if (placed.some((y) => Math.abs(y - L.y) < 13)) continue;
        placed.push(L.y);
        const label = `$${k(L.cl.usd)} liq`;
        const tw = ctx.measureText(label).width;
        const lx = left ? L.x0 + L.w + 5 : L.x0 - 5 - tw;
        ctx.fillStyle = `rgba(${L.cl.long ? this.longRgb : this.shortRgb},0.95)`;
        ctx.fillText(label, lx, L.y);
      }
      ctx.font = "500 10px Inter, system-ui, sans-serif";
      // Hover card next to the row.
      if (hoverBand) {
        const b = hoverBand;
        const tot = b.longUsd + b.shortUsd;
        const mid = s.priceToCoordinate((b.lo + b.hi) / 2) ?? 0;
        const sh = tot > 0 ? Math.round((b.sharpsUsd / tot) * 100) : 0;
        const lines = [
          `$${k(tot)} liquidated here`,
          b.longUsd >= b.shortUsd ? `$${k(b.longUsd)} longs${b.shortUsd > 0 ? ` · $${k(b.shortUsd)} shorts` : ""}` : `$${k(b.shortUsd)} shorts${b.longUsd > 0 ? ` · $${k(b.longUsd)} longs` : ""}`,
          `${b.wallets} wallet${b.wallets === 1 ? "" : "s"}${sh > 0 ? ` · ${sh}% sharps` : ""}`,
        ];
        ctx.font = "500 11px Inter, system-ui, sans-serif";
        const cw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16;
        const ch = lines.length * 16 + 10;
        const w = barLen(tot, max) * maxW;
        let cx = left ? 2 + w + 8 : Wd - 2 - w - 8 - cw;
        cx = Math.max(4, Math.min(Wd - cw - 4, cx));
        const cy = Math.max(4, Math.min(H - ch - 4, mid - ch / 2));
        ctx.fillStyle = "rgba(15,15,18,0.96)";
        ctx.strokeStyle = "rgba(255,255,255,0.10)";
        ctx.beginPath();
        ctx.roundRect(cx, cy, cw, ch, 6);
        ctx.fill();
        ctx.stroke();
        lines.forEach((l, i) => {
          ctx.fillStyle = i === 0 ? "rgba(237,237,239,0.98)" : "rgba(237,237,239,0.66)";
          ctx.font = i === 0 ? "600 11px Inter, system-ui, sans-serif" : "500 11px Inter, system-ui, sans-serif";
          ctx.fillText(l, cx + 8, cy + 13 + i * 16);
        });
      }
    });
  }
}

// ─── Liquidation heatmap (map history behind the candles) ────────
// One column per recorded frame (5 min), from its time to the next frame's;
// each cell is a price row, brighter = more USD liquidated there. Palette is
// one amber ramp (the liquidation map's colour), distinct from the blue order-book heatmap.
const LIQ_STOPS: [number, number, number, number][] = [
  [0, 74, 30, 10], [0.35, 158, 66, 14], [0.7, 242, 152, 36], [1, 255, 240, 205],
];

export class LiqHeatLayer extends Layer {
  frames: LiqHeatFrame[] = [];
  /** Global intensity (0.2–1). */
  opacity = 0.85;
  upper = 0.97;
  lower = 0.1;
  private lastSpans: { x1: number; x2: number; f: LiqHeatFrame }[] = [];
  /** Hover grid: the recorded rows (0.2% of price) around the cursor, in USD. */
  magnify(x: number, y: number): MagGrid | null {
    const s = this.series;
    if (!this.enabled || !s || !this.lastSpans.length) return null;
    const price = s.coordinateToPrice(y) as number | null;
    if (price == null) return null;
    const idx = this.lastSpans.findIndex((c) => x >= c.x1 && x < c.x2);
    if (idx < 0) return null;
    const step = this.lastSpans[idx].f.step;
    if (!(step > 0)) return null;
    const k0 = Math.round(price / step);
    const cols = [this.lastSpans[idx - 1], this.lastSpans[idx], this.lastSpans[idx + 1]];
    const at = (f: LiqHeatFrame | undefined, p: number) => {
      if (!f) return null;
      const r = f.rows.find(([rp]) => Math.abs(rp - p) < f.step / 2);
      return r ? r[1] + r[2] : 0;
    };
    const rows: MagGrid["rows"] = [];
    for (let k = k0 + 3; k >= k0 - 3; k--) {
      const p = Number((k * step).toPrecision(8));
      rows.push({ px: p, vals: cols.map((c) => at(c?.f, p)) });
    }
    return { key: `l:${idx}:${k0}`, times: cols.map((c) => c?.f.t ?? null), rows };
  }
  /**
   * Price range that also shows the nearest big cluster within reach on each side. Clusters near
   * price get traded through, so at candle-only zoom the heatmap is often empty. Reach is 110%
   * of the candles' own range per side, so they keep about a third of the height at worst, usually half or more.
   */
  fitRange(lo: number, hi: number): { lo: number; hi: number } {
    const f = this.frames[this.frames.length - 1];
    const span = hi - lo;
    if (!this.enabled || !f || !(span > 0)) return { lo, hi };
    const reach = span * 1.1, half = f.step / 2;
    let up = 0, dn = 0, top = 0;
    const above: [number, number][] = [], below: [number, number][] = [];
    for (const [p, l, sh] of f.rows) {
      const u = l + sh;
      if (p < lo - 2 * reach || p > hi + 2 * reach) continue;
      top = Math.max(top, u);
      if (p > hi - half && p + half <= hi + reach) { above.push([p + half, u]); up = Math.max(up, u); }
      if (p < lo + half && p - half >= lo - reach) { below.push([p - half, u]); dn = Math.max(dn, u); }
    }
    // The nearest row at least half as big as the side's biggest. A side with nothing that
    // matters next to what sits further out isn't worth squeezing the candles for.
    let nHi = hi, nLo = lo;
    if (up >= top * 0.15) nHi = Math.max(hi, Math.min(...above.filter(([, u]) => u >= up / 2).map(([p]) => p)));
    if (dn >= top * 0.15) nLo = Math.min(lo, Math.max(...below.filter(([, u]) => u >= dn / 2).map(([p]) => p)));
    return isFinite(nHi) && isFinite(nLo) ? { lo: nLo, hi: nHi } : { lo, hi };
  }
  private view = new View("bottom", (target) => this.drawHeat(target));
  paneViews() { return this.enabled ? [this.view] : []; }

  private img: HTMLCanvasElement | null = null;

  // Same approach as the order-book heatmap: rows re-binned onto one grid of ~1.5px
  // for the current zoom (thin streaks when zoomed in, merged when zoomed out),
  // percentile cut-offs of what's on screen, a contrast curve, one image per draw.
  private drawHeat(target: Target) {
    const tm = this.timeMap();
    const s = this.series;
    if (!tm || !s || !this.frames.length) { this.lastSpans = []; return; }
    target.useBitmapCoordinateSpace(({ context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr, bitmapSize }) => {
      const W = bitmapSize.width, H = bitmapSize.height;
      const mediaH = H / vr;
      const pTop = s.coordinateToPrice(0), pBot = s.coordinateToPrice(mediaH);
      if (pTop == null || pBot == null) return;
      const hiP = Math.max(pTop as number, pBot as number), loP = Math.min(pTop as number, pBot as number);
      const nRows = Math.max(60, Math.min(900, Math.floor(mediaH / 1.5)));
      const rowP = (hiP - loP) / nRows;
      if (!(rowP > 0)) return;
      // A frame covers the time to the next one, but at most 2.5× the normal spacing:
      // a recording gap stays dark instead of the last frame being stretched across it.
      const gaps: number[] = [];
      for (let i = 1; i < this.frames.length; i++) gaps.push(this.frames[i].t - this.frames[i - 1].t);
      gaps.sort((a, b) => a - b);
      const MAX_SPAN = Math.max(10 * 60_000, 2.5 * (gaps[Math.floor(gaps.length / 2)] ?? 5 * 60_000));
      const cols: { x1: number; x2: number; vals: Float32Array }[] = [];
      this.lastSpans = [];
      let prevX2 = -Infinity;
      for (let i = 0; i < this.frames.length; i++) {
        const f = this.frames[i];
        const t2 = Math.min(this.frames[i + 1]?.t ?? Math.min(Date.now(), f.t + 5 * 60_000), f.t + MAX_SPAN);
        const xa = tm.x(f.t), xb = tm.x(t2);
        if (xa == null || xb == null) continue;
        let x1 = Math.round(xa * hr);
        const x2 = Math.round(xb * hr);
        if (x2 <= 0 || x1 >= W) continue;
        if (x1 < prevX2) x1 = prevX2;
        if (x2 - x1 < 1) continue;
        prevX2 = x2;
        this.lastSpans.push({ x1: x1 / hr, x2: x2 / hr, f });
        const vals = new Float32Array(nRows);
        const half = f.step / 2;
        for (const [px, l, sh] of f.rows) {
          const a = px - half, b = px + half;
          if (b < loP || a > hiP) continue;
          const u = l + sh;
          const r0 = Math.max(0, Math.floor((a - loP) / rowP)), r1 = Math.min(nRows - 1, Math.floor((b - loP) / rowP));
          if (r0 === r1) { vals[r0] += u; continue; }
          for (let r = r0; r <= r1; r++) {
            const rl = loP + r * rowP;
            const ov = Math.min(b, rl + rowP) - Math.max(a, rl);
            if (ov > 0) vals[r] += (u * ov) / f.step;
          }
        }
        cols.push({ x1, x2, vals });
      }
      if (!cols.length) return;
      const pool: number[] = [];
      for (const c of cols) for (let r = 0; r < nRows; r++) if (c.vals[r] > 0) pool.push(c.vals[r]);
      if (pool.length < 4) return;
      const lo = pctOf(pool, this.lower), hi = pctOf(pool, this.upper) || 1;
      const span = Math.max(hi - lo, 1e-9);
      const iw = Math.min(W, 4096), sx = iw / W;
      const img = (this.img ??= document.createElement("canvas"));
      if (img.width !== iw || img.height !== nRows) { img.width = iw; img.height = nRows; }
      const ictx = img.getContext("2d");
      if (!ictx) return;
      const data = ictx.createImageData(iw, nRows);
      const px = data.data;
      const lut = colorLUT(LIQ_STOPS, 1, 0.45, 0.5, this.opacity);
      for (const c of cols) {
        const cx1 = Math.max(0, Math.floor(c.x1 * sx)), cx2 = Math.min(iw, Math.max(cx1 + 1, Math.ceil(c.x2 * sx)));
        for (let r = 0; r < nRows; r++) {
          const u = c.vals[r];
          if (u <= lo) continue;
          const li = (u >= hi ? 255 : Math.min(254, Math.floor(((u - lo) / span) * 254))) * 4;
          const o0 = ((nRows - 1 - r) * iw) * 4;
          for (let x = cx1; x < cx2; x++) {
            const o = o0 + x * 4;
            px[o] = lut[li]; px[o + 1] = lut[li + 1]; px[o + 2] = lut[li + 2]; px[o + 3] = lut[li + 3];
          }
        }
      }
      ictx.putImageData(data, 0, 0);
      fadeBehindLegend(ictx, iw, nRows, this.legendBox, W / hr, mediaH);
      const yTop = s.priceToCoordinate(hiP), yBot = s.priceToCoordinate(loP);
      if (yTop == null || yBot == null) return;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, iw, nRows, 0, Math.round(yTop * vr), W, Math.round((yBot - yTop) * vr));
      ctx.restore();
    });
  }
}

// ─── Band fill (VWAP ±1σ) ────────────────────────────────────────
export class BandLayer extends Layer {
  /** g = segment key (an anchor period); defaults to the UTC day. A new g starts a new polygon. */
  points: { t: number; lo: number; hi: number; g?: number }[] = [];
  color = "rgba(224,179,65,0.04)";
  private view = new View("bottom", (target) => this.drawBand(target));
  paneViews() { return this.enabled ? [this.view] : []; }

  private drawBand(target: Target) {
    const tm = this.timeMap();
    const s = this.series;
    if (!tm || !s || this.points.length < 2) return;
    target.useMediaCoordinateSpace(({ context: ctx }) => {
      // One polygon per UTC day (VWAP resets daily — don't bridge the gap).
      let seg: { x: number; lo: number; hi: number }[] = [];
      let day = -1;
      const flush = () => {
        if (seg.length > 1) {
          ctx.beginPath();
          seg.forEach((p, i) => (i ? ctx.lineTo(p.x, p.hi) : ctx.moveTo(p.x, p.hi)));
          for (let i = seg.length - 1; i >= 0; i--) ctx.lineTo(seg[i].x, seg[i].lo);
          ctx.closePath();
          ctx.fillStyle = this.color;
          ctx.fill();
        }
        seg = [];
      };
      for (const p of this.points) {
        const d = p.g ?? Math.floor(p.t / 86_400_000);
        if (d !== day) { flush(); day = d; }
        const x = tm.barX(p.t);
        const yh = s.priceToCoordinate(p.hi);
        const yl = s.priceToCoordinate(p.lo);
        if (x == null || yh == null || yl == null) continue;
        seg.push({ x, lo: yl, hi: yh });
      }
      flush();
    });
  }
}

// ─── CVD ribbon: the gap between the line and its own average ────
export class RibbonLayer extends Layer {
  points: { t: number; v: number; avg: number }[] = [];
  up = "31,184,128";
  down = "239,68,68";
  private view = new View("bottom", (target) => this.drawRibbon(target));
  paneViews() { return this.enabled ? [this.view] : []; }

  private drawRibbon(target: Target) {
    const tm = this.timeMap();
    const s = this.series;
    if (!tm || !s || this.points.length < 2) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      type P = { x: number; a: number; b: number };
      let run: P[] = [], side = 0;
      // One polygon per run on the same side: no seams between bars.
      const flush = () => {
        if (run.length > 1) {
          ctx.beginPath();
          run.forEach((p, i) => (i ? ctx.lineTo(p.x, p.a) : ctx.moveTo(p.x, p.a)));
          for (let i = run.length - 1; i >= 0; i--) ctx.lineTo(run[i].x, run[i].b);
          ctx.closePath();
          ctx.fillStyle = `rgba(${side > 0 ? this.up : this.down},0.22)`;
          ctx.fill();
        }
        run = [];
      };
      for (const pt of this.points) {
        const x = tm.barX(pt.t), a = s.priceToCoordinate(pt.v), b = s.priceToCoordinate(pt.avg);
        if (x == null || a == null || b == null || x < -tm.spacing * 2 || x > mediaSize.width + tm.spacing * 2) { flush(); continue; }
        const cur: P = { x, a, b };
        const d = pt.v >= pt.avg ? 1 : -1;
        const last = run[run.length - 1];
        if (last && d !== side) {
          // Close the run where the two lines cross, and start the next one there.
          const g0 = last.a - last.b, g1 = a - b;
          const f = g0 === g1 ? 0 : g0 / (g0 - g1);
          const cx = last.x + (x - last.x) * f, cy = last.a + (a - last.a) * f;
          run.push({ x: cx, a: cy, b: cy });
          flush();
          run = [{ x: cx, a: cy, b: cy }];
        }
        side = d;
        run.push(cur);
      }
      flush();
    });
  }
}

// ─── Footprint ───────────────────────────────────────────────────
export class FootprintLayer extends Layer {
  bars: Map<number, FootprintBar> = new Map();
  row = 1;
  up = "31,184,128";
  down = "239,68,68";
  private view = new View("top", (target) => this.drawFp(target));
  paneViews() { return this.enabled ? [this.view] : []; }

  private drawFp(target: Target) {
    const tm = this.timeMap();
    const s = this.series;
    if (!tm || !s || !this.bars.size) return;
    const width = tm.spacing * 0.88;
    const yRow = (px: number) => {
      const a = s.priceToCoordinate(px + this.row);
      const b = s.priceToCoordinate(px);
      return a == null || b == null ? null : { top: Math.min(a, b), h: Math.abs(b - a) };
    };
    // Normalise colour by the busiest visible row.
    let maxRow = 1;
    for (const b of this.bars.values()) for (const r of b.rows) maxRow = Math.max(maxRow, r.buy + r.sell);
    const sample = yRow(this.times.length ? (this.bars.values().next().value?.pocPx ?? 0) : 0);
    const rowH = sample?.h ?? 0;
    const textMode = width >= 46 && rowH >= 10;

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.font = `${Math.min(10, Math.max(8, rowH - 2))}px "JetBrains Mono", monospace`;
      ctx.textBaseline = "middle";
      for (const bar of this.bars.values()) {
        const xc = tm.barX(bar.t);
        if (xc == null || xc + width < 0 || xc - width > mediaSize.width) continue;
        const x0 = xc - width / 2;
        const minUsd = maxRow * 0.02;
        bar.rows.forEach((r, i) => {
          const y = yRow(r.px);
          if (!y || y.top > mediaSize.height || y.top + y.h < 0) return;
          const tot = r.buy + r.sell;
          const net = r.buy - r.sell;
          const a = 0.12 + 0.6 * Math.sqrt(tot / maxRow);
          ctx.fillStyle = `rgba(${net >= 0 ? this.up : this.down},${a.toFixed(3)})`;
          ctx.fillRect(x0, y.top + 0.5, width, Math.max(1, y.h - 1));
          const imb = imbalanceAt(bar.rows, i, 3, minUsd);
          if (imb !== 0) {
            ctx.fillStyle = `rgb(${imb === 1 ? this.up : this.down})`;
            ctx.fillRect(imb === 1 ? x0 + width - 2 : x0, y.top + 0.5, 2, Math.max(1, y.h - 1));
          }
          if (r.px === bar.pocPx) {
            ctx.strokeStyle = "rgba(237,237,239,0.9)";
            ctx.lineWidth = 1;
            ctx.strokeRect(x0 + 0.5, y.top + 0.5, width - 1, Math.max(1, y.h - 1));
          }
          if (textMode) {
            ctx.fillStyle = "rgba(237,237,239,0.92)";
            ctx.textAlign = "right";
            ctx.fillText(k(r.sell), xc - 3, y.top + y.h / 2);
            ctx.fillStyle = "rgba(155,155,160,0.8)";
            ctx.textAlign = "center";
            ctx.fillText("×", xc, y.top + y.h / 2);
            ctx.fillStyle = "rgba(237,237,239,0.92)";
            ctx.textAlign = "left";
            ctx.fillText(k(r.buy), xc + 4, y.top + y.h / 2);
          }
        });
      }
    });
  }
}

// ─── Bubbles ─────────────────────────────────────────────────────
export class BubbleLayer extends Layer {
  prints: Trade[] = [];
  /** Threshold the prints were filtered at — the smallest bubble. */
  minUsd = 25_000;
  up = "31,184,128";
  down = "239,68,68";
  private view = new View("top", (target) => this.drawBubbles(target));
  paneViews() { return this.enabled ? [this.view] : []; }

  // One bubble per big order at its average price. Area grows with size
  // (radius ∝ √size), colour by the side that hit.
  // Clutter control (beta feedback: bubbles and labels piled on each other):
  //  - same-side bubbles whose centres fall inside each other on screen merge
  //    into one (sizes summed, size-weighted position) — depends on zoom;
  //  - labels are placed biggest first, inside the bubble if the text fits,
  //    else right / left / above, and only where they hit no other label or
  //    bubble. A bubble whose label has nowhere free goes unlabelled.
  private drawBubbles(target: Target) {
    const tm = this.timeMap();
    const s = this.series;
    if (!tm || !s || !this.prints.length) return;
    const minUsd = this.minUsd;
    const radius = (usd: number) => Math.min(30, 3 * Math.sqrt(usd / minUsd));
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      type B = { x: number; y: number; usd: number; buy: boolean; r: number };
      const pts: B[] = [];
      for (const p of this.prints) {
        const x = tm.x(p.t);
        const y = s.priceToCoordinate(p.px);
        if (x == null || y == null || x < -40 || x > mediaSize.width + 40) continue;
        pts.push({ x, y, usd: p.usd, buy: p.side === 1, r: radius(p.usd) });
      }
      pts.sort((a, b) => b.usd - a.usd);
      const bubbles: B[] = [];
      for (const b of pts) {
        const host = bubbles.find((o) => o.buy === b.buy && Math.hypot(o.x - b.x, o.y - b.y) < Math.max(o.r, b.r));
        if (!host) { bubbles.push({ ...b }); continue; }
        const tot = host.usd + b.usd;
        host.x = (host.x * host.usd + b.x * b.usd) / tot;
        host.y = (host.y * host.usd + b.y * b.usd) / tot;
        host.usd = tot;
        host.r = radius(tot);
      }

      // Circles: biggest first so smaller ones stay visible on top.
      ctx.lineWidth = 1;
      for (const b of bubbles) {
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${b.buy ? this.up : this.down},0.30)`;
        ctx.fill();
        ctx.strokeStyle = `rgba(${b.buy ? this.up : this.down},0.95)`;
        ctx.stroke();
      }

      // Labels: biggest first, no overlaps.
      ctx.font = `600 10px Inter, -apple-system, sans-serif`;
      ctx.textBaseline = "middle";
      type R = { x0: number; y0: number; x1: number; y1: number };
      const placed: R[] = [];
      const hitsLabel = (q: R) => placed.some((o) => q.x0 < o.x1 && q.x1 > o.x0 && q.y0 < o.y1 && q.y1 > o.y0);
      const hitsBubble = (q: R, self: B) => bubbles.some((o) => {
        if (o === self) return false;
        const cx = Math.max(q.x0, Math.min(o.x, q.x1));
        const cy = Math.max(q.y0, Math.min(o.y, q.y1));
        return Math.hypot(o.x - cx, o.y - cy) < o.r;
      });
      const H = 12;
      for (const b of bubbles) {
        if (b.usd < minUsd * 3) continue;
        const label = k(b.usd);
        const tw = ctx.measureText(label).width;
        const inside = tw + 6 <= b.r * 2;
        const spots: { q: R; tx: number; ty: number; align: CanvasTextAlign; inside: boolean }[] = [];
        if (inside) spots.push({ q: { x0: b.x - tw / 2 - 2, y0: b.y - H / 2, x1: b.x + tw / 2 + 2, y1: b.y + H / 2 }, tx: b.x, ty: b.y, align: "center", inside: true });
        spots.push(
          { q: { x0: b.x + b.r + 2, y0: b.y - H / 2, x1: b.x + b.r + 4 + tw, y1: b.y + H / 2 }, tx: b.x + b.r + 3, ty: b.y, align: "left", inside: false },
          { q: { x0: b.x - b.r - 4 - tw, y0: b.y - H / 2, x1: b.x - b.r - 2, y1: b.y + H / 2 }, tx: b.x - b.r - 3, ty: b.y, align: "right", inside: false },
          { q: { x0: b.x - tw / 2 - 2, y0: b.y - b.r - 2 - H, x1: b.x + tw / 2 + 2, y1: b.y - b.r - 2 }, tx: b.x, ty: b.y - b.r - 2 - H / 2, align: "center", inside: false },
        );
        const spot = spots.find((sp) => !hitsLabel(sp.q) && (sp.inside || !hitsBubble(sp.q, b)));
        if (!spot) continue;
        placed.push(spot.q);
        ctx.textAlign = spot.align;
        if (!spot.inside) {
          // Dark halo so outside labels stay readable over candles.
          ctx.lineWidth = 3;
          ctx.strokeStyle = "rgba(7,7,9,0.9)";
          ctx.strokeText(label, spot.tx, spot.ty);
        }
        ctx.fillStyle = spot.inside ? "rgba(237,237,239,0.95)" : `rgba(${b.buy ? this.up : this.down},1)`;
        ctx.fillText(label, spot.tx, spot.ty);
      }
    });
  }
}

// ─── Bar statistics (MotiveWave-style rows under the chart) ──────
export interface BarStat { t: number; vol: number; delta: number | null; buy: number; sell: number; cvd: number | null }

export const BAR_STAT_ROWS = ["Volume", "Delta", "Delta %", "CVD"] as const;

/** Heat-cell table docked under the price pane: one column per bar, one row per statistic. */
export class BarStatsLayer extends Layer {
  stats: BarStat[] = [];
  up = "31,184,128";
  down = "239,68,68";
  private view = new View("top", (target) => this.drawStats(target));
  paneViews() { return this.enabled ? [this.view] : []; }

  private drawStats(target: Target) {
    const tm = this.timeMap();
    if (!tm || !this.stats.length) return;
    const p90 = (xs: number[]) => { const a = xs.filter((x) => isFinite(x)).map(Math.abs).sort((x, y) => x - y); return a[Math.floor(a.length * 0.9)] || 1; };
    const vP = p90(this.stats.map((x) => x.vol));
    const dP = p90(this.stats.filter((x) => x.delta != null).map((x) => x.delta!));
    const cP = p90(this.stats.filter((x) => x.cvd != null).map((x) => x.cvd!));
    const heat = (v: number, scale: number) => Math.min(1, Math.abs(v) / scale);
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const rows = BAR_STAT_ROWS.length;
      // The pane's legend has its own strip above the rows.
      const head = mediaSize.height > 70 ? 32 : 0;
      const rh = (mediaSize.height - head) / rows;
      const snap = (v: number, r: number) => Math.round(v * r) / r;
      const tr = ctx.getTransform(), hr = tr.a || 1, vr = tr.d || 1;
      const w = tm.spacing;
      const text = w >= 38 && rh >= 12;
      ctx.font = `${Math.min(10.5, rh - 4)}px "JetBrains Mono", monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const b of this.stats) {
        const xc = tm.barX(b.t);
        if (xc == null || xc + w < 0 || xc - w > mediaSize.width) continue;
        // Snapped to device pixels: neighbours meet exactly, with no stripes between bars.
        const x0 = snap(xc - w / 2, hr);
        const cw = snap(xc + w / 2, hr) - x0;
        const tot = b.buy + b.sell;
        const cells: [string, string | null][] = [
          [`rgba(170,170,178,${(0.08 + 0.62 * heat(b.vol, vP)).toFixed(3)})`, k(b.vol) || "0"],
          b.delta == null ? ["rgba(0,0,0,0)", null] : [`rgba(${b.delta >= 0 ? this.up : this.down},${(0.1 + 0.8 * heat(b.delta, dP)).toFixed(3)})`, `${b.delta < 0 ? "−" : ""}${k(b.delta) || "0"}`],
          b.delta == null || tot <= 0 ? ["rgba(0,0,0,0)", null] : (() => { const pct = b.delta! / tot; return [`rgba(${pct >= 0 ? this.up : this.down},${(0.1 + 0.8 * Math.min(1, Math.abs(pct) / 0.5)).toFixed(3)})`, `${Math.round(pct * 100)}%`] as [string, string]; })(),
          b.cvd == null ? ["rgba(0,0,0,0)", null] : [`rgba(${b.cvd >= 0 ? this.up : this.down},${(0.1 + 0.7 * heat(b.cvd, cP)).toFixed(3)})`, `${b.cvd < 0 ? "−" : ""}${k(b.cvd) || "0"}`],
        ];
        cells.forEach(([fill, label], i) => {
          ctx.fillStyle = fill;
          const y0 = snap(head + i * rh, vr);
          ctx.fillRect(x0, y0, cw, snap(head + (i + 1) * rh, vr) - y0 - (i < rows - 1 ? 1 : 0));
          if (text && label) {
            ctx.fillStyle = "rgba(237,237,239,0.92)";
            ctx.fillText(label, xc, head + i * rh + rh / 2);
          }
        });
      }
      // Row labels pinned to the left edge.
      ctx.textAlign = "left";
      ctx.font = `10px Inter, -apple-system, sans-serif`;
      BAR_STAT_ROWS.forEach((l, i) => {
        ctx.fillStyle = "rgba(7,7,9,0.88)";
        ctx.fillRect(0, head + i * rh, 52, rh - 1);
        ctx.fillStyle = "rgba(170,170,178,0.95)";
        ctx.fillText(l, 6, head + i * rh + rh / 2);
      });
    });
  }
}

// ─── Absorption: box + dot around the flagged candles ────────────
export class AbsorptionBoxLayer extends Layer {
  boxes: { t: number; h: number; l: number; side: 1 | -1 }[] = [];
  private view = new View("top", (target) => this.drawBoxes(target));
  paneViews() { return this.enabled ? [this.view] : []; }

  private drawBoxes(target: Target) {
    const tm = this.timeMap();
    const s = this.series;
    if (!tm || !s || !this.boxes.length) return;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const w = Math.max(5, tm.spacing * 0.95);
      for (const b of this.boxes) {
        const xc = tm.barX(b.t);
        const yh = s.priceToCoordinate(b.h);
        const yl = s.priceToCoordinate(b.l);
        if (xc == null || yh == null || yl == null || xc < -20 || xc > mediaSize.width + 20) continue;
        // Buyers absorbed (side +1) is bearish → amber; sellers absorbed → sky.
        const col = b.side === 1 ? "245,158,11" : "56,189,248";
        const top = Math.round(Math.min(yh, yl) - 3) + 0.5, bot = Math.round(Math.max(yh, yl) + 3) + 0.5;
        const bx = Math.round(xc - w / 2) + 0.5, bw = Math.round(w);
        ctx.setLineDash([2, 2]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = `rgba(${col},0.9)`;
        ctx.strokeRect(bx, top, bw, bot - top);
        ctx.setLineDash([]);
        ctx.fillStyle = `rgba(${col},0.1)`;
        ctx.fillRect(bx, top, bw, bot - top);
        ctx.beginPath();
        ctx.arc(xc, b.side === 1 ? top - 5 : bot + 5, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${col},1)`;
        ctx.fill();
      }
    });
  }
}

// ─── Candle close countdown ──────────────────────────────────────
// A second price-axis label sitting directly under the last-price label,
// TradingView-style: time left until the current bar closes.
export class CountdownLayer implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private request: (() => void) | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Price the last-value label sits at (the current bar's close). */
  price: number | null = null;
  /** Epoch ms when the current bar closes. */
  endsAt: number | null = null;
  back = "#26262B";
  text = "#EDEDEF";
  enabled = true;

  private view: ISeriesPrimitiveAxisView = {
    coordinate: () => {
      const y = this.price != null ? this.series?.priceToCoordinate(this.price) : null;
      if (y == null) return -1000;
      // Last-value label height = fontSize + 2 × (2.5/12 × fontSize) in lightweight-charts.
      const fs = this.chart?.options().layout.fontSize ?? 11;
      return y + fs * (1 + 5 / 12);
    },
    text: () => fmtLeft(this.endsAt != null ? this.endsAt - Date.now() : 0),
    textColor: () => this.text,
    backColor: () => this.back,
    visible: () => this.enabled && this.price != null && this.endsAt != null && this.endsAt > Date.now(),
    tickVisible: () => false,
  };

  attached(p: SeriesAttachedParameter<Time>) {
    this.chart = p.chart;
    this.series = p.series;
    this.request = p.requestUpdate;
    this.timer = setInterval(() => this.request?.(), 1000);
  }
  detached() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.chart = null;
    this.series = null;
    this.request = null;
  }
  refresh() { this.request?.(); }
  priceAxisViews() { return [this.view]; }
  paneViews() { return []; }
}

function fmtLeft(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  if (d > 0) return `${d}d ${p(h)}h`;
  if (h > 0) return `${p(h)}:${p(m)}:${p(sec)}`;
  return `${p(m)}:${p(sec)}`;
}

// ─── Options levels (Dec 2026) ───────────────────────────────────
// TradingView-style labelling: every level's name sits in a small tag flush
// against the price axis, vertically centred on its level (the axis pill beside
// it carries the price). Walls: solid tag in the wall colour. Ranges: ONE tag per
// range ("Today ±4.5%"), placed just inside its top edge; hovering the shaded range
// expands it to the full range and how much of it price has used.
// Off-screen walls / max pain: same tag pinned to the top / bottom edge with an arrow.
export interface OptLine {
  price: number;
  rgb: string; // "43,212,217"
  dash: number[]; // [] solid
  width: number;
  label: string;
  strong: boolean; // walls: solid tag + brighter line
  /** Price text for the off-screen edge tag (walls / max pain only). */
  edge?: string;
  /** Kept for callers; not drawn. */
  sub?: string;
}
export interface OptBox {
  start: number;
  end: number;
  lo: number;
  hi: number;
  rgb: string;
  fill: boolean;
  tag: string; // "Today ±4.5%"
  detail: string; // shown on hover: "42,665 – 46,535 · 92% of the downside used"
  /** Kept for callers; not drawn. */
  dash?: number[];
  label?: string;
  hiSub?: string;
  loSub?: string;
}
type Tag = { y: number; text: string; rgb: string; solid: boolean; arrow?: "up" | "down" };

export class OptLevelsLayer extends Layer {
  lines: OptLine[] = [];
  boxes: OptBox[] = [];
  /** Crosshair position (media px) for the range hover; set by the chart. */
  mouse: { x: number; y: number } | null = null;
  private view = new View("bottom", (target) => this.drawLevels(target));
  paneViews() { return this.enabled ? [this.view] : []; }

  private drawLevels(target: Target) {
    const s = this.series;
    if (!s || (!this.lines.length && !this.boxes.length)) return;
    const tm = this.timeMap();
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const W = mediaSize.width, H = mediaSize.height;
      const FONT = "600 11px Inter, system-ui, sans-serif";
      const TH = 18; // tag height
      const tags: Tag[] = [];

      // Ranges: soft band (like the VWAP band), fading in from the cycle start.
      // Only the innermost range under the mouse expands (today sits inside this week).
      let hotTaken = false;
      for (const b of [...this.boxes].sort((p, q) => (p.hi - p.lo) - (q.hi - q.lo))) {
        if (!tm) break;
        const x0 = tm.x(b.start), x1 = tm.x(b.end);
        const ya = s.priceToCoordinate(b.hi), yb = s.priceToCoordinate(b.lo);
        if (x0 == null || x1 == null || ya == null || yb == null) continue;
        const L = Math.max(0, x0), R = Math.min(W, x1);
        if (R <= L) continue;
        const top = Math.min(ya, yb), bot = Math.max(ya, yb);
        const m = this.mouse;
        const hot = !hotTaken && !!m && m.x >= L && m.x <= R && m.y >= top && m.y <= bot;
        if (hot) hotTaken = true;
        const a = (b.fill ? 0.075 : 0.035) * (hot ? 1.6 : 1);
        const g = ctx.createLinearGradient(x0, 0, Math.min(W, x0 + 60), 0);
        g.addColorStop(0, `rgba(${b.rgb},0)`);
        g.addColorStop(1, `rgba(${b.rgb},${a})`);
        ctx.fillStyle = g;
        ctx.fillRect(L, top, R - L, bot - top);
        const eg = ctx.createLinearGradient(x0, 0, Math.min(W, x0 + 60), 0);
        eg.addColorStop(0, `rgba(${b.rgb},0)`);
        eg.addColorStop(1, `rgba(${b.rgb},${hot ? 0.8 : b.fill ? 0.5 : 0.28})`);
        ctx.strokeStyle = eg;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const y of [top, bot]) { const yy = Math.round(y) + 0.5; ctx.moveTo(L, yy); ctx.lineTo(R, yy); }
        ctx.stroke();
        // One tag per range, just inside the top edge (or the bottom edge if the top is off screen).
        const ty = top >= 0 ? top + TH / 2 + 3 : bot <= H ? bot - TH / 2 - 3 : null;
        if (ty != null) tags.push({ y: ty, text: hot ? `${b.tag} · ${b.detail}` : b.tag, rgb: b.rgb, solid: false });
      }

      const above: OptLine[] = [], below: OptLine[] = [];
      for (const l of this.lines) {
        const y = s.priceToCoordinate(l.price);
        if (y == null) continue;
        if (y < 0 || y > H) { if (l.edge) (y < 0 ? above : below).push(l); continue; }
        const fade = ctx.createLinearGradient(0, 0, W, 0);
        const al = l.strong ? 0.95 : 0.6;
        fade.addColorStop(0, `rgba(${l.rgb},0)`);
        fade.addColorStop(0.45, `rgba(${l.rgb},${al * 0.35})`);
        fade.addColorStop(1, `rgba(${l.rgb},${al})`);
        ctx.beginPath();
        ctx.setLineDash(l.dash);
        ctx.lineWidth = l.width;
        ctx.strokeStyle = fade;
        const yy = Math.round(y) + (l.width % 2 ? 0.5 : 0);
        ctx.moveTo(0, yy);
        ctx.lineTo(W, yy);
        ctx.stroke();
        tags.push({ y, text: l.label, rgb: l.rgb, solid: l.strong });
      }
      ctx.setLineDash([]);
      above.sort((a, b) => a.price - b.price).forEach((l, i) => tags.push({ y: TH / 2 + 4 + i * (TH + 4), text: `${l.label} ${l.edge}`, rgb: l.rgb, solid: l.strong, arrow: "up" }));
      below.sort((a, b) => b.price - a.price).forEach((l, i) => tags.push({ y: H - TH / 2 - 4 - i * (TH + 4), text: `${l.label} ${l.edge}`, rgb: l.rgb, solid: l.strong, arrow: "down" }));

      // Stack: centred on their level, pushed apart so tags never overlap.
      tags.sort((a, b) => a.y - b.y);
      const GAP = TH + 3;
      const ys = tags.map((t) => t.y);
      for (let i = 1; i < ys.length; i++) if (ys[i] - ys[i - 1] < GAP) ys[i] = ys[i - 1] + GAP;
      const over = ys.length ? ys[ys.length - 1] - (H - TH / 2 - 2) : 0;
      if (over > 0) for (let i = ys.length - 1; i >= 0; i--) { ys[i] -= over; if (i && ys[i] - ys[i - 1] >= GAP) break; }

      ctx.font = FONT;
      ctx.textBaseline = "middle";
      ctx.textAlign = "right";
      tags.forEach((t, i) => {
        const y = ys[i];
        const text = t.arrow ? `${t.arrow === "up" ? "↑" : "↓"} ${t.text}` : t.text;
        const w = ctx.measureText(text).width + 14;
        const x = W - 1 - w; // flush against the price axis
        ctx.beginPath();
        ctx.roundRect(x, y - TH / 2, w, TH, [4, 0, 0, 4]);
        if (t.solid) {
          ctx.fillStyle = `rgba(${t.rgb},0.92)`;
          ctx.fill();
          ctx.fillStyle = "#08080A";
        } else {
          ctx.fillStyle = "rgba(11,11,14,0.92)";
          ctx.fill();
          ctx.fillStyle = `rgba(${t.rgb},0.16)`;
          ctx.fill();
          ctx.strokeStyle = `rgba(${t.rgb},0.45)`;
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = `rgba(${t.rgb},1)`;
        }
        ctx.fillText(text, W - 1 - 7, y + 0.5);
      });
    });
  }
}
