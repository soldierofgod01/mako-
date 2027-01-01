// Shared pieces for chart drawings: types, geometry and canvas helpers, and the
// "kit" each tool draws / hit-tests with. Tools themselves live in draw-kinds.ts;
// the controller (placing, dragging, saving) in drawings.ts.

import type { IChartApi, ISeriesApi, SeriesType } from "lightweight-charts";
import type { Candle } from "@/lib/bias/engine";

export type DrawKind =
  // lines
  | "trend" | "ray" | "info" | "extended" | "angle" | "hline" | "hray" | "vline" | "cross"
  | "channel" | "regression" | "flattop" | "disjoint" | "pitchfork"
  // fib
  | "fib" | "fibext" | "fibchannel" | "fibtime" | "fibfan"
  // patterns
  | "xabcd" | "abcd" | "hs" | "tripattern" | "elliott5" | "elliott3"
  // forecasting & measurement
  | "long" | "short" | "avwap" | "frvp" | "prange" | "drange" | "measure"
  // brush
  | "brush" | "highlighter"
  // shapes
  | "rect" | "ellipse" | "circle" | "triangle" | "polyline"
  // arrows
  | "arrowmarker" | "arrow" | "markleft" | "markright" | "markup" | "markdown" | "flag"
  // text & notes
  | "text" | "note" | "callout" | "pricelabel" | "signpost";

export type Tool = "cursor" | DrawKind;
export interface Pt { t: number; p: number }
export type LineStyle = "solid" | "dashed" | "dotted";
/** color may be #RRGGBB or #RRGGBBAA (the picker's opacity). `dash` forces dashed;
 *  `line` is the user's chosen style (dotted wins over a forced dash). */
export interface DrawStyle { color: string; width: number; dash: boolean; line?: LineStyle }
export type Extend = "none" | "left" | "right" | "both";
export interface FibLevel { v: number; on: boolean; c?: string }
export type HAlign = "left" | "center" | "right";
export type VAlign = "top" | "middle" | "bottom";
export type StatKey = "change" | "pct" | "bars" | "time" | "angle" | "distance";
export type FrvpDisplay = "total" | "delta" | "outline" | "cluster" | "deltacluster" | "ladder" | "none";
export type FrvpValue = "volume" | "bidask" | "delta" | "pcttotal" | "pctpoc";
export type FrvpStat = "total" | "delta" | "poc" | "vah" | "val" | "vwap" | "abovepoc" | "belowpoc" | "change" | "high" | "low" | "from" | "to";
export interface LevelStyle { on: boolean; color: string; label: boolean; naked: boolean }
export interface AvwapBand { on: boolean; m: number }

/** Per-drawing options; which ones apply depends on the kind. */
export interface DrawOpts {
  extend?: Extend;        // trend, fib
  levels?: FibLevel[];    // fib, fibext, fibchannel
  prices?: boolean;       // fib family: price next to each level
  fill?: boolean;         // fib, rect, shapes, channels
  reverse?: boolean;      // fib: 0 and 1 swapped
  axisLabel?: boolean;    // hline, hray, cross
  size?: "s" | "m" | "l"; // text kinds
  account?: number;       // long/short: account size (USD)
  riskPct?: number;       // long/short: % of account risked
  rows?: number;          // frvp
  widthPct?: number;      // frvp
  box?: boolean;          // frvp
  extendPoc?: boolean;    // frvp
  dev?: number;           // regression: band width in standard deviations
  bands?: boolean;        // avwap (old saves): ±1σ / ±2σ

  // ── line family (trend, ray, extended, info, arrow) ──
  arrowStart?: boolean;
  arrowEnd?: boolean;
  midPoint?: boolean;
  priceLabels?: boolean;
  stats?: StatKey[];
  statsPos?: "auto" | HAlign;
  statsAlways?: boolean;
  // ── text on any drawing (d.text) ──
  textColor?: string;
  textPx?: number;
  bold?: boolean;
  italic?: boolean;
  textH?: HAlign;
  textV?: VAlign;
  // ── shapes ──
  fillColor?: string;     // #RRGGBB(AA); falls back to the line colour
  midLine?: boolean;      // rectangle
  // ── visibility ──
  ivs?: number[];         // shown only on these bar sizes (ms); undefined = all
  // ── fib ──
  fillAlpha?: number;     // background opacity 0..1
  colorEach?: boolean;
  labelPos?: HAlign;
  labelPx?: "s" | "m" | "l";
  labels?: boolean;       // level numbers
  fmtPct?: boolean;       // 61.8% instead of 0.618
  logFib?: boolean;
  // ── long / short ──
  riskUsd?: number;       // risk in dollars (riskIn = "usd")
  riskIn?: "pct" | "usd";
  lot?: number;
  qtyDp?: number;         // -1 / undefined = auto
  posAlpha?: number;
  posLabels?: ("target" | "stop" | "points" | "qty" | "rr")[];
  posAlways?: boolean;
  // ── anchored VWAP ──
  src?: "hlc3" | "close" | "hl2" | "ohlc4";
  avBands?: AvwapBand[];
  bandFill?: boolean;
  byDir?: boolean;
  upColor?: string;
  downColor?: string;
  // ── FRVP ──
  va?: number;            // value area %, e.g. 70
  rowsMode?: "rows" | "ticks";
  tick?: number;          // price per row when rowsMode = ticks
  unit?: "usd" | "coin";
  display?: FrvpDisplay;
  orient?: "left" | "right";
  rangeCandle?: "none" | "candle" | "hollow" | "oc";
  showValues?: boolean;
  valueText?: FrvpValue;
  decimals?: number;      // -1 = auto
  boundary?: boolean;
  border?: { on: boolean; color: string; line: LineStyle; width: number };
  bg?: boolean;           // (text: dark backdrop) · FRVP: background on
  bgColor?: string;
  buyColor?: string;
  sellColor?: string;
  buyOut?: string;
  sellOut?: string;
  poc?: LevelStyle;
  vah?: LevelStyle;
  val?: LevelStyle;
  frvpStats?: FrvpStat[];
}

