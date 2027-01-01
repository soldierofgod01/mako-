// Per-indicator settings for the Terminal chart (v2, Dec 2026).
// Each indicator declares typed fields (select / number / toggle / colour / width / line
// style) on an Inputs or Style tab. Saved values are validated field by field, so a bad
// or stale value falls back to its default instead of breaking the chart.
import type { ChartInterval } from "@/lib/hooks/use-orderflow";
import type { IndicatorId } from "./orderflow-chart";
import { WALL_SCOPES } from "@/lib/vol/options";

export type FieldType = "select" | "number" | "toggle" | "color" | "width" | "line";
export type FieldValue = string | number | boolean;
export type Values = Record<string, FieldValue>;
export interface SettingField {
  key: string;
  label: string;
  type: FieldType;
  /** Inputs (what's calculated) or Style (how it looks). Default inputs. */
  tab?: "inputs" | "style";
  /** Heading the field sits under inside its tab. */
  section?: string;
  options?: { v: string | number; label: string; sub?: string }[];
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  hint?: string;
  /** Colour fields that can follow the chart theme: which candle colour "auto" means. */
  auto?: "up" | "down";
  /** Only shown (and only matters) when this returns true. */
  when?: (v: Values) => boolean;
}
export type LineKind = "solid" | "dashed" | "dotted";

export interface ChartSettings {
  /** Saved-format revision (see loadSettings). */
  rev: number;
  volume: { height: number; up: string; down: string };
  vwap: { anchor: "day" | "week" | "month"; src: "hlc3" | "close" | "hl2" | "ohlc4"; band1: boolean; mult1: number; band2: boolean; mult2: number; fill: boolean; color: string; width: number };
  vpvr: { rows: number; va: number; display: "split" | "total" | "delta"; width: number; side: "right" | "left"; lines: boolean; up: string; down: string };
  profile: { rows: number; va: number; display: "split" | "total" | "delta"; width: number; side: "right" | "left"; lines: boolean; up: string; down: string };
  delta: { shade: boolean; up: string; down: string };
  cvd: { reset: "never" | "daily" | "window"; window: number; plot: "line" | "candles"; shade: boolean; color: string; width: number };
  oi: { plot: "candles" | "line"; up: string; down: string; color: string };
  funding: { unit: "1h" | "8h" | "24h" | "apr"; up: string; down: string };
  regimes: { window: number };
  absorption: { strength: "normal" | "strict" };
  barstats: { cvd: "day" | "continuous" };
  bubbles: { min: number };
  rv: { length: number; color: string; width: number };
  dvol: { color: string; width: number };
  gex: { count: number; range: number; color: string };
  optlvl: { scope: "30d" | "near" | "all"; walls: boolean; d1: boolean; w1: boolean; m1: boolean; fill: boolean; pain: boolean; axis: boolean; callColor: string; putColor: string; moveColor: string; painColor: string };
  liqs: { count: number; range: number; width: number; side: "auto" | "right" | "left"; minShare: number; longColor: string; shortColor: string };
  heatmap: { upper: number; lower: number; dim: number; scope: "view" | "recent"; tone: "ice" | "bookmap" | "two"; magnifier: boolean; steady: boolean };
  liqheat: { upper: number; lower: number; dim: number; magnifier: boolean };
  /** Timeframes (ms) an indicator shows on; missing = all. Keyed by indicator id or study uid. */
  showOn: Record<string, number[] | undefined>;
}

