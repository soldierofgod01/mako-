// ════════════════════════════════════════════════════════════════
// Chart drawings: horizontal line / ray, trend line, extended ray,
// rectangle, fib retracement, price-range measure, text.
//
// One series primitive owns everything: it draws inside the price pane
// (so drawings pan / zoom with the candles), hit-tests the mouse, and
// handles placing, selecting, dragging and deleting. Points are stored as
// { time (ms), price }, so a drawing stays put across timeframes; each coin
// keeps its own set in localStorage.
//
// The chart library listens to plain mouse events, so we listen on the chart
// wrapper in the capture phase and stop the event only when it's ours
// (placing, or grabbing a drawing). Everything else still pans the chart.
// ════════════════════════════════════════════════════════════════

import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  Logical,
  PrimitiveHoveredItem,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from "lightweight-charts";
import type { Candle as EngineCandle } from "@/lib/bias/engine";
import { volumeProfile, type VolumeProfile } from "@/lib/bias/chart-math";

type Target = Parameters<IPrimitivePaneRenderer["draw"]>[0];

export type DrawKind = "hline" | "hray" | "trend" | "ray" | "rect" | "fib" | "measure" | "text" | "long" | "short" | "frvp";
export type Tool = "cursor" | DrawKind;
export interface Pt { t: number; p: number }
export interface DrawStyle { color: string; width: number; dash: boolean }
export type Extend = "none" | "left" | "right" | "both";
export interface FibLevel { v: number; on: boolean }
/** Per-drawing options; which ones apply depends on the kind. */
export interface DrawOpts {
  extend?: Extend;        // trend, fib
  levels?: FibLevel[];    // fib
  prices?: boolean;       // fib: price next to each level
  fill?: boolean;         // fib, rect
  reverse?: boolean;      // fib: 0 and 1 swapped
  axisLabel?: boolean;    // hline, hray
  size?: "s" | "m" | "l"; // text
  bg?: boolean;           // text: dark backdrop
  account?: number;       // long/short: account size (USD) for position size
  riskPct?: number;       // long/short: % of account risked
  rows?: number;          // frvp: profile rows
  widthPct?: number;      // frvp: profile width, % of the range
  box?: boolean;          // frvp: outline the range
  extendPoc?: boolean;    // frvp: POC line runs to the right edge (naked POC)
}
export interface Drawing { id: string; kind: DrawKind; pts: Pt[]; style: DrawStyle; text?: string; opts?: DrawOpts }

export interface DrawUiState {
  tool: Tool;
  magnet: boolean;
  locked: boolean;
  hidden: boolean;
  selected: Drawing | null;
  count: number;
  /** Text drawing being typed, positioned in chart pixels. */
  editing: { id: string; x: number; y: number; text: string } | null;
}

export const DRAW_COLORS = ["#EDEDEF", "#60A5FA", "#F5B841", "#1FB880", "#EF4444", "#A78BFA"];
// Long/short store [entry, target, stop]; target/stop carry the box's right-edge time.
const POINTS: Record<DrawKind, 1 | 2 | 3> = { hline: 1, hray: 1, text: 1, trend: 2, ray: 2, rect: 2, fib: 2, measure: 2, long: 3, short: 3, frvp: 2 };
const POS_DEFAULT_KEY = "mako:draw:posDefault:v1";
function loadPosDefault(): { account?: number; riskPct: number } {
  try {
    const v = JSON.parse(localStorage.getItem(POS_DEFAULT_KEY) ?? "null") as { account?: number; riskPct?: number } | null;
    if (v) return { account: typeof v.account === "number" && v.account > 0 ? v.account : undefined, riskPct: typeof v.riskPct === "number" ? v.riskPct : 1 };
  } catch { /* ignore */ }
  return { riskPct: 1 };
}
export const FIB_DEFAULT: FibLevel[] = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618].map((v) => ({ v, on: v <= 1 }));
const FIB_DEFAULT_KEY = "mako:draw:fibDefault:v1";
function loadFibDefault(): FibLevel[] {
  try {
    const raw = localStorage.getItem(FIB_DEFAULT_KEY);
    const arr = raw ? (JSON.parse(raw) as FibLevel[]) : null;
    if (Array.isArray(arr) && arr.every((l) => typeof l.v === "number" && isFinite(l.v))) return arr;
  } catch { /* ignore */ }
  return FIB_DEFAULT.map((l) => ({ ...l }));
}
const TEXT_PX = { s: 11.5, m: 13, l: 16 } as const;
function defaultOpts(kind: DrawKind): DrawOpts | undefined {
  switch (kind) {
    case "fib": return { extend: "none", levels: loadFibDefault(), prices: true, fill: true, reverse: false };
    case "trend": return { extend: "none" };
    case "rect": return { fill: true };
    case "hline": case "hray": return { axisLabel: true };
    case "text": return { size: "m", bg: false };
    case "long": case "short": return loadPosDefault();
    case "frvp": return { rows: 48, widthPct: 35, box: true, extendPoc: false };
    default: return undefined;
  }
}
const HIT = 6;
const KEY = (coin: string) => `mako:drawings:v1:${coin}`;

export function defaultStyle(kind: DrawKind): DrawStyle {
  if (kind === "rect" || kind === "measure") return { color: "#60A5FA", width: 1, dash: false };
  if (kind === "fib") return { color: "#9B9BA3", width: 1, dash: false };
  return { color: "#EDEDEF", width: kind === "text" ? 1 : 1.5, dash: false };
}