export interface Drawing { id: string; kind: DrawKind; pts: Pt[]; style: DrawStyle; text?: string; opts?: DrawOpts; locked?: boolean }

export interface DrawUiState {
  tool: Tool;
  magnet: boolean;
  locked: boolean;
  hidden: boolean;
  keepDrawing: boolean;
  selected: Drawing | null;
  count: number;
  /** Text drawing being typed, positioned in chart pixels. */
  editing: { id: string; x: number; y: number; text: string } | null;
  /** Current bar size (ms), for "Show on". */
  iv: number;
  /** Drawing whose settings panel is open (gear on the bar, or double-click the drawing). */
  settingsFor: string | null;
}

export interface Scr { x: number; y: number }

/** What a tool gets to draw and hit-test with. */
export interface Kit {
  W: number;
  H: number;
  chart: IChartApi;
  series: ISeriesApi<SeriesType>;
  candles: Candle[];
  iv: number;
  flow?: Map<number, { buy: number; sell: number }>;
  fmt: (p: number) => string;
  theme: { up: string; down: string };
  /** price → y (null off-scale) */
  y: (p: number) => number | null;
  /** time → x (works mid-bar, before the first bar and in the future) */
  x: (t: number) => number | null;
  /** time ↔ fractional bar index on the current timeframe */
  logical: (t: number) => number | null;
  timeAt: (l: number) => number;
  /** screen → price */
  priceAt: (y: number) => number | null;
  /** per-drawing cache (profiles, regressions) */
  cache: Map<string, { key: string; v: unknown }>;
}

export const DRAW_COLORS = ["#EDEDEF", "#60A5FA", "#F5B841", "#1FB880", "#EF4444", "#A78BFA"];
export const GREEN = "#1FB880";
export const RED = "#EF4444";
export const HIT = 6;
export const FONT = "Inter, -apple-system, sans-serif";

export const uid = () => Math.random().toString(36).slice(2, 10);
/** #RRGGBB or #RRGGBBAA → rgba(), multiplying in any alpha the colour carries. */
export function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1, 7), 16);
  const ca = hex.length >= 9 ? parseInt(hex.slice(7, 9), 16) / 255 : 1;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${+(a * ca).toFixed(3)})`;
}
/** The colour's own alpha (1 for #RRGGBB). */
export function alphaOf(hex: string) { return hex.length >= 9 ? parseInt(hex.slice(7, 9), 16) / 255 : 1; }
export function solid(hex: string) { return hex.slice(0, 7); }
export function dashArray(st: Pick<DrawStyle, "dash" | "line">): number[] {
  if (st.line === "dotted") return [1.5, 3];
  if (st.dash || st.line === "dashed") return [6, 4];
  return [];
}
export function isLight(hex: string) {
  const n = parseInt(hex.slice(1, 7), 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) > 150;
}

// ── geometry ──────────────────────────────────────────────────────
export function distToSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
export function distToPoly(x: number, y: number, pts: Scr[], closed = false) {
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) d = Math.min(d, distToSeg(x, y, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y));
  if (closed && pts.length > 2) d = Math.min(d, distToSeg(x, y, pts[pts.length - 1].x, pts[pts.length - 1].y, pts[0].x, pts[0].y));
  return d;
}
export function inPoly(x: number, y: number, pts: Scr[]) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y || 1e-9) + a.x) inside = !inside;
  }
  return inside;
}
export function inBox(x: number, y: number, a: Scr, b: Scr, pad = HIT) {
  return x >= Math.min(a.x, b.x) - pad && x <= Math.max(a.x, b.x) + pad && y >= Math.min(a.y, b.y) - pad && y <= Math.max(a.y, b.y) + pad;
}
/** A point far along a→b (for rays / extended lines). */
export function far(a: Scr, b: Scr, W: number): Scr {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return b;
  const k = (4 * Math.max(W, 2000)) / Math.max(1e-6, Math.hypot(dx, dy));
  return { x: a.x + dx * k, y: a.y + dy * k };
}
export function extendSeg(a: Scr, b: Scr, ext: Extend, W: number): [Scr, Scr] {
  let s = a, e = b;
  if (ext === "right" || ext === "both") e = far(a, b, W);
  if (ext === "left" || ext === "both") s = far(b, a, W);
  return [s, e];
}
export function fmtSpan(ms: number) {
  const m = Math.round(Math.abs(ms) / 60_000);
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${mm}m`;
  return `${mm}m`;
}
export function signedPct(v: number) {
  return `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}%`;
}

