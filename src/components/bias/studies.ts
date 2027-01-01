// Standard TA studies for the Terminal chart. Unlike the fixed indicators, a study
// can be added several times (EMA 21 + EMA 50 + EMA 200), each with its own settings.
// A definition says which fields it has and turns candles into lines / histogram /
// band fill / guide levels; the chart draws whatever comes back.
import type { Candle } from "@/lib/bias/engine";
import { srcPrice, vwapSeries, type PriceSource, type VwapAnchor } from "@/lib/bias/chart-math";
import { atr, bollinger, ma, macd, rsi, stoch, supertrend, type MaKind } from "@/lib/bias/ta";
import type { FieldValue, LineKind, SettingField, Values } from "./chart-settings";
import { mergeValues } from "./chart-settings";

export type StudyType = "ema" | "sma" | "bb" | "supertrend" | "avwap" | "rsi" | "macd" | "atr" | "stoch";
export interface Study { uid: string; type: StudyType; v: Values; state: "on" | "hidden" }

export interface StudyPt { t: number; v: number; color?: string }
export interface StudyLine { id: string; name: string; pts: StudyPt[]; color: string; width: number; style: LineKind }
export interface StudyOut {
  lines: StudyLine[];
  hist?: { name: string; pts: StudyPt[] };
  band?: { pts: { t: number; lo: number; hi: number; g?: number }[]; color: string };
  levels?: { v: number; color: string }[];
  /** Axis / legend number format. */
  fmt?: (v: number) => string;
}
export interface StudyDef {
  type: StudyType;
  label: string;
  desc: string;
  /** Draw on the price pane or in a pane of its own under it. */
  pane: "price" | "own";
  fields: SettingField[];
  defaults: Values;
  /** Legend name, e.g. "EMA 21". */
  title: (v: Values) => string;
  compute: (k: Candle[], v: Values) => StudyOut;
}

const style = (f: Omit<SettingField, "tab">): SettingField => ({ ...f, tab: "style" });
const colorF = (key: string, label: string, section?: string): SettingField => style({ key, label, type: "color", section });
const widthF = (key = "width"): SettingField => style({ key, label: "Width", type: "width" });
const lineF = (key = "line"): SettingField => style({ key, label: "Line style", type: "line" });
const SRC: SettingField = { key: "src", label: "Source", type: "select", options: [
  { v: "close", label: "Close" },
  { v: "hlc3", label: "Typical (H+L+C)/3" },
  { v: "hl2", label: "Median (H+L)/2" },
  { v: "ohlc4", label: "Average (O+H+L+C)/4" },
] };
const MA_OPTS = [
  { v: "sma", label: "SMA", sub: "Simple average" },
  { v: "ema", label: "EMA", sub: "Exponential, weights recent bars" },
  { v: "wma", label: "WMA", sub: "Linearly weighted" },
  { v: "rma", label: "RMA", sub: "Wilder's smoothing" },
];

const num = (v: Values, k: string) => Number(v[k]);
const str = <T extends string>(v: Values, k: string) => String(v[k]) as T;
const prices = (k: Candle[], v: Values) => k.map((c) => srcPrice(c, str<PriceSource>(v, "src")));
const toPts = (k: Candle[], xs: number[]): StudyPt[] => {
  const out: StudyPt[] = [];
  for (let i = 0; i < k.length; i++) if (Number.isFinite(xs[i])) out.push({ t: k[i].t, v: xs[i] });
  return out;
};
/** Price-unit values: 1 dp from 100, 2 dp from 1, else 3 significant figures (sub-cent coins). */
const plain = (v: number) => { const a = Math.abs(v); return a >= 100 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : a === 0 ? "0" : Number(v.toPrecision(3)).toString(); };