export const SETTINGS_REV = 5;
export const DEFAULT_SETTINGS: ChartSettings = {
  rev: SETTINGS_REV,
  volume: { height: 18, up: "#1FB88047", down: "#EF444447" },
  vwap: { anchor: "day", src: "hlc3", band1: true, mult1: 1, band2: false, mult2: 2, fill: true, color: "#8CC4F5", width: 2 },
  vpvr: { rows: 80, va: 70, display: "split", width: 22, side: "right", lines: true, up: "auto", down: "auto" },
  profile: { rows: 48, va: 70, display: "split", width: 22, side: "right", lines: true, up: "auto", down: "auto" },
  delta: { shade: true, up: "auto", down: "auto" },
  cvd: { reset: "never", window: 200, plot: "line", shade: true, color: "#EDEDEF", width: 2 },
  oi: { plot: "candles", up: "auto", down: "auto", color: "#EDEDEF" },
  funding: { unit: "1h", up: "auto", down: "auto" },
  regimes: { window: 24 },
  absorption: { strength: "normal" },
  barstats: { cvd: "day" },
  bubbles: { min: 0 },
  rv: { length: 30, color: "#38BDF8", width: 1 },
  dvol: { color: "#A78BFA", width: 2 },
  gex: { count: 4, range: 10, color: "#A78BFA" },
  optlvl: { scope: "30d", walls: true, d1: true, w1: false, m1: false, fill: true, pain: false, axis: true, callColor: "#2BD4D9", putColor: "#F0643C", moveColor: "#B26BFF", painColor: "#9B9BA0" },
  liqs: { count: 6, range: 10, width: 18, side: "auto", minShare: 10, longColor: "#F59E0B", shortColor: "#60A5FA" },
  heatmap: { upper: 99.5, lower: 94, dim: 0, scope: "view", tone: "ice", magnifier: true, steady: true },
  liqheat: { upper: 99, lower: 70, dim: 0, magnifier: true },
  showOn: {},
};

export const SETTINGS_KEY = "mako:chart:settings:v2";
export const SETTINGS_KEY_V1 = "mako:chart:settings:v1";

const style = (f: Omit<SettingField, "tab">): SettingField => ({ ...f, tab: "style" });
const color = (key: string, label: string, section?: string): SettingField => style({ key, label, type: "color", section });
/** A colour that follows the chart theme until the user picks one. */
const themed = (key: "up" | "down", label: string): SettingField => ({ ...color(key, label, "Colours"), auto: key });

const SRC_OPTS = [
  { v: "hlc3", label: "Typical (H+L+C)/3", sub: "The standard VWAP price" },
  { v: "close", label: "Close" },
  { v: "hl2", label: "Median (H+L)/2" },
  { v: "ohlc4", label: "Average (O+H+L+C)/4" },
];
const PROFILE_FIELDS = (rowsDefaultMax: number): SettingField[] => [
  { key: "rows", label: "Rows", type: "number", min: 10, max: rowsDefaultMax, step: 1, section: "Calculation", hint: "How many price rows the profile is split into" },
  { key: "va", label: "Value area", type: "number", min: 50, max: 95, step: 1, suffix: "%", section: "Calculation", hint: "Share of volume inside VAH–VAL" },
  { key: "lines", label: "POC / VAH / VAL lines", type: "toggle", section: "Levels" },
  style({ key: "display", label: "Display", type: "select", section: "Rows", options: [
    { v: "split", label: "Buy / sell", sub: "Each row split into buying and selling" },
    { v: "total", label: "Total", sub: "One bar per row, all volume" },
    { v: "delta", label: "Delta", sub: "Buying minus selling, coloured by the winner" },
  ] }),
  style({ key: "width", label: "Width", type: "number", min: 5, max: 50, step: 1, suffix: "%", section: "Rows", hint: "Longest row as a share of the chart width" }),
  style({ key: "side", label: "Side", type: "select", section: "Rows", options: [{ v: "right", label: "Right" }, { v: "left", label: "Left" }] }),
  themed("up", "Buy"),
  themed("down", "Sell"),
];