// ── canvas ────────────────────────────────────────────────────────
type C = CanvasRenderingContext2D;
export function line(ctx: C, st: DrawStyle, x0: number, y0: number, x1: number, y1: number, alpha = 1) {
  ctx.strokeStyle = rgba(st.color, alpha);
  ctx.lineWidth = st.width;
  ctx.setLineDash(dashArray(st));
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.setLineDash([]);
}
export function poly(ctx: C, st: DrawStyle, pts: Scr[], closed = false, alpha = 1) {
  if (pts.length < 2) return;
  ctx.strokeStyle = rgba(st.color, alpha);
  ctx.lineWidth = st.width;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.setLineDash(dashArray(st));
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  if (closed) ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
}
export function fillPoly(ctx: C, color: string, pts: Scr[], alpha: number) {
  if (pts.length < 3) return;
  ctx.fillStyle = rgba(color, alpha);
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fill();
}
export function text(ctx: C, s: string, x: number, y: number, color: string, align: CanvasTextAlign = "left", size = 11.5, weight = 500) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}
/** Text on a dark rounded backing, readable over candles. */
export function tag(ctx: C, s: string, x: number, y: number, color = "rgba(237,237,239,0.95)", align: CanvasTextAlign = "left") {
  ctx.font = `500 11.5px ${FONT}`;
  const w = ctx.measureText(s).width;
  const x0 = align === "left" ? x : align === "right" ? x - w - 8 : x - w / 2 - 4;
  ctx.fillStyle = "rgba(7,7,9,0.8)";
  ctx.beginPath();
  ctx.roundRect(x0, y - 8.5, w + 8, 17, 4);
  ctx.fill();
  text(ctx, s, x0 + 4, y, color, "left");
}
/** A tag to the right of `x`; if it would run past the pane's right edge, it flips to end at `back` instead. */
export function tagFit(ctx: C, W: number, s: string, x: number, back: number, y: number, color?: string) {
  ctx.font = `500 11.5px ${FONT}`;
  const w = ctx.measureText(s).width + 8;
  if (x + w <= W - 2) tag(ctx, s, x, y, color);
  else tag(ctx, s, Math.max(w + 2, back), y, color, "right");
}
export function pill(ctx: C, s: string, cx: number, cy: number, bg: string, fg = "#FFFFFF") {
  ctx.font = `600 11.5px ${FONT}`;
  const w = ctx.measureText(s).width + 14;
  // Keep the pill inside the chart pane (it would otherwise run under the price axis).
  const W = ctx.canvas.clientWidth;
  if (W > w + 4) cx = Math.min(Math.max(cx, w / 2 + 2), W - w / 2 - 2);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(cx - w / 2, cy - 10, w, 20, 5);
  ctx.fill();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = fg;
  ctx.fillText(s, cx, cy + 0.5);
}
export function arrowHead(ctx: C, from: Scr, to: Scr, color: string, size = 10) {
  const ang = Math.atan2(to.y - from.y, to.x - from.x);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(to.x, to.y);
  ctx.lineTo(to.x - size * Math.cos(ang - 0.42), to.y - size * Math.sin(ang - 0.42));
  ctx.lineTo(to.x - size * Math.cos(ang + 0.42), to.y - size * Math.sin(ang + 0.42));
  ctx.closePath();
  ctx.fill();
}
export function dot(ctx: C, p: Scr, color: string, r = 3) {
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

/** Multi-line text block anchored to a box (x0..x1, y0..y1) with OpenMarket-style h/v placement. */
export function textBlock(ctx: C, s: string, box: { x0: number; x1: number; y0: number; y1: number }, o: { color: string; px: number; bold?: boolean; italic?: boolean; h: "left" | "center" | "right"; v: "top" | "middle" | "bottom"; outside?: boolean }) {
  const lines = s.split("\n");
  ctx.font = `${o.italic ? "italic " : ""}${o.bold ? 700 : 500} ${o.px}px ${FONT}`;
  ctx.textBaseline = "middle";
  ctx.fillStyle = o.color;
  const lh = o.px * 1.3, th = lines.length * lh;
  const pad = 4;
  const x = o.h === "left" ? box.x0 + pad : o.h === "right" ? box.x1 - pad : (box.x0 + box.x1) / 2;
  ctx.textAlign = o.h;
  let y: number;
  if (o.outside) y = o.v === "top" ? box.y0 - pad - th + lh / 2 : o.v === "bottom" ? box.y1 + pad + lh / 2 : (box.y0 + box.y1) / 2 - th / 2 + lh / 2;
  else y = o.v === "top" ? box.y0 + pad + lh / 2 : o.v === "bottom" ? box.y1 - pad - th + lh / 2 : (box.y0 + box.y1) / 2 - th / 2 + lh / 2;
  for (const l of lines) { ctx.fillText(l, x, y); y += lh; }
}