/** Picker colours (#RRGGBB / #RRGGBBAA) as rgba() for the chart library. */
export function css(c: string) {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c);
  if (!m) return c;
  const n = parseInt(m[1], 16);
  const a = m[2] ? parseInt(m[2], 16) / 255 : 1;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${+a.toFixed(3)})`;
}

/** #RRGGBB (or rgba) at a given opacity. */
export function withAlpha(c: string, a: number) {
  const m = /^#([0-9a-f]{6})/i.exec(c);
  if (m) {
    const n = parseInt(m[1], 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  const r = /^rgba?\(([^,]+),([^,]+),([^,)]+)/.exec(c);
  return r ? `rgba(${r[1]},${r[2]},${r[3]},${a})` : c;
}

const maStudy = (type: "ema" | "sma", label: string, desc: string, length: number): StudyDef => ({
  type, label, desc, pane: "price",
  fields: [
    { key: "length", label: "Length", type: "number", min: 1, max: 1000, step: 1 },
    SRC,
    colorF("color", "Line"), widthF(), lineF(),
  ],
  defaults: { length, src: "close", color: "#38BDF8", width: 1, line: "solid" },
  title: (v) => `${type.toUpperCase()} ${v.length}`,
  compute: (k, v) => ({
    lines: [{ id: "ma", name: "", pts: toPts(k, ma(type, prices(k, v), num(v, "length"))), color: str(v, "color"), width: num(v, "width"), style: str<LineKind>(v, "line") }],
  }),
});

export const STUDIES: StudyDef[] = [
  maStudy("ema", "Exponential moving average (EMA)", "Average price that weights recent bars more", 21),
  maStudy("sma", "Simple moving average (SMA)", "Plain average of the last N closes", 50),
  {
    type: "bb", label: "Bollinger Bands", desc: "Average ± N standard deviations · volatility squeeze and expansion", pane: "price",
    fields: [
      { key: "length", label: "Length", type: "number", min: 2, max: 500, step: 1 },
      { key: "mult", label: "Std. deviation", type: "number", min: 0.1, max: 5, step: 0.1, suffix: "σ" },
      { key: "basis", label: "Basis average", type: "select", options: MA_OPTS },
      SRC,
      colorF("color", "Bands"), colorF("basisColor", "Basis"), widthF(),
      style({ key: "fill", label: "Fill between bands", type: "toggle" }),
    ],
    defaults: { length: 20, mult: 2, basis: "sma", src: "close", color: "#38BDF8", basisColor: "#F59E0B", width: 1, fill: true },
    title: (v) => `BB ${v.length} ${v.mult}`,
    compute: (k, v) => {
      const b = bollinger(prices(k, v), num(v, "length"), num(v, "mult"), str<MaKind>(v, "basis"));
      const c = str(v, "color"), w = num(v, "width");
      const band = v.fill ? { pts: k.map((x, i) => ({ t: x.t, lo: b.lo[i], hi: b.up[i], g: 0 })).filter((p) => Number.isFinite(p.lo)), color: withAlpha(c, 0.06) } : undefined;
      return {
        lines: [
          { id: "up", name: "U", pts: toPts(k, b.up), color: c, width: w, style: "solid" },
          { id: "mid", name: "B", pts: toPts(k, b.mid), color: str(v, "basisColor"), width: w, style: "solid" },
          { id: "lo", name: "L", pts: toPts(k, b.lo), color: c, width: w, style: "solid" },
        ],
        band,
      };
    },
  },
  {
    type: "supertrend", label: "Supertrend", desc: "ATR trailing line that flips with the trend", pane: "price",
    fields: [
      { key: "length", label: "ATR length", type: "number", min: 1, max: 200, step: 1 },
      { key: "factor", label: "Factor", type: "number", min: 0.5, max: 10, step: 0.1, suffix: "× ATR" },
      colorF("up", "Uptrend"), colorF("down", "Downtrend"), widthF(),
    ],
    defaults: { length: 10, factor: 3, up: "#1FB880", down: "#EF4444", width: 2 },
    title: (v) => `Supertrend ${v.length} ${v.factor}`,
    compute: (k, v) => {
      const st = supertrend(k, num(v, "length"), num(v, "factor"));
      const up = str(v, "up"), dn = str(v, "down");
      const pts: StudyPt[] = [];
      for (let i = 0; i < k.length; i++) {
        if (!Number.isFinite(st[i].v)) continue;
        // A flip starts a new segment. A stroke takes the colour of the point it starts from,
        // so the last point before the flip hides the join between the up and down lines.
        const flip = i < k.length - 1 && st[i + 1].dir !== st[i].dir;
        pts.push({ t: k[i].t, v: st[i].v, color: flip ? "rgba(0,0,0,0)" : st[i].dir === 1 ? up : dn });
      }
      return { lines: [{ id: "st", name: "", pts, color: up, width: num(v, "width"), style: "solid" }] };
    },
  },
  {
    type: "avwap", label: "Anchored VWAP", desc: "VWAP from the start of each week, month, quarter or year", pane: "price",
    fields: [
      { key: "anchor", label: "Anchor period", type: "select", options: [
        { v: "week", label: "Week", sub: "From Monday 00:00 UTC" },
        { v: "month", label: "Month" },
        { v: "quarter", label: "Quarter" },
        { v: "year", label: "Year" },
      ] },
      { ...SRC, options: SRC.options!.slice(1).concat(SRC.options![0]) },
      { key: "bands", label: "σ bands", type: "toggle", section: "Bands" },
      { key: "mult", label: "Multiplier", type: "number", min: 0.1, max: 5, step: 0.1, suffix: "σ", section: "Bands", when: (v) => !!v.bands },
      colorF("color", "Line"), widthF(), lineF(),
    ],
    defaults: { anchor: "week", src: "hlc3", bands: false, mult: 1, color: "#F472B6", width: 1, line: "solid" },
    title: (v) => `AVWAP ${String(v.anchor)[0].toUpperCase()}${String(v.anchor).slice(1)}`,
    compute: (k, v) => {
      const vw = vwapSeries(k, { src: str<PriceSource>(v, "src"), anchor: str<VwapAnchor>(v, "anchor") });
      const c = str(v, "color"), w = num(v, "width"), m = num(v, "mult");
      // Hide the stroke that would join one period's last value to the next period's first.
      const seg = (f: (x: (typeof vw)[number]) => number) =>
        vw.map((x, i) => ({ t: x.t, v: f(x), color: i < vw.length - 1 && vw[i + 1].g !== x.g ? "rgba(0,0,0,0)" : undefined }));
      const lines: StudyLine[] = [{ id: "v", name: "", pts: seg((x) => x.v), color: c, width: w, style: str<LineKind>(v, "line") }];
      if (v.bands) {
        lines.push({ id: "u", name: "+", pts: seg((x) => x.v + m * x.sd), color: withAlpha(c, 0.5), width: 1, style: "dotted" });
        lines.push({ id: "l", name: "−", pts: seg((x) => x.v - m * x.sd), color: withAlpha(c, 0.5), width: 1, style: "dotted" });
      }
      return { lines, band: v.bands ? { pts: vw.map((x) => ({ t: x.t, lo: x.v - m * x.sd, hi: x.v + m * x.sd, g: x.g })), color: withAlpha(c, 0.05) } : undefined };
    },
  },
  {
    type: "rsi", label: "Relative strength index (RSI)", desc: "Momentum oscillator, 0–100", pane: "own",
    fields: [
      { key: "length", label: "Length", type: "number", min: 2, max: 200, step: 1 },
      SRC,
      { key: "upper", label: "Upper level", type: "number", min: 50, max: 100, step: 1, section: "Levels" },
      { key: "lower", label: "Lower level", type: "number", min: 0, max: 50, step: 1, section: "Levels" },
      { key: "smooth", label: "Smoothing MA", type: "number", min: 0, max: 100, step: 1, section: "Smoothing", hint: "0 = off" },
      colorF("color", "RSI"), colorF("maColor", "Smoothing MA"), widthF(),
    ],
    defaults: { length: 14, src: "close", upper: 70, lower: 30, smooth: 0, color: "#A78BFA", maColor: "#F59E0B", width: 1 },
    title: (v) => `RSI ${v.length}`,
    compute: (k, v) => {
      const r = rsi(prices(k, v), num(v, "length"));
      const lines: StudyLine[] = [{ id: "rsi", name: "", pts: toPts(k, r), color: str(v, "color"), width: num(v, "width"), style: "solid" }];
      if (num(v, "smooth") > 1) lines.push({ id: "ma", name: "MA", pts: toPts(k, ma("sma", r.map((x) => (Number.isFinite(x) ? x : 50)), num(v, "smooth")).map((x, i) => (Number.isFinite(r[i]) ? x : NaN))), color: str(v, "maColor"), width: 1, style: "solid" });
      return { lines, levels: [{ v: num(v, "upper"), color: "rgba(237,237,239,0.3)" }, { v: 50, color: "rgba(237,237,239,0.12)" }, { v: num(v, "lower"), color: "rgba(237,237,239,0.3)" }], fmt: (x) => x.toFixed(1) };
    },
  },
  {
    type: "macd", label: "MACD", desc: "Fast vs slow EMA, signal line and histogram", pane: "own",
    fields: [
      { key: "fast", label: "Fast length", type: "number", min: 1, max: 200, step: 1 },
      { key: "slow", label: "Slow length", type: "number", min: 2, max: 400, step: 1 },
      { key: "signal", label: "Signal length", type: "number", min: 1, max: 100, step: 1 },
      SRC,
      colorF("color", "MACD"), colorF("sigColor", "Signal"), colorF("up", "Histogram +", "Histogram"), colorF("down", "Histogram −", "Histogram"),
    ],
    defaults: { fast: 12, slow: 26, signal: 9, src: "close", color: "#38BDF8", sigColor: "#F59E0B", up: "#1FB880", down: "#EF4444" },
    title: (v) => `MACD ${v.fast} ${v.slow} ${v.signal}`,
    compute: (k, v) => {
      const m = macd(prices(k, v), num(v, "fast"), num(v, "slow"), num(v, "signal"));
      const up = str(v, "up"), dn = str(v, "down");
      const hist: StudyPt[] = [];
      for (let i = 0; i < k.length; i++) {
        const h = m.hist[i];
        if (!Number.isFinite(h)) continue;
        const prev = i > 0 ? m.hist[i - 1] : NaN;
        const growing = Number.isFinite(prev) && Math.abs(h) >= Math.abs(prev);
        hist.push({ t: k[i].t, v: h, color: withAlpha(h >= 0 ? up : dn, growing ? 0.85 : 0.4) });
      }
      return {
        hist: { name: "Hist", pts: hist },
        lines: [
          { id: "macd", name: "", pts: toPts(k, m.line), color: str(v, "color"), width: 1, style: "solid" },
          { id: "sig", name: "Sig", pts: toPts(k, m.signal), color: str(v, "sigColor"), width: 1, style: "solid" },
        ],
        levels: [{ v: 0, color: "rgba(237,237,239,0.12)" }],
        fmt: (x) => (Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 1 ? x.toFixed(2) : x.toPrecision(3)),
      };
    },
  },
  {
    type: "atr", label: "Average true range (ATR)", desc: "Average bar range including gaps · volatility in price terms", pane: "own",
    fields: [
      { key: "length", label: "Length", type: "number", min: 1, max: 500, step: 1 },
      { key: "smoothing", label: "Smoothing", type: "select", options: MA_OPTS },
      { key: "pct", label: "Show as % of price", type: "toggle" },
      colorF("color", "Line"), widthF(),
    ],
    defaults: { length: 14, smoothing: "rma", pct: false, color: "#EF4444", width: 1 },
    title: (v) => `ATR ${v.length}${v.pct ? " %" : ""}`,
    compute: (k, v) => {
      const a = atr(k, num(v, "length"), str<MaKind>(v, "smoothing"));
      const xs = v.pct ? a.map((x, i) => (x / k[i].c) * 100) : a;
      return { lines: [{ id: "atr", name: "", pts: toPts(k, xs), color: str(v, "color"), width: num(v, "width"), style: "solid" }], fmt: v.pct ? (x) => `${x.toFixed(2)}%` : plain };
    },
  },
  {
    type: "stoch", label: "Stochastic", desc: "Where the close sits in the recent range · %K and %D", pane: "own",
    fields: [
      { key: "length", label: "%K length", type: "number", min: 1, max: 200, step: 1 },
      { key: "smoothK", label: "%K smoothing", type: "number", min: 1, max: 50, step: 1 },
      { key: "smoothD", label: "%D smoothing", type: "number", min: 1, max: 50, step: 1 },
      { key: "upper", label: "Upper level", type: "number", min: 50, max: 100, step: 1, section: "Levels" },
      { key: "lower", label: "Lower level", type: "number", min: 0, max: 50, step: 1, section: "Levels" },
      colorF("kColor", "%K"), colorF("dColor", "%D"),
    ],
    defaults: { length: 14, smoothK: 3, smoothD: 3, upper: 80, lower: 20, kColor: "#38BDF8", dColor: "#F59E0B" },
    title: (v) => `Stoch ${v.length} ${v.smoothK} ${v.smoothD}`,
    compute: (k, v) => {
      const s = stoch(k, num(v, "length"), num(v, "smoothK"), num(v, "smoothD"));
      return {
        lines: [
          { id: "k", name: "%K", pts: toPts(k, s.k), color: str(v, "kColor"), width: 1, style: "solid" },
          { id: "d", name: "%D", pts: toPts(k, s.d), color: str(v, "dColor"), width: 1, style: "solid" },
        ],
        levels: [{ v: num(v, "upper"), color: "rgba(237,237,239,0.3)" }, { v: num(v, "lower"), color: "rgba(237,237,239,0.3)" }],
        fmt: (x) => x.toFixed(1),
      };
    },
  },
];

export const STUDY_BY_TYPE = new Map(STUDIES.map((d) => [d.type, d]));

/** Colours handed to a second / third copy of a study, so copies are told apart. */
const PALETTE = ["#38BDF8", "#F59E0B", "#A78BFA", "#F472B6", "#34D399", "#EDEDEF", "#FB923C"];

export function newStudy(type: StudyType, existing: Study[]): Study {
  const def = STUDY_BY_TYPE.get(type)!;
  const v: Values = { ...def.defaults };
  const n = existing.filter((s) => s.type === type).length;
  if (n > 0 && typeof v.color === "string") v.color = PALETTE[(PALETTE.indexOf(v.color as string) + n) % PALETTE.length];
  // Second and third EMA / SMA default to the common lengths.
  if (type === "ema") v.length = [21, 50, 200, 9][n % 4];
  if (type === "sma") v.length = [50, 200, 20, 100][n % 4];
  return { uid: `${type}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, type, v, state: "on" };
}

export const STUDIES_KEY = "mako:chart:studies:v1";

/** Saved studies, dropping unknown types and invalid values. */
export function loadStudies(raw: string | null): Study[] {
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return [];
    const out: Study[] = [];
    for (const x of arr.slice(0, 30)) {
      const def = STUDY_BY_TYPE.get(x?.type);
      if (!def || typeof x.uid !== "string") continue;
      out.push({ uid: x.uid, type: def.type, v: mergeValues(def.defaults, def.fields, x.v), state: x.state === "hidden" ? "hidden" : "on" });
    }
    return out;
  } catch { return []; }
}

export type { FieldValue };