export const SETTING_FIELDS: Partial<Record<IndicatorId, SettingField[]>> = {
  // Bookmap-style colour cut-offs: sizes above the upper percentile are white,
  // below the lower one aren't drawn. Percentiles are of what's on screen.
  heatmap: [
    { key: "upper", label: "Upper cut-off", type: "number", min: 80, max: 99.9, step: 0.5, suffix: "th pct", hint: "Resting size above this percentile shows white" },
    { key: "lower", label: "Lower cut-off", type: "number", min: 0, max: 98, step: 1, suffix: "th pct", hint: "Size below this isn't drawn. 94 shows walls only, 50 shows most of the book" },
    { key: "steady", label: "Steady", type: "toggle", hint: "On 1m and 3m, fades size that flashes for a single frame so lasting walls stand out" },
    { key: "magnifier", label: "Magnifier on hover", type: "toggle", hint: "A grid of the sizes around the cursor: 3 moments × 7 price rows" },
    { key: "scope", label: "Contrast from", type: "select", options: [{ v: "view", label: "What's on screen", sub: "Re-scales as you pan and zoom (Bookmap's default)" }, { v: "recent", label: "Last 5 minutes", sub: "Steady colours; old walls can saturate" }] },
    style({ key: "tone", label: "Colours", type: "select", section: "Look", options: [{ v: "ice", label: "Ice", sub: "Dark blue to white, white for the biggest" }, { v: "bookmap", label: "Bookmap", sub: "Black → blue → yellow → red, white for the biggest" }, { v: "two", label: "Two-tone", sub: "Bids teal, asks rose" }] }),
    style({ key: "dim", label: "Dimming", type: "number", min: 0, max: 80, step: 5, suffix: "%", section: "Look", hint: "Darkens the heatmap so candles stand out" }),
  ],
  liqheat: [
    { key: "upper", label: "Upper cut-off", type: "number", min: 80, max: 99.9, step: 0.5, suffix: "th pct", hint: "Clusters above this percentile show brightest" },
    { key: "lower", label: "Lower cut-off", type: "number", min: 0, max: 98, step: 1, suffix: "th pct", hint: "Clusters below this aren't drawn" },
    { key: "magnifier", label: "Magnifier on hover", type: "toggle", hint: "A grid of the liquidations around the cursor: 3 frames × 7 price rows" },
    style({ key: "dim", label: "Dimming", type: "number", min: 0, max: 80, step: 5, suffix: "%", section: "Look" }),
  ],
  volume: [
    style({ key: "height", label: "Height", type: "number", min: 6, max: 50, step: 1, suffix: "%", hint: "Share of the price pane" }),
    color("up", "Up bars", "Colours"),
    color("down", "Down bars", "Colours"),
  ],
  vwap: [
    { key: "anchor", label: "Anchor period", type: "select", section: "Calculation", options: [
      { v: "day", label: "Day", sub: "Resets at 00:00 UTC" },
      { v: "week", label: "Week", sub: "Resets Monday 00:00 UTC" },
      { v: "month", label: "Month", sub: "Resets on the 1st, 00:00 UTC" },
    ] },
    { key: "src", label: "Source", type: "select", section: "Calculation", options: SRC_OPTS },
    { key: "band1", label: "Band 1", type: "toggle", section: "Bands" },
    { key: "mult1", label: "Multiplier", type: "number", min: 0.1, max: 5, step: 0.1, suffix: "σ", section: "Bands", when: (v) => !!v.band1 },
    { key: "band2", label: "Band 2", type: "toggle", section: "Bands" },
    { key: "mult2", label: "Multiplier", type: "number", min: 0.1, max: 8, step: 0.1, suffix: "σ", section: "Bands", when: (v) => !!v.band2 },
    color("color", "Line"),
    style({ key: "width", label: "Width", type: "width" }),
    style({ key: "fill", label: "Fill band 1", type: "toggle" }),
  ],
  vpvr: PROFILE_FIELDS(240),
  profile: PROFILE_FIELDS(160),
  delta: [
    style({ key: "shade", label: "Shade by size", type: "toggle", hint: "Big bars solid, small bars faded" }),
    themed("up", "Buying"),
    themed("down", "Selling"),
  ],
  cvd: [
    { key: "reset", label: "Reset", type: "select", section: "Calculation", options: [
      { v: "never", label: "Never", sub: "Accumulates over everything loaded" },
      { v: "daily", label: "Every UTC day", sub: "Session balance, starts at 0 each day" },
      { v: "window", label: "Rolling window", sub: "Only the last N bars count" },
    ] },
    { key: "window", label: "Last N bars", type: "number", min: 10, max: 1000, step: 1, section: "Calculation", when: (v) => v.reset === "window" },
    style({ key: "plot", label: "Plot", type: "select", options: [
      { v: "line", label: "Line", sub: "Read slope and divergences" },
      { v: "candles", label: "Candles", sub: "See how far delta swung inside each bar" },
    ] }),
    style({ key: "shade", label: "Shade momentum", type: "toggle", when: (v) => v.plot === "line", hint: "Fills the gap between CVD and its 21-bar average" }),
    color("color", "Line"),
    style({ key: "width", label: "Width", type: "width", when: (v) => v.plot === "line" }),
  ],
  oi: [
    style({ key: "plot", label: "Plot", type: "select", options: [
      { v: "candles", label: "Candles", sub: "Open, high, low and close of OI in each bar" },
      { v: "line", label: "Line", sub: "OI at each bar's close" },
    ] }),
    themed("up", "Rising"),
    themed("down", "Falling"),
    { ...color("color", "Line", "Colours"), when: (v) => v.plot === "line" },
  ],
  funding: [
    { key: "unit", label: "Show rate as", type: "select", options: [
      { v: "1h", label: "Per hour", sub: "As Hyperliquid charges it" },
      { v: "8h", label: "Per 8 hours", sub: "Comparable with CEX funding" },
      { v: "24h", label: "Per day" },
      { v: "apr", label: "Annualised (APR)", sub: "Compare with a yield or cost of carry" },
    ] },
    themed("up", "Longs pay"),
    themed("down", "Shorts pay"),
  ],
  regimes: [
    { key: "window", label: "Summary window", type: "number", min: 6, max: 200, step: 1, suffix: "bars", hint: "Bars the positioning card sums over" },
  ],
  absorption: [
    { key: "strength", label: "Strong flow means", type: "select", options: [
      { v: "normal", label: "Top 20% of delta", sub: "The tested setting (Nov 2026 study)" },
      { v: "strict", label: "Top 10% of delta", sub: "Fewer, bigger flags" },
    ] },
  ],
  barstats: [
    { key: "cvd", label: "CVD row", type: "select", options: [
      { v: "day", label: "Resets each UTC day" },
      { v: "continuous", label: "Continuous", sub: "Never resets" },
    ] },
  ],
  bubbles: [
    { key: "min", label: "Smallest trade", type: "select", options: [
      { v: 0, label: "Auto", sub: "Scaled to the coin's normal trade size" },
      { v: 50_000, label: "$50K" },
      { v: 100_000, label: "$100K" },
      { v: 250_000, label: "$250K" },
      { v: 500_000, label: "$500K" },
      { v: 1_000_000, label: "$1M" },
    ] },
  ],
  rv: [
    { key: "length", label: "Length", type: "number", min: 5, max: 250, step: 1, suffix: "bars" },
    color("color", "Line"),
    style({ key: "width", label: "Width", type: "width" }),
  ],
  dvol: [
    color("color", "Line"),
    style({ key: "width", label: "Width", type: "width" }),
  ],
  gex: [
    { key: "count", label: "Strikes shown", type: "number", min: 1, max: 12, step: 1 },
    { key: "range", label: "Within", type: "number", min: 2, max: 30, step: 1, suffix: "% of price" },
    color("color", "Lines"),
  ],
  optlvl: [
    { key: "walls", label: "Call & put walls", type: "toggle", section: "Walls", hint: "BTC and ETH only. Other coins' option chains are too thin to trust" },
    { key: "scope", label: "Expiries", type: "select", section: "Walls", when: (v) => !!v.walls, options: WALL_SCOPES.map((o) => ({ v: o.v, label: o.label, sub: o.sub })) },
    { key: "pain", label: "Max pain", type: "toggle", section: "Walls", hint: "Next Friday expiry: the strike where option buyers collect least" },
    { key: "d1", label: "Today", type: "toggle", section: "Expected move (±1σ)", hint: "08:00 → 08:00 UTC (Deribit's daily expiry), fixed at the price when it started" },
    { key: "w1", label: "This week", type: "toggle", section: "Expected move (±1σ)", hint: "Friday 08:00 → Friday 08:00 UTC, fixed at the price when it started" },
    { key: "m1", label: "Next 30 days", type: "toggle", section: "Expected move (±1σ)", hint: "From the current price" },
    { key: "fill", label: "Shade today's range", type: "toggle", section: "Expected move (±1σ)", when: (v) => !!v.d1 },
    { key: "axis", label: "Price-axis labels", type: "toggle", section: "Display" },
    color("callColor", "Call wall", "Colours"),
    color("putColor", "Put wall", "Colours"),
    color("moveColor", "Expected move", "Colours"),
    color("painColor", "Max pain", "Colours"),
  ],
  liqs: [
    { key: "range", label: "Nearest cluster within", type: "number", min: 1, max: 30, step: 1, suffix: "% of price", hint: "How far the legend looks for the next big cluster each side" },
    style({ key: "width", label: "Width", type: "number", min: 5, max: 40, step: 1, suffix: "%", section: "Bars", hint: "Longest bar as a share of the chart width" }),
    style({ key: "side", label: "Side", type: "select", section: "Bars", options: [{ v: "auto", label: "Auto", sub: "Right, or left when a volume profile is on the right" }, { v: "right", label: "Right" }, { v: "left", label: "Left" }] }),
    style({ key: "minShare", label: "Hide rows under", type: "number", min: 0, max: 50, step: 1, suffix: "% of the biggest", section: "Bars", hint: "Keeps clusters apart from noise" }),
    color("longColor", "Mostly longs", "Colours"),
    color("shortColor", "Mostly shorts", "Colours"),
  ],
};