const uid = () => Math.random().toString(36).slice(2, 10);
const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
const isLight = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150;
};
function distToSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
function fmtSpan(ms: number) {
  const m = Math.round(Math.abs(ms) / 60_000);
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${mm}m`;
  return `${mm}m`;
}

type Candle = EngineCandle;
interface Scr { x: number; y: number }

export class DrawingController implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private request: (() => void) | null = null;
  private el: HTMLElement | null = null;

  private drawings: Drawing[] = [];
  private coin = "";
  private dataCoin = "";
  private candles: Candle[] = [];
  private iv = 60_000;
  /** Recorded buy/sell per bar (top coins), so FRVP rows split by real aggressor flow where we have it. */
  flow: Map<number, { buy: number; sell: number }> | undefined;
  private profCache = new Map<string, { key: string; prof: VolumeProfile | null }>();

  private tool: Tool = "cursor";
  private magnet = false;
  private locked = false;
  private hidden = false;
  private selectedId: string | null = null;
  private editing: DrawUiState["editing"] = null;

  private draft: Drawing | null = null;
  private draftDown: Scr | null = null;
  private drag: { id: string; handle: number | null; start: Pt; orig: Pt[]; sx: number; sy: number; moved: boolean } | null = null;

  /** Volume profile of the bars between a FRVP's two times (current timeframe), cached. */
  private frvpProfile(d: Drawing): VolumeProfile | null {
    const k = this.candles;
    if (!k.length) return null;
    const la = this.toLogical(d.pts[0].t), lb = this.toLogical(d.pts[1].t);
    if (la == null || lb == null) return null;
    const i0 = Math.max(0, Math.ceil(Math.min(la, lb) - 1e-6)), i1 = Math.min(k.length - 1, Math.floor(Math.max(la, lb) + 1e-6));
    const rows = d.opts?.rows ?? 48;
    const key = `${k[i0]?.t}|${k[i1]?.t}|${i1 - i0}|${k[i1]?.c}|${k[i1]?.v}|${rows}|${this.flow?.size ?? 0}`;
    const hit = this.profCache.get(d.id);
    if (hit && hit.key === key) return hit.prof;
    const prof = i1 - i0 >= 1 ? volumeProfile(k.slice(i0, i1 + 1), rows, this.flow) : null;
    this.profCache.set(d.id, { key, prof });
    return prof;
  }

  /** Screen geometry of a long/short box. */
  private posGeom(d: Drawing, s: Scr[]) {
    const yE = s[0].y, yT = s[1].y, yS = s[2].y;
    const x0 = Math.min(s[0].x, s[1].x), x1 = Math.max(s[0].x, s[1].x, s[0].x + 12);
    return { x0, x1, yE, yT, yS };
  }

  /** Where a drawing's grab handles sit on screen. */
  private handlesOf(d: Drawing, s: Scr[]): Scr[] {
    if (d.kind === "long" || d.kind === "short") {
      const g = this.posGeom(d, s);
      return [{ x: g.x0, y: g.yE }, { x: g.x0, y: g.yT }, { x: g.x0, y: g.yS }, { x: g.x1, y: g.yE }];
    }
    if (d.kind === "frvp") {
      const prof = this.frvpProfile(d);
      const yHi = prof ? this.series?.priceToCoordinate(prof.bins[prof.bins.length - 1].hi) : null;
      const yLo = prof ? this.series?.priceToCoordinate(prof.bins[0].lo) : null;
      const ym = yHi != null && yLo != null ? (yHi + yLo) / 2 : s[0].y;
      return [{ x: s[0].x, y: ym }, { x: s[1].x, y: ym }];
    }
    return s;
  }

  /** Apply a handle drag. Long/short keep stop < entry < target (long) or the mirror (short). */
  private applyHandle(d: Drawing, h: number, cur: Pt) {
    if (d.kind === "long" || d.kind === "short") {
      const up = d.kind === "long";
      const [e, t, st] = d.pts;
      const eps = Math.abs(e.p) * 1e-5 || 1e-8;
      if (h === 0) {
        const lo = up ? st.p + eps : t.p + eps, hi = up ? t.p - eps : st.p - eps;
        d.pts[0] = { t: Math.min(cur.t, t.t - this.iv), p: Math.min(hi, Math.max(lo, cur.p)) };
      } else if (h === 1) d.pts[1] = { t: t.t, p: up ? Math.max(cur.p, e.p + eps) : Math.min(cur.p, e.p - eps) };
      else if (h === 2) d.pts[2] = { t: st.t, p: up ? Math.min(cur.p, e.p - eps) : Math.max(cur.p, e.p + eps) };
      else { const tt = Math.max(cur.t, e.t + this.iv); d.pts[1] = { ...t, t: tt }; d.pts[2] = { ...st, t: tt }; }
      return;
    }
    if (d.kind === "frvp") { d.pts[h] = { t: cur.t, p: d.pts[h].p }; return; }
    d.pts[h] = cur;
  }

  /** Price formatter (set by the chart so it matches the axis). */
  fmt: (p: number) => string = (p) => p.toFixed(2);
  onState: (s: DrawUiState) => void = () => {};

  // ── lightweight-charts primitive ────────────────────────────────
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
  private refresh() { this.request?.(); }
  private visible() { return !this.hidden && this.dataCoin === this.coin && this.candles.length > 0; }

  private view: IPrimitivePaneView = {
    zOrder: () => "top",
    renderer: () => ({ draw: (t: Target) => { try { this.draw(t); } catch { /* never break the chart */ } } }),
  };
  paneViews() { return this.visible() ? [this.view] : []; }

  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    if (!this.visible()) return [];
    const list = [...this.drawings, ...(this.draft ? [this.draft] : [])].filter((d) => (d.kind === "hline" || d.kind === "hray") && d.opts?.axisLabel !== false);
    return list.map((d) => ({
      coordinate: () => this.series?.priceToCoordinate(d.pts[0].p) ?? -1000,
      text: () => this.fmt(d.pts[0].p),
      textColor: () => (isLight(d.style.color) ? "#0B0B0D" : "#FFFFFF"),
      backColor: () => d.style.color,
      visible: () => true,
      tickVisible: () => true,
    }));
  }

  hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    if (this.tool !== "cursor" || this.locked || !this.visible()) return null;
    const h = this.hit(x, y);
    if (!h) return null;
    return { externalId: h.id, zOrder: "top", cursorStyle: h.handle != null ? "grab" : this.drag ? "grabbing" : "pointer" };
  }

  // ── data from the chart ─────────────────────────────────────────
  setData(coin: string, candles: Candle[], iv: number) {
    this.dataCoin = coin;
    this.candles = candles;
    this.iv = iv;
    this.refresh();
  }

  setCoin(coin: string) {
    if (coin === this.coin) return;
    this.coin = coin;
    this.draft = null;
    this.drag = null;
    this.selectedId = null;
    this.editing = null;
    this.drawings = [];
    try {
      const raw = localStorage.getItem(KEY(coin));
      const arr = raw ? (JSON.parse(raw) as Drawing[]) : [];
      this.drawings = Array.isArray(arr) ? arr.filter((d) => d && d.kind in POINTS && Array.isArray(d.pts) && d.pts.length === POINTS[d.kind]) : [];
    } catch { /* ignore */ }
    this.emit();
    this.refresh();
  }

  private save() {
    try {
      if (this.drawings.length) localStorage.setItem(KEY(this.coin), JSON.stringify(this.drawings));
      else localStorage.removeItem(KEY(this.coin));
    } catch { /* ignore */ }
  }

  private emit() {
    const sel = this.drawings.find((d) => d.id === this.selectedId) ?? null;
    this.onState({
      tool: this.tool, magnet: this.magnet, locked: this.locked, hidden: this.hidden,
      selected: sel ? { ...sel, style: { ...sel.style }, opts: sel.opts ? { ...sel.opts, levels: sel.opts.levels?.map((l) => ({ ...l })) } : undefined } : null,
      count: this.drawings.length,
      editing: this.editing,
    });
  }

  // ── toolbar actions ─────────────────────────────────────────────
  setTool(t: Tool) {
    this.tool = t;
    this.draft = null;
    if (t !== "cursor") this.selectedId = null;
    if (t !== "cursor" && this.hidden) this.hidden = false; // drawing while hidden would be confusing
    this.emit();
    this.refresh();
  }
  setMagnet(v: boolean) { this.magnet = v; this.emit(); }
  setLocked(v: boolean) { this.locked = v; if (v) this.selectedId = null; this.emit(); this.refresh(); }
  setHidden(v: boolean) { this.hidden = v; if (v) { this.selectedId = null; this.draft = null; this.tool = "cursor"; } this.emit(); this.refresh(); }
  removeAll() {
    this.drawings = [];
    this.selectedId = null;
    this.save();
    this.emit();
    this.refresh();
  }
  deleteSelected() {
    if (!this.selectedId) return;
    this.drawings = this.drawings.filter((d) => d.id !== this.selectedId);
    this.selectedId = null;
    this.save();
    this.emit();
    this.refresh();
  }
  styleSelected(patch: Partial<DrawStyle>) {
    const d = this.drawings.find((x) => x.id === this.selectedId);
    if (!d) return;
    d.style = { ...d.style, ...patch };
    this.save();
    this.emit();
    this.refresh();
  }
  optsSelected(patch: Partial<DrawOpts>) {
    const d = this.drawings.find((x) => x.id === this.selectedId);
    if (!d) return;
    d.opts = { ...(d.opts ?? defaultOpts(d.kind) ?? {}), ...patch };
    this.save();
    this.emit();
    this.refresh();
  }
  /** New long/short positions start with this account size and risk. */
  savePosDefault(account: number | undefined, riskPct: number) {
    try { localStorage.setItem(POS_DEFAULT_KEY, JSON.stringify({ account, riskPct })); } catch { /* ignore */ }
  }
  /** New fibs start with these levels. */
  saveFibDefault(levels: FibLevel[]) {
    try { localStorage.setItem(FIB_DEFAULT_KEY, JSON.stringify(levels)); } catch { /* ignore */ }
  }
  editSelectedText() {
    const d = this.drawings.find((x) => x.id === this.selectedId);
    if (!d || d.kind !== "text") return;
    const s = this.scr(d.pts[0]);
    if (!s) return;
    this.editing = { id: d.id, x: s.x, y: s.y, text: d.text ?? "" };
    this.emit();
  }
  commitText(id: string, text: string) {
    if (this.editing?.id !== id) return; // already committed (Enter, then blur)
    const d = this.drawings.find((x) => x.id === id);
    this.editing = null;
    if (d) {
      const v = text.trim();
      if (!v) { this.drawings = this.drawings.filter((x) => x.id !== id); if (this.selectedId === id) this.selectedId = null; }
      else d.text = v;
      this.save();
    }
    this.emit();
    this.refresh();
  }

  // ── time / price ↔ pixels ───────────────────────────────────────
  /** Fractional bar index for a time, extrapolated past either end. */
  private toLogical(t: number): number | null {
    const k = this.candles, n = k.length;
    if (!n) return null;
    if (t <= k[0].t) return (t - k[0].t) / this.iv;
    if (t >= k[n - 1].t) return n - 1 + (t - k[n - 1].t) / this.iv;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (k[m].t <= t) lo = m; else hi = m; }
    return lo + (t - k[lo].t) / (k[hi].t - k[lo].t);
  }
  private fromLogical(l: number): number {
    const k = this.candles, n = k.length;
    if (l <= 0) return k[0].t + l * this.iv;
    if (l >= n - 1) return k[n - 1].t + (l - (n - 1)) * this.iv;
    const i = Math.floor(l);
    return k[i].t + (l - i) * (k[i + 1].t - k[i].t);
  }
  /** x for a fractional bar index. The library returns 0 for non-integer
   *  logicals, so interpolate between the two whole bars either side. A point
   *  placed on 30m lands mid-bar on 4h, which is why this matters. */
  private xAt(l: number): number | null {
    if (!this.chart) return null;
    const ts = this.chart.timeScale();
    const i = Math.floor(l), f = l - i;
    const x0 = ts.logicalToCoordinate(i as Logical);
    if (x0 == null) return null;
    if (f < 1e-9) return x0;
    const x1 = ts.logicalToCoordinate((i + 1) as Logical);
    return x1 == null ? x0 : x0 + f * (x1 - x0);
  }
  private scr(pt: Pt): Scr | null {
    const l = this.toLogical(pt.t);
    if (l == null || !this.chart || !this.series) return null;
    const x = this.xAt(l);
    const y = this.series.priceToCoordinate(pt.p);
    return x == null || y == null ? null : { x, y };
  }
  /** Chart pixel → point, snapped to the nearest bar (and to OHLC with the magnet on). */
  private ptAt(x: number, y: number, snap = true): Pt | null {
    if (!this.chart || !this.series || !this.candles.length) return null;
    const l = this.chart.timeScale().coordinateToLogical(x);
    const p = this.series.coordinateToPrice(y);
    if (l == null || p == null) return null;
    const li = Math.round(l);
    let price = p as number;
    if (snap && this.magnet && li >= 0 && li < this.candles.length) {
      const c = this.candles[li];
      let best = price, bestD = Infinity;
      for (const v of [c.o, c.h, c.l, c.c]) {
        const vy = this.series.priceToCoordinate(v);
        if (vy == null) continue;
        const d = Math.abs(vy - y);
        if (d < bestD) { bestD = d; best = v; }
      }
      price = best;
    }
    return { t: this.fromLogical(li), p: price };
  }

  // ── hit testing ─────────────────────────────────────────────────
  private paneSize() {
    if (!this.chart) return { w: 0, h: 0 };
    return { w: this.chart.timeScale().width(), h: this.chart.panes()[0]?.getHeight() ?? 0 };
  }
  private hit(x: number, y: number): { id: string; handle: number | null } | null {
    const { w } = this.paneSize();
    for (let i = this.drawings.length - 1; i >= 0; i--) {
      const d = this.drawings[i];
      const s = d.pts.map((p) => this.scr(p));
      if (s.some((v) => v == null)) continue;
      const [a, b] = s as Scr[];
      // Handles first (selected drawing only), so its ends are easy to grab.
      if (d.id === this.selectedId) {
        const hs = this.handlesOf(d, s as Scr[]);
        for (let j = 0; j < hs.length; j++) if (Math.hypot(x - hs[j].x, y - hs[j].y) <= HIT + 4) return { id: d.id, handle: j };
      }
      let on = false;
      switch (d.kind) {
        case "hline": on = Math.abs(y - a.y) <= HIT; break;
        case "hray": on = x >= a.x - HIT && Math.abs(y - a.y) <= HIT; break;
        case "trend": { const [p, q] = this.extendSeg(a, b, d.opts?.extend ?? "none", w); on = distToSeg(x, y, p.x, p.y, q.x, q.y) <= HIT; break; }
        case "ray": { const f = this.farPoint(a, b, w); on = distToSeg(x, y, a.x, a.y, f.x, f.y) <= HIT; break; }
        case "rect": case "measure": {
          const x0 = Math.min(a.x, b.x) - HIT, x1 = Math.max(a.x, b.x) + HIT, y0 = Math.min(a.y, b.y) - HIT, y1 = Math.max(a.y, b.y) + HIT;
          on = x >= x0 && x <= x1 && y >= y0 && y <= y1;
          break;
        }
        case "fib": {
          const g = this.fibGeom(d, a, b, w);
          if (x >= g.x0 - HIT && x <= g.x1 + HIT) {
            for (const lv of g.levels) {
              const ly = this.series!.priceToCoordinate(lv.price);
              if (ly != null && Math.abs(y - ly) <= HIT) { on = true; break; }
            }
          }
          if (!on) on = distToSeg(x, y, a.x, a.y, b.x, b.y) <= HIT;
          break;
        }
        case "long": case "short": {
          const g = this.posGeom(d, s as Scr[]);
          on = x >= g.x0 - HIT && x <= g.x1 + HIT && y >= Math.min(g.yT, g.yS) - HIT && y <= Math.max(g.yT, g.yS) + HIT;
          break;
        }
        case "frvp": {
          const prof = this.frvpProfile(d);
          if (!prof) { on = distToSeg(x, y, a.x, a.y, b.x, b.y) <= HIT; break; }
          const yHi = this.series!.priceToCoordinate(prof.bins[prof.bins.length - 1].hi), yLo = this.series!.priceToCoordinate(prof.bins[0].lo);
          on = yHi != null && yLo != null && x >= Math.min(a.x, b.x) - HIT && x <= Math.max(a.x, b.x) + HIT && y >= yHi - HIT && y <= yLo + HIT;
          break;
        }
        case "text": {
          const px = TEXT_PX[d.opts?.size ?? "m"];
          const tw = Math.max(24, (d.text?.length ?? 0) * px * 0.57 + 10);
          on = x >= a.x - 4 && x <= a.x + tw && y >= a.y - px && y <= a.y + px * 0.7;
          break;
        }
      }
      if (on) return { id: d.id, handle: null };
    }
    return null;
  }
  /** Fib level prices and the x-span its lines cover (with extend). */
  private fibGeom(d: Drawing, a: Scr, b: Scr, W: number) {
    const o = d.opts ?? {};
    const levels = (o.levels ?? FIB_DEFAULT).filter((l) => l.on).sort((x, y) => x.v - y.v);
    const [p0, p1] = o.reverse ? [d.pts[1].p, d.pts[0].p] : [d.pts[0].p, d.pts[1].p];
    let x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
    if (x1 - x0 < 24) x1 = x0 + 24; // a fib drawn on a lower timeframe can squeeze into one bar: keep it readable
    const ext = o.extend ?? "none";
    if (ext === "left" || ext === "both") x0 = 0;
    if (ext === "right" || ext === "both") x1 = W;
    return { levels: levels.map((l) => ({ v: l.v, price: p1 + (p0 - p1) * l.v })), x0, x1 };
  }
  private extendSeg(a: Scr, b: Scr, ext: Extend, W: number): [Scr, Scr] {
    let s = a, e = b;
    if (ext === "right" || ext === "both") e = this.farPoint(a, b, W);
    if (ext === "left" || ext === "both") s = this.farPoint(b, a, W);
    return [s, e];
  }
  private farPoint(a: Scr, b: Scr, w: number): Scr {
    const dx = b.x - a.x, dy = b.y - a.y;
    if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return b;
    const k = 4 * Math.max(w, 2000) / Math.max(1e-6, Math.hypot(dx, dy));
    return { x: a.x + dx * k, y: a.y + dy * k };
  }

  // ── mouse / keyboard ────────────────────────────────────────────
  bind(el: HTMLElement) {
    this.el = el;
    el.addEventListener("mousedown", this.onDown, true);
    document.addEventListener("mousemove", this.onMove);
    document.addEventListener("mouseup", this.onUp);
    document.addEventListener("keydown", this.onKey);
  }
  unbind() {
    const el = this.el;
    if (el) el.removeEventListener("mousedown", this.onDown, true);
    document.removeEventListener("mousemove", this.onMove);
    document.removeEventListener("mouseup", this.onUp);
    document.removeEventListener("keydown", this.onKey);
    this.el = null;
  }
  private local(e: MouseEvent): Scr | null {
    if (!this.el) return null;
    const r = this.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  private inPane(s: Scr) {
    const { w, h } = this.paneSize();
    return s.x >= 0 && s.x <= w && s.y >= 0 && s.y <= h;
  }
  private stop(e: Event) { e.preventDefault(); e.stopPropagation(); }

  private onDown = (e: MouseEvent) => {
    if (e.button !== 0 || !this.visible() && this.tool === "cursor") return;
    const s = this.local(e);
    if (!s) return;
    if (this.tool !== "cursor") {
      if (!this.inPane(s) || this.dataCoin !== this.coin) return;
      this.stop(e);
      const pt = this.ptAt(s.x, s.y);
      if (!pt) return;
      if (!this.draft) {
        const kind = this.tool as DrawKind;
        if (kind === "long" || kind === "short") {
          // One click: entry here, stop ~60px away, target at 2R, 20 bars wide.
          const up = kind === "long";
          const sp = this.series!.coordinateToPrice(s.y + (up ? 60 : -60));
          const stop = sp != null ? (sp as number) : pt.p * (up ? 0.99 : 1.01);
          const risk = Math.abs(pt.p - stop);
          const l0 = this.toLogical(pt.t) ?? 0;
          const tEnd = this.fromLogical(Math.round(l0) + 20);
          this.draft = {
            id: uid(), kind, style: defaultStyle(kind), opts: defaultOpts(kind),
            pts: [pt, { t: tEnd, p: up ? pt.p + 2 * risk : pt.p - 2 * risk }, { t: tEnd, p: stop }],
          };
          this.finishDraft();
          return;
        }
        this.draft = { id: uid(), kind, pts: POINTS[kind] === 1 ? [pt] : [pt, { ...pt }], style: defaultStyle(kind), text: "", opts: defaultOpts(kind) };
        if (POINTS[kind] === 1) { this.finishDraft(); return; }
        this.draftDown = s;
      } else {
        this.draft.pts[1] = pt;
        this.finishDraft();
      }
      this.refresh();
      return;
    }
    if (this.locked || !this.inPane(s)) return;
    const h = this.hit(s.x, s.y);
    if (!h) {
      if (this.selectedId) { this.selectedId = null; this.emit(); this.refresh(); }
      return; // let the chart pan
    }
    this.stop(e);
    const d = this.drawings.find((x) => x.id === h.id)!;
    this.selectedId = h.id;
    const start = this.ptAt(s.x, s.y, false);
    if (start) this.drag = { id: h.id, handle: h.handle, start, orig: d.pts.map((p) => ({ ...p })), sx: s.x, sy: s.y, moved: false };
    this.emit();
    this.refresh();
  };

  private onMove = (e: MouseEvent) => {
    const s = this.local(e);
    if (!s) return;
    if (this.drag) {
      const g = this.drag;
      if (!g.moved && Math.hypot(s.x - g.sx, s.y - g.sy) < 3) return;
      g.moved = true;
      const d = this.drawings.find((x) => x.id === g.id);
      const cur = this.ptAt(s.x, s.y, g.handle != null);
      if (!d || !cur) return;
      if (g.handle != null) {
        this.applyHandle(d, g.handle, cur);
      } else {
        const l0 = this.toLogical(g.start.t), l1 = this.toLogical(cur.t);
        const dl = l0 != null && l1 != null ? Math.round(l1 - l0) : 0;
        const dp = cur.p - g.start.p;
        d.pts = g.orig.map((p) => {
          const lp = this.toLogical(p.t);
          return { t: lp != null ? this.fromLogical(lp + dl) : p.t, p: p.p + dp };
        });
      }
      this.refresh();
      return;
    }
    if (this.draft && this.draft.pts.length === 2) {
      const pt = this.ptAt(s.x, s.y);
      if (pt) { this.draft.pts[1] = pt; this.refresh(); }
    }
  };

  private onUp = (e: MouseEvent) => {
    if (this.drag) {
      if (this.drag.moved) this.save();
      this.drag = null;
      this.refresh();
      return;
    }
    // Press-drag-release places a two-point drawing in one go; a plain click waits for the second click.
    if (this.draft && this.draftDown) {
      const s = this.local(e);
      if (s && Math.hypot(s.x - this.draftDown.x, s.y - this.draftDown.y) > 5) {
        const pt = this.ptAt(s.x, s.y);
        if (pt) this.draft.pts[1] = pt;
        this.finishDraft();
      }
      this.draftDown = null;
    }
  };

  private onKey = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || this.editing) return;
    if (e.key === "Escape") {
      if (this.draft || this.tool !== "cursor") { this.draft = null; this.tool = "cursor"; this.emit(); this.refresh(); }
      else if (this.selectedId) { this.selectedId = null; this.emit(); this.refresh(); }
    } else if ((e.key === "Delete" || e.key === "Backspace") && this.selectedId) {
      e.preventDefault();
      this.deleteSelected();
    }
  };

  private finishDraft() {
    const d = this.draft;
    this.draft = null;
    this.draftDown = null;
    if (!d) return;
    if (d.pts.length === 2) {
      const a = this.scr(d.pts[0]), b = this.scr(d.pts[1]);
      if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) < 4) { this.emit(); this.refresh(); return; } // zero-size: drop it
    }
    this.drawings.push(d);
    this.selectedId = d.id;
    this.tool = "cursor";
    if (d.kind === "text") {
      const s = this.scr(d.pts[0]);
      if (s) this.editing = { id: d.id, x: s.x, y: s.y, text: "" };
    } else this.save();
    this.emit();
    this.refresh();
  }

  // ── rendering ───────────────────────────────────────────────────
  private draw(target: Target) {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const W = mediaSize.width;
      const all = this.draft ? [...this.drawings, this.draft] : this.drawings;
      for (const d of all) {
        if (this.editing?.id === d.id) continue; // the text box draws it while typing
        const s = d.pts.map((p) => this.scr(p));
        if (s.some((v) => v == null)) continue;
        const sel = d.id === this.selectedId || d === this.draft;
        this.drawOne(ctx, d, s as Scr[], W, sel);
        if (sel && d.kind !== "text") for (const p of this.handlesOf(d, s as Scr[])) this.handle(ctx, p, d.kind === "long" || d.kind === "short" ? "#EDEDEF" : d.style.color);
      }
    });
  }

  private line(ctx: CanvasRenderingContext2D, st: DrawStyle, x0: number, y0: number, x1: number, y1: number, alpha = 1) {
    ctx.strokeStyle = alpha < 1 ? rgba(st.color, alpha) : st.color;
    ctx.lineWidth = st.width;
    ctx.setLineDash(st.dash ? [6, 4] : []);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  private label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, align: CanvasTextAlign = "left") {
    ctx.font = "500 11.5px Inter, -apple-system, sans-serif";
    ctx.textAlign = align;
    ctx.textBaseline = "middle";
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  private drawOne(ctx: CanvasRenderingContext2D, d: Drawing, s: Scr[], W: number, sel: boolean) {
    const st = d.style;
    const [a, b] = s;
    switch (d.kind) {
      case "hline":
        this.line(ctx, st, 0, a.y, W, a.y);
        break;
      case "hray":
        this.line(ctx, st, a.x, a.y, W, a.y);
        break;
      case "trend": {
        const [p, q] = this.extendSeg(a, b, d.opts?.extend ?? "none", W);
        this.line(ctx, st, p.x, p.y, q.x, q.y);
        break;
      }
      case "ray": {
        const f = this.farPoint(a, b, W);
        this.line(ctx, st, a.x, a.y, f.x, f.y);
        break;
      }
      case "rect": {
        const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
        if (d.opts?.fill !== false) {
          ctx.fillStyle = rgba(st.color, sel ? 0.16 : 0.11);
          ctx.fillRect(x0, y0, w, h);
        }
        ctx.strokeStyle = rgba(st.color, 0.85);
        ctx.lineWidth = st.width;
        ctx.setLineDash(st.dash ? [6, 4] : []);
        ctx.strokeRect(x0 + 0.5, y0 + 0.5, w, h);
        ctx.setLineDash([]);
        break;
      }
      case "fib": {
        const o = d.opts ?? {};
        const g = this.fibGeom(d, a, b, W);
        const labelLeft = g.x0 > 90; // room on the left: labels outside; otherwise (extended left) inside, above each line
        let prevY: number | null = null;
        let lastLabelY = -1e9; // skip labels that would overlap (fib squeezed on a higher timeframe)
        g.levels.forEach((lv, i) => {
          const y = this.series!.priceToCoordinate(lv.price);
          if (y == null) return;
          const key = Math.abs(lv.v - 0.5) < 1e-9 || Math.abs(lv.v - 0.618) < 1e-9;
          if (o.fill !== false && prevY != null && i % 2 === 1) {
            ctx.fillStyle = rgba(st.color, 0.05);
            ctx.fillRect(g.x0, Math.min(prevY, y), g.x1 - g.x0, Math.abs(y - prevY));
          }
          this.line(ctx, { ...st, color: key ? "#F5B841" : st.color }, g.x0, y, g.x1, y, key ? 0.9 : 0.75);
          const txt = o.prices === false ? `${lv.v}` : `${lv.v}  ${this.fmt(lv.price)}`;
          const col = key ? "rgba(245,184,65,0.95)" : "rgba(200,200,206,0.85)";
          if (Math.abs(y - lastLabelY) >= 12 || key) {
            if (labelLeft) this.label(ctx, txt, g.x0 - 6, y, col, "right");
            else this.label(ctx, txt, g.x0 + 4, y - 7, col, "left");
            lastLabelY = y;
          }
          prevY = y;
        });
        this.line(ctx, { ...st, dash: true }, a.x, a.y, b.x, b.y, 0.45);
        break;
      }
      case "measure": {
        const up = d.pts[1].p >= d.pts[0].p;
        const col = up ? "#1FB880" : "#EF4444";
        const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
        ctx.fillStyle = rgba(col, 0.14);
        ctx.fillRect(x0, y0, w, h);
        // Arrow from start to end, through the middle.
        const mx = x0 + w / 2;
        this.line(ctx, { color: col, width: 1, dash: false }, mx, a.y, mx, b.y, 0.9);
        this.line(ctx, { color: col, width: 1, dash: false }, a.x, (a.y + b.y) / 2, b.x, (a.y + b.y) / 2, 0.5);
        const dp = d.pts[1].p - d.pts[0].p;
        const pct = d.pts[0].p ? (dp / d.pts[0].p) * 100 : 0;
        const la = this.toLogical(d.pts[0].t), lb = this.toLogical(d.pts[1].t);
        const bars = la != null && lb != null ? Math.round(Math.abs(lb - la)) : 0;
        const l1 = `${dp >= 0 ? "+" : "−"}${this.fmt(Math.abs(dp))}  (${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(2)}%)`;
        const l2 = `${bars} bars · ${fmtSpan(d.pts[1].t - d.pts[0].t)}`;
        ctx.font = "600 12px Inter, -apple-system, sans-serif";
        const bw = Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width) + 16;
        const by = up ? y0 - 44 : y0 + h + 6;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.roundRect(mx - bw / 2, by, bw, 38, 6);
        ctx.fill();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#FFFFFF";
        ctx.fillText(l1, mx, by + 12);
        ctx.font = "500 11.5px Inter, -apple-system, sans-serif";
        ctx.fillText(l2, mx, by + 27);
        break;
      }
      case "long": case "short":
        this.drawPosition(ctx, d, s, sel);
        break;
      case "frvp":
        this.drawFrvp(ctx, d, s, W, sel);
        break;
      case "text": {
        const txt = d.text || "Text";
        const px = TEXT_PX[d.opts?.size ?? "m"];
        ctx.font = `500 ${px}px Inter, -apple-system, sans-serif`;
        const tw = ctx.measureText(txt).width;
        const bh = px + 8;
        if (d.opts?.bg) {
          ctx.fillStyle = "rgba(7,7,9,0.82)";
          ctx.beginPath();
          ctx.roundRect(a.x - 5, a.y - bh / 2, tw + 10, bh, 4);
          ctx.fill();
        }
        if (sel) {
          ctx.strokeStyle = rgba(st.color, 0.6);
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(a.x - 5.5, a.y - bh / 2 - 0.5, tw + 11, bh + 1);
          ctx.setLineDash([]);
        }
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillStyle = d.text ? st.color : rgba(st.color, 0.5);
        ctx.fillText(txt, a.x, a.y);
        break;
      }
    }
  }

  private pill(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, bg: string, fg = "#FFFFFF") {
    ctx.font = "600 11.5px Inter, -apple-system, sans-serif";
    const w = ctx.measureText(text).width + 14;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - 10, w, 20, 5);
    ctx.fill();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = fg;
    ctx.fillText(text, cx, cy + 0.5);
  }

  private drawPosition(ctx: CanvasRenderingContext2D, d: Drawing, s: Scr[], sel: boolean) {
    const up = d.kind === "long";
    const g = this.posGeom(d, s);
    const [E, T, S] = [d.pts[0].p, d.pts[1].p, d.pts[2].p];
    const w = g.x1 - g.x0;
    const GREEN = "#1FB880", RED = "#EF4444";
    ctx.fillStyle = rgba(GREEN, sel ? 0.22 : 0.16);
    ctx.fillRect(g.x0, Math.min(g.yE, g.yT), w, Math.abs(g.yT - g.yE));
    ctx.fillStyle = rgba(RED, sel ? 0.22 : 0.16);
    ctx.fillRect(g.x0, Math.min(g.yE, g.yS), w, Math.abs(g.yS - g.yE));
    this.line(ctx, { color: GREEN, width: 1, dash: false }, g.x0, g.yT, g.x1, g.yT, 0.7);
    this.line(ctx, { color: RED, width: 1, dash: false }, g.x0, g.yS, g.x1, g.yS, 0.7);
    this.line(ctx, { color: "#EDEDEF", width: 1.25, dash: false }, g.x0, g.yE, g.x1, g.yE, 0.9);

    const risk = Math.abs(E - S), reward = Math.abs(T - E);
    const rr = risk > 0 ? reward / risk : 0;
    const pct = (p: number) => ((p - E) / E) * 100;
    const sg = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}%`;
    const usd = (v: number) => `${v >= 0 ? "+" : "−"}$${Math.abs(v) >= 1000 ? Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 }) : Math.abs(v).toFixed(2)}`;
    const o = d.opts ?? {};
    const riskUsd = o.account && o.riskPct ? (o.account * o.riskPct) / 100 : null;
    const qty = riskUsd != null && risk > 0 ? riskUsd / risk : null;
    const cx = g.x0 + w / 2;
    // Labels adapt to the box: full when there's room (or selected), short when narrow,
    // none when it's squeezed into a couple of bars (a position drawn on a lower timeframe).
    const mode = sel || w >= 150 ? "full" : w >= 34 ? "short" : "none";
    if (mode === "none") return;
    const tLabel = mode === "short" ? sg(pct(T)) : `Target ${this.fmt(T)}  ${sg(pct(T))}${qty != null ? `  ${usd(qty * reward)}` : ""}`;
    const sLabel = mode === "short" ? sg(pct(S)) : `Stop ${this.fmt(S)}  ${sg(pct(S))}${qty != null ? `  ${usd(-qty * risk)}` : ""}`;
    // Labels sit just outside the box, on the target and stop sides.
    this.pill(ctx, tLabel, cx, up ? g.yT - 14 : g.yT + 14, rgba(GREEN, 0.92));
    this.pill(ctx, sLabel, cx, up ? g.yS + 14 : g.yS - 14, rgba(RED, 0.92));
    // Middle: side, R:R, size, and the open result once price has reached the entry time.
    const k = this.candles;
    const last = k[k.length - 1];
    if (mode === "short") { this.pill(ctx, `${rr.toFixed(1)}R`, cx, g.yE, "rgba(20,20,24,0.92)", "#EDEDEF"); return; }
    // Two short pills either side of the entry line (not one long one over it), so the
    // entry and width handles on that line stay visible and grabbable.
    let mid = `${up ? "Long" : "Short"} · R:R ${rr.toFixed(2)}`;
    if (last && last.t >= d.pts[0].t) mid += ` · Now ${sg(pct(last.c) * (up ? 1 : -1))}`;
    const above = g.yT < g.yE ? -1 : 1; // the target side
    const gap = Math.min(13, Math.abs(g.yT - g.yE) / 2, Math.abs(g.yS - g.yE) / 2);
    this.pill(ctx, mid, cx, g.yE + above * Math.max(gap, 11), "rgba(20,20,24,0.92)", "#EDEDEF");
    if (qty != null) {
      const size = `Qty ${qty >= 100 ? qty.toFixed(0) : qty >= 1 ? qty.toFixed(2) : qty.toPrecision(3)} · $${(qty * E).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
      this.pill(ctx, size, cx, g.yE - above * Math.max(gap, 11), "rgba(20,20,24,0.92)", "#B8B8BE");
    }
  }

  private drawFrvp(ctx: CanvasRenderingContext2D, d: Drawing, s: Scr[], W: number, sel: boolean) {
    const o = d.opts ?? {};
    const prof = this.frvpProfile(d);
    const x0 = Math.min(s[0].x, s[1].x), x1 = Math.max(s[0].x, s[1].x);
    if (!prof) {
      this.line(ctx, { ...d.style, dash: true }, x0, s[0].y, x1, s[0].y, 0.6);
      return;
    }
    const yHi = this.series!.priceToCoordinate(prof.bins[prof.bins.length - 1].hi);
    const yLo = this.series!.priceToCoordinate(prof.bins[0].lo);
    if (yHi == null || yLo == null) return;
    if (o.box !== false || sel) {
      ctx.fillStyle = rgba(d.style.color, 0.03);
      ctx.fillRect(x0, yHi, x1 - x0, yLo - yHi);
      ctx.strokeStyle = rgba(d.style.color, sel ? 0.5 : 0.22);
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(x0 + 0.5, yHi + 0.5, x1 - x0, yLo - yHi);
      ctx.setLineDash([]);
    }
    let maxV = 1;
    for (const b of prof.bins) if (b.vol > maxV) maxV = b.vol;
    const maxW = Math.max(30, ((x1 - x0) * (o.widthPct ?? 35)) / 100);
    for (const b of prof.bins) {
      const ya = this.series!.priceToCoordinate(b.hi), yb = this.series!.priceToCoordinate(b.lo);
      if (ya == null || yb == null) continue;
      const top = Math.min(ya, yb);
      const h = Math.max(1, Math.abs(yb - ya) - (Math.abs(yb - ya) > 3 ? 1 : 0));
      const bw = (b.vol / maxV) * maxW;
      if (bw < 0.5) continue;
      const midP = (b.lo + b.hi) / 2;
      const isPoc = prof.poc >= b.lo && prof.poc <= b.hi;
      const a = isPoc ? 0.62 : midP >= prof.val && midP <= prof.vah ? 0.36 : 0.15;
      const wb = b.vol > 0 ? bw * (b.buy / b.vol) : 0;
      ctx.fillStyle = `rgba(31,184,128,${a})`;
      ctx.fillRect(x0, top, wb, h);
      ctx.fillStyle = `rgba(239,68,68,${a})`;
      ctx.fillRect(x0 + wb, top, bw - wb, h);
    }
    const yPoc = this.series!.priceToCoordinate(prof.poc);
    const yVah = this.series!.priceToCoordinate(prof.vah);
    const yVal = this.series!.priceToCoordinate(prof.val);
    const lab = (t: string, y: number, c: string) => {
      ctx.font = "500 11.5px Inter, -apple-system, sans-serif";
      const tw = ctx.measureText(t).width;
      ctx.fillStyle = "rgba(7,7,9,0.78)";
      ctx.beginPath();
      ctx.roundRect(x1 + 3, y - 8.5, tw + 8, 17, 4);
      ctx.fill();
      this.label(ctx, t, x1 + 7, y, c, "left");
    };
    if (yPoc != null) {
      this.line(ctx, { color: d.style.color, width: 1.25, dash: false }, x0, yPoc, o.extendPoc ? W : x1, yPoc, 0.9);
      lab(`POC ${this.fmt(prof.poc)}`, yPoc, "rgba(237,237,239,0.95)");
    }
    if (yVah != null) { this.line(ctx, { color: d.style.color, width: 1, dash: true }, x0, yVah, x1, yVah, 0.5); lab(`VAH ${this.fmt(prof.vah)}`, yVah, "rgba(200,200,206,0.8)"); }
    if (yVal != null) { this.line(ctx, { color: d.style.color, width: 1, dash: true }, x0, yVal, x1, yVal, 0.5); lab(`VAL ${this.fmt(prof.val)}`, yVal, "rgba(200,200,206,0.8)"); }
  }

  private handle(ctx: CanvasRenderingContext2D, p: Scr, color: string) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = "#0B0B0D";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
}