const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|rgba?\([\d\s.,%]+\))$/;

/** One value, checked against its field; undefined if it doesn't fit. */
export function validField(f: SettingField, v: unknown): FieldValue | undefined {
  switch (f.type) {
    case "select": return f.options?.some((o) => o.v === v) ? (v as FieldValue) : undefined;
    case "number": {
      if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
      return Math.min(f.max ?? Infinity, Math.max(f.min ?? -Infinity, v));
    }
    case "toggle": return typeof v === "boolean" ? v : undefined;
    case "color": return typeof v === "string" && ((f.auto && v === "auto") || COLOR_RE.test(v.trim())) ? v : undefined;
    case "width": return typeof v === "number" && v >= 1 && v <= 4 ? v : undefined;
    case "line": return v === "solid" || v === "dashed" || v === "dotted" ? v : undefined;
  }
}

/** Saved values merged over defaults, keeping only fields that validate. */
export function mergeValues(defaults: Values, fields: SettingField[], saved: unknown): Values {
  const out = { ...defaults };
  if (!saved || typeof saved !== "object") return out;
  for (const f of fields) {
    const v = validField(f, (saved as Record<string, unknown>)[f.key]);
    if (v !== undefined) out[f.key] = v;
  }
  return out;
}

/** Load v2 settings, or migrate v1 (pill-only) ones, over the defaults. */
export function loadSettings(raw: string | null, rawV1?: string | null): ChartSettings {
  const out = structuredClone(DEFAULT_SETTINGS) as unknown as Record<string, Values> & { showOn: ChartSettings["showOn"] };
  let saved: Record<string, unknown> | null = null;
  try { saved = raw ? JSON.parse(raw) : null; } catch { saved = null; }
  if (!saved && rawV1) {
    try {
      const v1 = JSON.parse(rawV1) as Record<string, Record<string, unknown>>;
      // v1 stored bands as "off" | "1" | "2" and POC lines as "on" | "off".
      const b = v1?.vwap?.bands;
      saved = { ...v1 };
      if (b != null) saved.vwap = { band1: b !== "off", band2: b === "2" };
      for (const id of ["vpvr", "profile"]) if (v1?.[id]) saved[id] = { ...v1[id], lines: v1[id].lines !== "off" };
    } catch { saved = null; }
  }
  if (!saved) return out as unknown as ChartSettings;
  // Before rev 3 the whole object was saved with fixed green / red, whether or not
  // the user had touched them. Those become "auto" so they follow the theme. Once a
  // save carries rev 3, a green or red the user picks is kept.
  const old = typeof saved.rev !== "number" || saved.rev < 3;
  for (const [id, fields] of Object.entries(SETTING_FIELDS)) {
    if (!fields) continue;
    out[id] = mergeValues(out[id], fields, saved[id]);
    if (!old) continue;
    for (const f of fields) {
      if (f.auto && String(out[id][f.key]).toUpperCase() === (f.auto === "up" ? "#1FB880" : "#EF4444")) out[id][f.key] = "auto";
    }
  }
  // CVD's old default was a 1px line, saved for everyone whether they chose it or not.
  if (old && out.cvd.width === 1) out.cvd.width = DEFAULT_SETTINGS.cvd.width;
  // Rev 4 restyled these. Everyone had the old values saved, so old defaults move to the new ones;
  // anything the user changed stays.
  if (typeof saved.rev !== "number" || saved.rev < 4) {
    const D = DEFAULT_SETTINGS as unknown as Record<string, Values>;
    const move = (id: string, was: Values) => {
      if (Object.entries(was).every(([k, v]) => out[id][k] === v)) for (const k of Object.keys(was)) out[id][k] = D[id][k];
    };
    move("vwap", { color: "#E0B341", width: 1 });
    move("heatmap", { upper: 99, lower: 55, tone: "bookmap" });
    move("liqheat", { upper: 98, lower: 35, dim: 10 });
  }
  // Rev 4 (preview only) made profiles one grey shape by default; the buy/sell split is back.
  if (saved.rev === 4) for (const id of ["vpvr", "profile"]) if (out[id].display === "total") out[id].display = "split";
  const so = saved.showOn;
  if (so && typeof so === "object") {
    for (const [k, v] of Object.entries(so as Record<string, unknown>)) {
      if (Array.isArray(v) && v.every((x) => typeof x === "number")) out.showOn[k] = v as number[];
    }
  }
  return out as unknown as ChartSettings;
}

// ─── Where an indicator can't work ──────────────────────────────

const DAILY_UP: ChartInterval[] = ["1d", "3d", "1w", "1M"];
const MULTI_DAY: ChartInterval[] = ["3d", "1w", "1M"];

/** Why an indicator can't show anything for this coin / timeframe, or null if it can. */
export function unsupportedReason(id: IndicatorId, interval: ChartInterval, coin: string, s?: ChartSettings): string | null {
  if ((id === "delta" || id === "cvd" || id === "absorption" || id === "barstats") && MULTI_DAY.includes(interval))
    return "Needs trade data, which only goes back a few days. Use 1D or lower.";
  if (id === "vwap") {
    const a = s?.vwap.anchor ?? "day";
    if (a === "day" && DAILY_UP.includes(interval)) return "Daily anchor is flat on daily charts. Use 12h or lower, or anchor to the week or month.";
    if (a === "week" && (interval === "1w" || interval === "1M")) return "Weekly anchor needs a timeframe below 1W.";
    if (a === "month" && interval === "1M") return "Monthly anchor needs a timeframe below 1M.";
  }
  if (id === "profile" && DAILY_UP.includes(interval)) return "Covers today only, which is one candle here. Use 12h or lower.";
  if (id === "dvol" && coin !== "BTC" && coin !== "ETH") return "Deribit only publishes DVOL for BTC and ETH.";
  return null;
}

/** Shown on this timeframe per the Visibility tab? */
export function visibleOn(showOn: ChartSettings["showOn"], key: string, ivMs: number) {
  const list = showOn[key];
  return !list || list.includes(ivMs);
}
