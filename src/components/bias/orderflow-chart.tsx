"use client";
import { usePageReady } from "@/lib/boot";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  createChart,
  createSeriesMarkers,
  createTextWatermark,
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  LineType,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  TickMarkType,
  type AutoscaleInfo,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type MouseEventParams,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { CaretDown, CaretUp, Eye, EyeSlash, GearSix, X } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import type { FieldValue, Values } from "./chart-settings";
import { absorptionMarks, heikinAshi, volumeProfile, vwapSeries, type VolumeProfile } from "@/lib/bias/chart-math";
import { fmtUsd } from "@/lib/bias/engine";
import { buildFootprint, framesPerCandle, niceStep, type HeatFrame } from "@/lib/bias/footprint";
import type { LiqLevel } from "@/lib/cohorts/cohorts";
import type { VolState } from "@/lib/vol/use-vol";
import { rollingRv } from "@/lib/vol/options";
import { barEnd, CHART_INTERVALS, type ChartInterval, type OrderflowState, type useOrderflow } from "@/lib/hooks/use-orderflow";
import { AbsorptionBoxLayer, BandLayer, BarStatsLayer, BubbleLayer, CountdownLayer, FootprintLayer, HeatmapLayer, LiqHeatLayer, LiqMapLayer, OptLevelsLayer, ProfileLayer, RibbonLayer, type MagGrid, type OptBox, type OptLine } from "./primitives";
import { fmtExpiry, fmtPct, levelsView, pctFrom } from "@/lib/vol/levels";
import { dropTraded, nearestClusters } from "@/lib/liqmap/liqmap";
import type { LiqHeatResponse, LiqMapResponse } from "@/lib/liqmap/use-liqmap";
import { oiRegime, REGIME_STYLE, useFundingHistory, useOiHistory } from "@/lib/flow/use-positioning";
import { cn } from "@/lib/utils";
import { DEFAULT_SETTINGS, SETTING_FIELDS, unsupportedReason, visibleOn, type ChartSettings, type LineKind } from "./chart-settings";
import { css, STUDY_BY_TYPE, withAlpha, type Study, type StudyOut } from "./studies";
import { IndicatorSettingsPanel, type SettingsTarget } from "./indicator-settings";
import { DrawingController, type DrawUiState } from "./drawings";
import { DrawTextEditor, DrawToolbar } from "./draw-toolbar";
import { DrawSelectionBar } from "./draw-settings";
import type { SnapApi } from "./chart-snapshot";
import { usePrefs, type ChartLook } from "@/lib/prefs/prefs";
import { autoColor, themePair, type ThemePair } from "./theme-colors";

// ════════════════════════════════════════════════════════════════
// Mako chart — TradingView-standard presentation.
//   • Clean default: candles + volume. Volume and everything else are
//     indicators from one menu, listed in the legend with hide / remove.
//     The legend's indicator list can be collapsed (remembered).
//   • Legend top-left: symbol line, live/hover OHLC, one row per indicator.
//   • Values live on the price axis as pills, not as text across candles.
// ════════════════════════════════════════════════════════════════

const UP = "#1FB880";
const DOWN = "#EF4444";
const AXIS_TEXT = "#A6A6AD";
const FONT = "Inter, -apple-system, BlinkMacSystemFont, sans-serif";
/** Default gap between bars (px). */
const BAR_SPACING = 9;

// ─── Chart type & price scale (toolbar) ─────────────────────────
export type ChartType = "candles" | "hollow" | "heikin" | "bars" | "line" | "area";
export const CHART_TYPES: { id: ChartType; label: string }[] = [
  { id: "candles", label: "Candles" },
  { id: "hollow", label: "Hollow candles" },
  { id: "heikin", label: "Heikin Ashi" },
  { id: "bars", label: "Bars" },
  { id: "line", label: "Line" },
  { id: "area", label: "Area" },
];
export type ScaleMode = "normal" | "log" | "pct";
/** One-shot view commands from the toolbar; bump n to fire again. */
export interface ViewCmd { n: number; kind: "fit" | "reset" }
const LINE_COLOR = "#EDEDEF";
const CLEAR = "rgba(0,0,0,0)";
/** Candle series styling per chart type. Line / area / bars draw on their own series,
 *  so the candle series stays as an invisible anchor (legend, layers, markers, price lines). */
/** Last-price label / line visibility from Settings → Chart. */
const lastPriceVis = (l: Pick<ChartLook, "lastPrice">) => ({ lastValueVisible: l.lastPrice === "label" || l.lastPrice === "both", priceLineVisible: l.lastPrice === "line" || l.lastPrice === "both" });
function candleStyle(type: ChartType, footprint: boolean, look: Pick<ChartLook, "up" | "down" | "lastPrice">) {
  const U = look.up, D = look.down, { lastValueVisible: lv, priceLineVisible: pl } = lastPriceVis(look);
  if (footprint) return { upColor: `${U}1A`, downColor: `${D}1A`, borderUpColor: `${U}59`, borderDownColor: `${D}59`, wickUpColor: U, wickDownColor: D, lastValueVisible: lv, priceLineVisible: pl };
  if (type === "bars" || type === "line" || type === "area")
    return { upColor: CLEAR, downColor: CLEAR, borderUpColor: CLEAR, borderDownColor: CLEAR, wickUpColor: CLEAR, wickDownColor: CLEAR, lastValueVisible: false, priceLineVisible: false };
  if (type === "hollow") return { upColor: CLEAR, downColor: D, borderUpColor: U, borderDownColor: D, wickUpColor: U, wickDownColor: D, lastValueVisible: lv, priceLineVisible: pl };
  return { upColor: U, downColor: D, borderUpColor: U, borderDownColor: D, wickUpColor: U, wickDownColor: D, lastValueVisible: lv, priceLineVisible: pl };
}

/** Chart-wide options that follow Settings → Chart. */
const CROSS_STYLE = { dashed: LineStyle.Dashed, dotted: LineStyle.SparseDotted, solid: LineStyle.Solid } as const;
function lookOptions(look: ChartLook) {
  const cross = { color: "rgba(237,237,239,0.35)", width: 1 as const, style: CROSS_STYLE[look.crosshair], labelBackgroundColor: "#26262B" };
  return {
    layout: { background: { type: ColorType.Solid, color: look.bg === "card" ? "transparent" : look.bg }, fontSize: look.textSize },
    // Full grid is a touch stronger than the default rows-only grid so the choice is visible.
    grid: { vertLines: { visible: look.grid === "both", color: "rgba(255,255,255,0.05)" }, horzLines: { visible: look.grid !== "none", color: look.grid === "both" ? "rgba(255,255,255,0.05)" : "rgba(255,255,255,0.035)" } },
    crosshair: { mode: look.magnet ? CrosshairMode.MagnetOHLC : CrosshairMode.Normal, vertLine: cross, horzLine: cross },
  };
}
type Fmt = (...a: never[]) => string;
const tzOpt = (tz: string): { timeZone?: string } => (tz && tz !== "local" ? { timeZone: tz } : {});

export type IndicatorId = "volume" | "vwap" | "vpvr" | "profile" | "heatmap" | "footprint" | "bubbles" | "liqs" | "liqheat" | "delta" | "cvd" | "dvol" | "rv" | "gex" | "optlvl" | "oi" | "regimes" | "funding" | "absorption" | "barstats";
export type IndicatorState = "off" | "on" | "hidden";
export type Indicators = Record<IndicatorId, IndicatorState>;

const ALL_INDICATORS: { id: IndicatorId; label: string; desc: string }[] = [
  { id: "volume", label: "Volume", desc: "Traded volume per candle, in USD" },
  { id: "vwap", label: "VWAP", desc: "Volume-weighted average price from the start of each day (or week / month), with σ bands" },
  { id: "vpvr", label: "Volume profile", desc: "Visible range · POC and value area" },
  { id: "profile", label: "Session volume profile", desc: "Today (UTC) · POC and value area" },
  { id: "heatmap", label: "Order book heatmap", desc: "Resting liquidity over time · history for the top 50 coins" },
  { id: "footprint", label: "Footprint", desc: "Buy × sell volume per price inside each candle" },
  { id: "bubbles", label: "Large trades", desc: "Big market orders as bubbles · since the tab opened" },
  { id: "liqs", label: "Liquidation map", desc: "Where ~10k tracked wallets get force-closed" },
  { id: "liqheat", label: "Liquidation heatmap", desc: "The liquidation map over time · last 7 days" },
  { id: "delta", label: "Delta", desc: "Net aggressive buying minus selling per candle" },
  { id: "cvd", label: "CVD", desc: "Cumulative volume delta" },
  { id: "dvol", label: "DVOL", desc: "Deribit 30-day implied vol · BTC and ETH" },
  { id: "rv", label: "Realised vol", desc: "Rolling realised vol, annualised" },
  { id: "optlvl", label: "Options levels", desc: "Call & put walls and the ±1σ move options price for today, this week, this month" },
  { id: "gex", label: "Gamma strikes", desc: "Option strikes with the most gamma near price" },
  { id: "oi", label: "Open interest", desc: "OI candles per bar · 7 days" },
  { id: "regimes", label: "Positioning regimes", desc: "Who moved OI: new longs, new shorts, covering, closing" },
  { id: "funding", label: "Funding", desc: "Hourly funding rate · 30 days" },
  { id: "absorption", label: "Absorption", desc: "Heavy one-sided flow that failed to move price" },
  { id: "barstats", label: "Bar statistics", desc: "Volume, delta, delta % and CVD under each candle" },
];

// Parked Nov 2026: browser-only tape/book made these far weaker than dedicated
// order-flow terminals (MMT). Code and layers are kept so they can return,
// e.g. Large trades bubbles once prints are served from stored history.
export const PARKED_INDICATORS: IndicatorId[] = ["footprint"];
export const INDICATORS = ALL_INDICATORS.filter((i) => !PARKED_INDICATORS.includes(i.id));

export const DEFAULT_INDICATORS: Indicators = {
  volume: "on", vwap: "off", vpvr: "off", profile: "off", heatmap: "off", footprint: "off", bubbles: "off", liqs: "off", liqheat: "off", delta: "off", cvd: "off", dvol: "off", rv: "off", gex: "off", optlvl: "off", oi: "off", regimes: "off", funding: "off", absorption: "off", barstats: "off",
};

const on = (s: IndicatorState) => s === "on";

/** Legend swatch per indicator — matches what's drawn. */
const split = (up: string, down: string) => `linear-gradient(90deg, ${up} 50%, ${down} 50%)`;
function swatchFor(id: IndicatorId, s: ChartSettings, look: ThemePair): string | undefined {
  const pair = themePair(look);
  const both = (v: { up: string; down: string }) => split(css(autoColor(v.up, "up", pair)), css(autoColor(v.down, "down", pair)));
  switch (id) {
    case "volume": return split(css(s.volume.up === DEFAULT_SETTINGS.volume.up ? `${look.up}99` : s.volume.up), css(s.volume.down === DEFAULT_SETTINGS.volume.down ? `${look.down}99` : s.volume.down));
    case "vpvr": return s.vpvr.display === "total" ? "#9FA3AD" : both(s.vpvr);
    case "profile": return s.profile.display === "total" ? "#9FA3AD" : both(s.profile);
    case "delta": return both(s.delta);
    case "oi": return both(s.oi);
    case "funding": return both(s.funding);
    case "vwap": return css(s.vwap.color);
    case "liqs": return split(css(s.liqs.longColor), css(s.liqs.shortColor));
    case "optlvl": return `linear-gradient(90deg, ${css(s.optlvl.callColor)} 33%, ${css(s.optlvl.moveColor)} 33% 66%, ${css(s.optlvl.putColor)} 66%)`;
    case "gex": return css(s.gex.color);
    case "dvol": return css(s.dvol.color);
    case "cvd": return css(s.cvd.color);
    case "rv": return css(s.rv.color);
    case "regimes": return "linear-gradient(90deg, #1FB880 25%, #EF4444 25% 50%, #38BDF8 50% 75%, #F59E0B 75%)";
    case "absorption": return split("#38BDF8", "#F59E0B");
    case "barstats": return "#9B9BA0";
    case "bubbles": return split(pair.up, pair.down);
    default: return undefined;
  }
}

/** Hyperliquid prices carry at most 5 significant figures, so BTC trades in whole
 *  dollars (60,367) and a $0.012345 coin in 6 decimals. Show exactly that many. */
export function precisionFor(px: number) {
  if (!(px > 0)) return 2;
  const intDigits = Math.floor(Math.log10(px)) + 1;
  return Math.min(8, Math.max(0, 5 - intDigits));
}
const ts = (ms: number) => Math.floor(ms / 1000) as UTCTimestamp;

/** Funding display units: HL charges hourly; data is stored as %/h. */
const FUND_UNITS = {
  "1h": { mult: 1, dp: 4, suffix: "/h" },
  "8h": { mult: 8, dp: 4, suffix: "/8h" },
  "24h": { mult: 24, dp: 3, suffix: "/day" },
  apr: { mult: 24 * 365, dp: 1, suffix: " APR" },
} as const;

/** "r,g,b" of a picker colour, for layers that add their own opacity. */
function rgbOf(c: string) {
  const m = /rgba?\(([^,]+),([^,]+),([^,)]+)/.exec(css(c));
  return m ? `${m[1].trim()},${m[2].trim()},${m[3].trim()}` : "237,237,239";
}
/** Is a #rrggbb colour too light for white text? */
const isLight = (hex: string) => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  return !!m && (0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16)) / 255 > 0.72;
};
const LINE_STYLE: Record<LineKind, LineStyle> = { solid: LineStyle.Solid, dashed: LineStyle.Dashed, dotted: LineStyle.Dotted };

interface StudyEntry {
  own: boolean;
  lines: Map<string, ISeriesApi<"Line">>;
  hist: ISeriesApi<"Histogram"> | null;
  band: BandLayer | null;
  bandHost: ISeriesApi<SeriesType> | null;
  levels: IPriceLine[];
  levelsKey: string;
  dataKey: string;
  /** First series of the study (its pane / legend anchor). */
  first: () => ISeriesApi<SeriesType> | null;
}

interface Props {
  of: OrderflowState & Pick<ReturnType<typeof useOrderflow>, "live">;
  coin: string;
  interval: ChartInterval;
  indicators: Indicators;
  setIndicators: (f: (i: Indicators) => Indicators) => void;
  liqLevels: LiqLevel[];
  /** Liquidation map from the wallet recorder (~10k wallets). Falls back to liqLevels lines when null. */
  liqMap?: LiqMapResponse | null;
  /** Liquidation map history (heatmap behind the candles). */
  liqHeat?: LiqHeatResponse | null;
  /** Recorded order-book heatmap frames (before the live session). */
  bookHeat?: HeatFrame[] | null;
  vol?: VolState;
  chartType?: ChartType;
  scaleMode?: ScaleMode;
  viewCmd?: ViewCmd;
  /** Called when the view nears the oldest loaded candle. */
  onNeedOlder?: () => void;
  settings: ChartSettings;
  setSettings: (f: (s: ChartSettings) => ChartSettings) => void;
  /** Standard TA studies (multi-instance). */
  studies: Study[];
  setStudies: (f: (s: Study[]) => Study[]) => void;
  /** Filled with a function that renders a shareable snapshot of the chart. */
  snapRef?: React.MutableRefObject<Pick<SnapApi, "chart" | "shot" | "prepare"> | null>;
}

interface Hover {
  o: number; h: number; l: number; c: number; v?: number; t: number;
}

export function OrderflowChart({ of, coin, interval, indicators: rawIndicators, setIndicators, liqLevels, liqMap, liqHeat, bookHeat, vol, chartType = "candles", scaleMode = "normal", viewCmd, onNeedOlder, settings, setSettings, studies, setStudies, snapRef }: Props) {
  // An indicator that can't work on this coin / timeframe stays listed (with the reason)
  // but draws nothing: treat it as off for drawing.
  const indicators = useMemo(() => {
    const out = { ...rawIndicators };
    const ivMs = CHART_INTERVALS[interval];
    for (const id of Object.keys(out) as IndicatorId[])
      if (out[id] === "on" && (unsupportedReason(id, interval, coin, settings) || !visibleOn(settings.showOn, id, ivMs))) out[id] = "hidden";
    return out;
  }, [rawIndicators, interval, coin, settings]);
  const look = usePrefs((s) => s.look);
  const lookRef = useRef(look);
  lookRef.current = look;
  const baseFmtRef = useRef<{ tick?: Fmt; time?: Fmt }>({});
  const wrapRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const altRef = useRef<ISeriesApi<"Bar"> | ISeriesApi<"Line"> | ISeriesApi<"Area"> | null>(null);
  const countdownRef = useRef<CountdownLayer | null>(null);
  const drawRef = useRef<DrawingController | null>(null);
  const [drawUi, setDrawUi] = useState<DrawUiState>({ tool: "cursor", magnet: false, locked: false, hidden: false, selected: null, count: 0, editing: null, keepDrawing: false, iv: 60_000, settingsFor: null });
  const intervalRef = useRef<ChartInterval>(interval);
  intervalRef.current = interval;
  /** Coin / timeframe of the candles currently drawn (set when data is replaced). */
  const drawnRef = useRef<{ coin: string; iv: ChartInterval; last: number } | null>(null);
  /** Last visible time range, with the coin / timeframe it was on ("keep time range"). */
  const rangeRef = useRef<{ coin: string; iv: ChartInterval; from: number; to: number } | null>(null);
  const typeRef = useRef<ChartType>(chartType);
  typeRef.current = chartType;
  const needOlderRef = useRef(onNeedOlder);
  needOlderRef.current = onNeedOlder;
  const [awayFromLive, setAwayFromLive] = useState(false);
  const vwapRef = useRef<ISeriesApi<"Line"> | null>(null);
  const vwapBandRefs = useRef<ISeriesApi<"Line">[]>([]);
  const bandRef = useRef<BandLayer | null>(null);
  const deltaRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const cvdRef = useRef<ISeriesApi<"Line"> | null>(null);
  const cvdCandleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const oiLine2Ref = useRef<ISeriesApi<"Line"> | null>(null);
  /** Series per study uid. own = drawn in a pane of its own. */
  const studyRefs = useRef(new Map<string, StudyEntry>());
  const dvolRef = useRef<ISeriesApi<"Line"> | null>(null);
  const rvRef = useRef<ISeriesApi<"Line"> | null>(null);
  const gexLinesRef = useRef<IPriceLine[]>([]);
  const oiLineRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const regRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const regMarkRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const absPaneRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const absBoxRef = useRef<AbsorptionBoxLayer | null>(null);
  const ribbonRef = useRef<RibbonLayer | null>(null);
  const legendRef = useRef<HTMLDivElement>(null);
  const fundRef = useRef<ISeriesApi<"Baseline"> | null>(null);
  const statsSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const statsLayerRef = useRef<BarStatsLayer | null>(null);
  const absMarkRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const gexKeyRef = useRef("");
  const optLayerRef = useRef<OptLevelsLayer | null>(null);
  const optAxisRef = useRef<IPriceLine[]>([]);
  const optKeyRef = useRef("");
  const hlRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const heatRef = useRef<HeatmapLayer | null>(null);
  const fpRef = useRef<FootprintLayer | null>(null);
  const bubbleRef = useRef<BubbleLayer | null>(null);
  const profRef = useRef<ProfileLayer | null>(null);
  const liqMapRef = useRef<LiqMapLayer | null>(null);
  const liqHeatRef = useRef<LiqHeatLayer | null>(null);
  const [mag, setMag] = useState<{ x: number; y: number; kind: "liq" | "book"; grid: MagGrid } | null>(null);
  const magOptsRef = useRef({ liq: false, book: false });
  const linesRef = useRef<IPriceLine[]>([]);
  const dataKeyRef = useRef("");
  const linesKeyRef = useRef("");
  const precRef = useRef(-1);
  const fpWasOn = useRef<boolean | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  // Legend indicator list: open by default, remembered across reloads / coin switches.
  const [legendOpen, setLegendOpen] = useState(true);
  useEffect(() => {
    try { if (localStorage.getItem("mako:chart:legend:open") === "0") setLegendOpen(false); } catch { /* ignore */ }
  }, []);
  const setLegend = (open: boolean) => {
    setLegendOpen(open);
    try { localStorage.setItem("mako:chart:legend:open", open ? "1" : "0"); } catch { /* ignore */ }
  };
  const [hoverT, setHoverT] = useState<number | null>(null);
  // Settings panel (docked, top right): an indicator id or a study uid.
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  const openSettings = (key: string) => setSettingsFor((cur) => (cur === key ? null : key));
  /** Double-click on the chart (set every render so it sees current series + settings). */
  const dblRef = useRef<(p: MouseEventParams<Time>) => void>(() => {});
  const [paneTops, setPaneTops] = useState<Record<string, number | null>>({});

  const chart = of.chart && of.chart.interval === interval && of.chart.coin === coin ? of.chart : null;
  const showDelta = on(indicators.delta), showCvd = on(indicators.cvd);
  const showVolPane = on(indicators.dvol) || on(indicators.rv);

  // Visible logical range (whole bars), for the visible-range volume profile.
  const [vis, setVis] = useState<{ a: number; b: number } | null>(null);
  const flowMap = useMemo(
    () => new Map((chart?.delta ?? []).filter((d) => d.buy + d.sell > 0).map((d) => [d.t, { buy: d.buy, sell: d.sell }])),
    [chart?.delta]
  );
  const vpvr: VolumeProfile | null = useMemo(() => {
    if (!chart || !on(indicators.vpvr)) return null;
    const k = chart.candles;
    const a = Math.max(0, vis?.a ?? k.length - 120);
    const b = Math.min(k.length - 1, vis?.b ?? k.length - 1);
    return b - a >= 4 ? volumeProfile(k.slice(a, b + 1), settings.vpvr.rows, flowMap, { va: settings.vpvr.va / 100 }) : null;
  }, [chart, vis, flowMap, indicators.vpvr, settings.vpvr.rows, settings.vpvr.va]);

  const profile: VolumeProfile | null = useMemo(
    () => (chart ? volumeProfile(chart.profile, settings.profile.rows, undefined, { va: settings.profile.va / 100 }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chart?.profile, settings.profile.rows, settings.profile.va]
  );

  // ── Create once ──
  useEffect(() => {
    if (!wrapRef.current) return;
    const c = createChart(wrapRef.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" }, // canvas shows through (depth pass); Settings → Chart can set a solid colour
        textColor: AXIS_TEXT,
        fontFamily: FONT,
        fontSize: 12,
        attributionLogo: false,
        panes: { separatorColor: "rgba(255,255,255,0.08)", separatorHoverColor: "rgba(255,255,255,0.15)", enableResize: true },
      },
      grid: { vertLines: { visible: false }, horzLines: { visible: true, color: "rgba(255,255,255,0.035)" } },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "rgba(237,237,239,0.35)", width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#26262B" },
        horzLine: { color: "rgba(237,237,239,0.35)", width: 1, style: LineStyle.Dashed, labelBackgroundColor: "#26262B" },
      },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.15, bottom: 0.08 } }, // room for the legend
      // Momentum after a drag (the library ships it off for mouse).
      kineticScroll: { mouse: true, touch: true },
      // Wheel zoom is ours (eased, see below); horizontal wheel / trackpad still pans via the library.
      handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true, axisDoubleClickReset: true },
      timeScale: {
        borderVisible: false,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: lookRef.current.rightMargin,
        barSpacing: BAR_SPACING,
        fixLeftEdge: true, // can't scroll into empty space before the oldest candle HL serves
        // TradingView-style ticks: year / month / day at those boundaries, clock time otherwise.
        tickMarkFormatter: (t: number, type: TickMarkType) => {
          const d = new Date(t * 1000);
          const z = tzOpt(lookRef.current.tz);
          if (type === TickMarkType.Year) return d.toLocaleDateString([], { year: "numeric", ...z });
          if (type === TickMarkType.Month) return d.toLocaleDateString([], { month: "short", ...z });
          if (type === TickMarkType.DayOfMonth) return d.toLocaleDateString([], { day: "numeric", ...z });
          return d.toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit", ...z });
        },
      },
      localization: {
        // Crosshair label: date only on daily-and-up charts.
        timeFormatter: (t: number) =>
          new Date(t * 1000).toLocaleString([], CHART_INTERVALS[intervalRef.current] >= 86_400_000
            ? { weekday: "short", day: "numeric", month: "short", year: "2-digit", ...tzOpt(lookRef.current.tz) }
            : { hour12: false, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", ...tzOpt(lookRef.current.tz) }),
      },
    });
    c.applyOptions(lookOptions(lookRef.current));
    baseFmtRef.current = {
      tick: (c.options().timeScale as { tickMarkFormatter?: Fmt }).tickMarkFormatter,
      time: (c.options().localization as { timeFormatter?: Fmt }).timeFormatter,
    };
    candleRef.current = c.addSeries(CandlestickSeries, {
      ...candleStyle(typeRef.current, false, lookRef.current),
      // Line / area charts scale to their own series (closes), not the hidden wicks.
      autoscaleInfoProvider: (orig: () => AutoscaleInfo | null) => {
        if (typeRef.current === "line" || typeRef.current === "area") return null;
        const r = orig();
        if (!r?.priceRange || !liqHeatRef.current) return r;
        const f = liqHeatRef.current.fitRange(r.priceRange.minValue, r.priceRange.maxValue);
        return { ...r, priceRange: { minValue: f.lo, maxValue: f.hi } };
      },
    });
    countdownRef.current = new CountdownLayer();
    candleRef.current.attachPrimitive(countdownRef.current);
    // Drawings live on the candle series (price pane) and take mouse input on the chart wrapper.
    const dc = new DrawingController();
    dc.onState = setDrawUi;
    dc.theme = themePair(lookRef.current);
    dc.fmt = (p) => { const d = precisionFor(Math.abs(p) || 1); return p.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); };
    candleRef.current.attachPrimitive(dc);
    dc.bind(wrapRef.current);
    drawRef.current = dc;
    volRef.current = c.addSeries(HistogramSeries, {
      priceScaleId: "vol", priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false,
    });
    c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 }, visible: false });
    vwapRef.current = c.addSeries(LineSeries, {
      color: "#E0B341", lineWidth: 1, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false,
      autoscaleInfoProvider: () => null,
    });
    // VWAP ±1σ (dotted) and ±2σ (faint dotted); ±1σ is also filled by BandLayer.
    vwapBandRefs.current = [1, -1, 2, -2].map((m) =>
      c.addSeries(LineSeries, {
        color: Math.abs(m) === 1 ? "rgba(224,179,65,0.45)" : "rgba(224,179,65,0.25)",
        lineWidth: 1, lineStyle: LineStyle.Dotted, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        autoscaleInfoProvider: () => null,
      })
    );

    heatRef.current = new HeatmapLayer();
    fpRef.current = new FootprintLayer();
    bubbleRef.current = new BubbleLayer();
    profRef.current = new ProfileLayer();
    liqMapRef.current = new LiqMapLayer();
    liqHeatRef.current = new LiqHeatLayer();
    bandRef.current = new BandLayer();
    bandRef.current.enabled = false;
    candleRef.current.attachPrimitive(bandRef.current);
    optLayerRef.current = new OptLevelsLayer();
    optLayerRef.current.enabled = false;
    candleRef.current.attachPrimitive(optLayerRef.current);
    for (const l of [liqHeatRef.current, heatRef.current, fpRef.current, bubbleRef.current, profRef.current, liqMapRef.current]) {
      l.enabled = false;
      candleRef.current.attachPrimitive(l);
    }
    // Volume profile drawings fill below the candles. Attached after the heatmaps so they stay above those.
    candleRef.current.attachPrimitive(dc.underlay);
    const studyMap = studyRefs.current;
    hlRef.current = createSeriesMarkers(candleRef.current, []);
    absMarkRef.current = createSeriesMarkers(candleRef.current, []);
    regMarkRef.current = createSeriesMarkers(candleRef.current, []);
    absBoxRef.current = new AbsorptionBoxLayer();
    absBoxRef.current.enabled = false;
    candleRef.current.attachPrimitive(absBoxRef.current);

    // Re-render only when the hovered bar changes, not on every pixel of mouse movement:
    // within one candle the legend values are identical.
    let lastHoverT: number | null = -1;
    const onMove = (p: MouseEventParams<Time>) => {
      const cs = candleRef.current;
      const tMs = cs && p.time ? (p.time as number) * 1000 : null;
      if (tMs === lastHoverT) return;
      lastHoverT = tMs;
      if (!cs || tMs == null) { setHover(null); setHoverT(null); return; }
      const d = p.seriesData.get(cs) as { open: number; high: number; low: number; close: number } | undefined;
      const v = volRef.current ? (p.seriesData.get(volRef.current) as { value: number } | undefined) : undefined;
      setHoverT(tMs);
      setHover(d ? { o: d.open, h: d.high, l: d.low, c: d.close, v: v?.value, t: tMs } : null);
    };
    c.subscribeCrosshairMove(onMove);
    // Liquidation map hover card: track the cursor in the price pane.
    const onLiqMove = (p: MouseEventParams<Time>) => {
      const lm = liqMapRef.current;
      if (!lm?.enabled) return;
      const next = p.point && (p.paneIndex ?? 0) === 0 ? { x: p.point.x, y: p.point.y } : null;
      if (!next && !lm.hover) return;
      lm.hover = next;
      lm.refresh();
    };
    c.subscribeCrosshairMove(onLiqMove);
    // Heatmap magnifier: grid of sizes around the cursor. Liquidation heatmap first (it sits on top),
    // the order-book heatmap otherwise; never while hovering the liquidation map's bars.
    let lastMagKey = "";
    const onMagMove = (p: MouseEventParams<Time>) => {
      const opts = magOptsRef.current;
      let next: { x: number; y: number; kind: "liq" | "book"; grid: MagGrid } | null = null;
      if (p.point && (p.paneIndex ?? 0) === 0) {
        const { x, y } = p.point;
        let w = 0;
        try { w = c.paneSize(0).width; } catch { /* ignore */ }
        const onBars = !!liqMapRef.current?.enabled && !!liqMapRef.current.bandAt(x, y, w);
        if (!onBars) {
          const lg = opts.liq ? liqHeatRef.current?.magnify(x, y) : null;
          const bg = !lg && opts.book ? heatRef.current?.magnify(x, y) : null;
          if (lg && lg.rows.some((r) => r.vals.some((v) => (v ?? 0) > 0))) next = { x, y, kind: "liq", grid: lg };
          else if (bg) next = { x, y, kind: "book", grid: bg };
        }
      }
      const key = next ? `${next.grid.key}:${Math.round(next.x / 8)}:${Math.round(next.y / 8)}` : "";
      if (key === lastMagKey) return;
      lastMagKey = key;
      setMag(next);
    };
    c.subscribeCrosshairMove(onMagMove);
    const onDbl = (p: MouseEventParams<Time>) => dblRef.current(p);
    c.subscribeDblClick(onDbl);
    chartRef.current = c;

    // Where each lower pane starts (for its legend). Panes stack top-down with a 1px separator.
    const ph = setInterval(() => {
      try {
        const panes = c.panes();
        const topOf = (s: { getPane(): { paneIndex(): number } } | null) => {
          if (!s) return null;
          const idx = s.getPane().paneIndex();
          let y = 0;
          for (let i = 0; i < idx; i++) y += panes[i].getHeight() + 1;
          return idx > 0 ? y : null;
        };
        const next: Record<string, number | null> = {
          delta: topOf(deltaRef.current), cvd: topOf(cvdRef.current), vol: topOf(dvolRef.current), oi: topOf(oiLineRef.current),
          regimes: topOf(regRef.current), absorption: topOf(absPaneRef.current),
          funding: topOf(fundRef.current), stats: topOf(statsSeriesRef.current),
        };
        for (const [uid, e] of studyRefs.current) if (e.own) next[uid] = topOf(e.first());
        fitHeaders(c, legendRef.current?.offsetHeight ?? 0);
        const lmq = liqMapRef.current, lh = (legendRef.current?.offsetHeight ?? 0) + 8;
        if (lmq && lmq.quietTop !== lh) { lmq.quietTop = lh; lmq.refresh(); }
        const lw = legendRef.current?.offsetWidth ?? 0;
        for (const l of [heatRef.current, liqHeatRef.current]) {
          if (l && (l.legendBox.w !== lw || l.legendBox.h !== lh)) { l.legendBox = { w: lw, h: lh }; if (l.enabled) l.refresh(); }
        }
        setPaneTops((p) => (Object.keys(p).length === Object.keys(next).length && Object.keys(next).every((k) => p[k] === next[k]) ? p : next));
      } catch { /* ignore */ }
    }, 500);

    const candles = candleRef.current;
    const attached = [
      countdownRef.current, dc, bandRef.current, optLayerRef.current, absBoxRef.current,
      liqHeatRef.current, heatRef.current, fpRef.current, bubbleRef.current, profRef.current, liqMapRef.current,
    ].filter((l) => l != null);
    return () => {
      clearInterval(ph);
      dc.unbind();
      drawRef.current = null;
      c.unsubscribeCrosshairMove(onMove);
      c.unsubscribeCrosshairMove(onLiqMove);
      c.unsubscribeCrosshairMove(onMagMove);
      c.unsubscribeDblClick(onDbl);
      // Removed after the other effects' cleanups (they still touch series / markers / the
      // watermark); removing first made the library repaint a disposed chart ("Object is disposed").
      // Layers come off first: remove() doesn't tell them, so the countdown's 1s timer kept
      // asking a dead chart to repaint, one more timer for every visit to the Terminal.
      setTimeout(() => {
        for (const l of attached) { try { candles.detachPrimitive(l); } catch { /* ignore */ } }
        try { c.remove(); } catch { /* ignore */ }
      }, 0);
      chartRef.current = null;
      candleRef.current = null;
      altRef.current = null;
      countdownRef.current = null;
      deltaRef.current = null;
      cvdRef.current = null;
      cvdCandleRef.current = null;
      ribbonRef.current = null;
      oiLine2Ref.current = null;
      studyMap.clear();
      dvolRef.current = null;
      rvRef.current = null;
      oiLineRef.current = null;
      regRef.current = null;
      regMarkRef.current = null;
      absPaneRef.current = null;
      absBoxRef.current = null;
      fundRef.current = null;
      statsSeriesRef.current = null;
      statsLayerRef.current = null;
      absMarkRef.current = null;
      linesRef.current = [];
      gexLinesRef.current = [];
      gexKeyRef.current = "";
      optLayerRef.current = null;
      optAxisRef.current = [];
      optKeyRef.current = "";
      dataKeyRef.current = "";
      linesKeyRef.current = "";
      precRef.current = -1;
      fpWasOn.current = null;
    };
  }, []);

  // ── Smooth wheel zoom: ease the visible range toward a target, anchored at the cursor ──
  useEffect(() => {
    const el = wrapRef.current;
    const c = chartRef.current;
    if (!el || !c) return;
    let target: { from: number; to: number } | null = null;
    let raf = 0;
    const ZOOM_MS = 240; // time constant-ish: most of the move lands in the first ~120ms
    let lastT = 0;
    let startedAt = 0;
    const stop = () => { target = null; lastT = 0; if (raf) cancelAnimationFrame(raf); raf = 0; };
    const step = (t: number) => {
      raf = 0;
      // Hard cap: if the chart clamps the range (left edge, max zoom) the target may be unreachable.
      if (startedAt && t - startedAt > 700) { stop(); return; }
      const ts_ = c.timeScale();
      const cur = ts_.getVisibleLogicalRange();
      if (!cur || !target) { target = null; return; }
      const dt = lastT ? Math.min(64, t - lastT) : 16;
      lastT = t;
      // Exponential ease-out: frame-rate independent, retargets cleanly mid-animation.
      const k = 1 - Math.exp(-dt / (ZOOM_MS / 4));
      const from = cur.from + (target.from - cur.from) * k;
      const to = cur.to + (target.to - cur.to) * k;
      const done = Math.abs(target.from - from) < 0.02 && Math.abs(target.to - to) < 0.02;
      try { ts_.setVisibleLogicalRange(done ? target : { from, to }); } catch { /* ignore */ }
      if (done) { target = null; lastT = 0; return; }
      raf = requestAnimationFrame(step);
    };
    const onWheel = (e: WheelEvent) => {
      // Horizontal-dominant scrolls are panning: leave them to the chart.
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      if (e.deltaY === 0) return;
      e.preventDefault();
      const ts_ = c.timeScale();
      const base = target ?? ts_.getVisibleLogicalRange();
      if (!base) return;
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const paneW = ts_.width();
      // Anchor: the bar under the cursor (or the right edge when over the price axis).
      const anchorX = Math.min(Math.max(0, x), paneW);
      const span = base.to - base.from;
      const frac = paneW > 0 ? anchorX / paneW : 1;
      const anchor = base.from + frac * span;
      const px = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      // Pinch on a trackpad arrives as ctrl+wheel with small deltas: scale it up.
      const sens = e.ctrlKey ? 0.01 : 0.0018;
      const factor = Math.exp(Math.max(-300, Math.min(300, px)) * sens);
      const nextSpan = Math.max(12, Math.min(4000, span * factor));
      target = { from: anchor - frac * nextSpan, to: anchor - frac * nextSpan + nextSpan };
      startedAt = performance.now();
      if (!raf) { lastT = 0; raf = requestAnimationFrame(step); }
    };
    // Grabbing the chart mid-zoom hands control straight back to the drag.
    const onDown = () => stop();
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("mousedown", onDown, true);
    el.addEventListener("touchstart", onDown, { capture: true, passive: true });
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("mousedown", onDown, true);
      el.removeEventListener("touchstart", onDown, true);
      stop();
    };
  }, []);

  // ── Track the visible bar range (rounded) for the visible-range profile ──
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    let frame = 0;
    const onRange = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const r = c.timeScale().getVisibleLogicalRange();
        if (!r) return;
        const a = Math.floor(r.from), b = Math.ceil(r.to);
        setVis((p) => (p && p.a === a && p.b === b ? p : { a, b }));
        // Near the oldest loaded bar → fetch the page before it (TradingView-style infinite scroll back).
        if (r.from < 40) needOlderRef.current?.();
        const away = c.timeScale().scrollPosition() < -3;
        setAwayFromLive((p) => (p === away ? p : away));
      });
    };
    c.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    onRange();
    return () => {
      if (frame) cancelAnimationFrame(frame);
      try { c.timeScale().unsubscribeVisibleLogicalRangeChange(onRange); } catch { /* ignore */ }
    };
  }, []);

  // Coin switch: the chart is reused (no remount, no blank flash). The old coin stays on
  // screen under "Loading" until the new data arrives, then the view snaps to live.
  const shownCoinRef = useRef<string | null>(null);
  const [hoverReset, setHoverReset] = useState(coin);
  if (hoverReset !== coin) { setHoverReset(coin); setHover(null); setHoverT(null); setSettingsFor(null); }
  useEffect(() => {
    if (!chart || !chart.candles.length) return;
    if (shownCoinRef.current !== null && shownCoinRef.current !== chart.coin) {
      requestAnimationFrame(() => resetView());
    }
    shownCoinRef.current = chart.coin;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart?.coin, chart?.candles.length]);

  usePageReady(!!chart?.candles.length);

  // Each coin has its own drawings.
  useEffect(() => { drawRef.current?.setCoin(coin); }, [coin]);
  // FRVP splits rows by recorded aggressor flow where the recorder has it.
  useEffect(() => { if (drawRef.current) drawRef.current.flow = flowMap.size ? flowMap : undefined; }, [flowMap]);

  // A new timeframe or coin starts with the price axis fitting the candles again
  // (dragging the chart vertically switches auto-fit off; carrying that over leaves
  // a 1D chart squeezed into the 15m price range).
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    for (let i = 0; i < c.panes().length; i++) { try { c.priceScale("right", i).applyOptions({ autoScale: true }); } catch { /* ignore */ } }
  }, [interval, coin]);

  const displayCandles = useMemo(
    () => (!chart ? [] : chartType === "heikin" ? heikinAshi(chart.candles) : chart.candles),
    [chart, chartType]
  );

  // ── Price scale mode (normal / log / percent) on the price pane ──
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    const mode = scaleMode === "log" ? PriceScaleMode.Logarithmic : scaleMode === "pct" ? PriceScaleMode.Percentage : PriceScaleMode.Normal;
    try { c.priceScale("right", 0).applyOptions({ mode, autoScale: true }); } catch { /* ignore */ }
  }, [scaleMode]);

  // ── View commands: fit the price axis, or reset the whole view to live ──
  // Re-fit the legend strips as soon as the list changes (the timer above catches resizes).
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    const f = requestAnimationFrame(() => { try { fitHeaders(c, legendRef.current?.offsetHeight ?? 0); } catch { /* chart gone */ } });
    return () => cancelAnimationFrame(f);
  }, [rawIndicators, studies, legendOpen, interval]);

  const resetView = () => {
    const c = chartRef.current;
    if (!c) return;
    try {
      c.timeScale().applyOptions({ barSpacing: BAR_SPACING });
      c.timeScale().scrollToPosition(rightGap(), false); // jump (not animate) to live, leaving room for a right-side profile
    } catch { /* ignore */ }
    setAwayFromLive(false);
    for (let i = 0; i < c.panes().length; i++) { try { c.priceScale("right", i).applyOptions({ autoScale: true }); } catch { /* ignore */ } }
  };
  useEffect(() => {
    const c = chartRef.current;
    if (!c || !viewCmd || viewCmd.n === 0) return;
    if (viewCmd.kind === "fit") {
      for (let i = 0; i < c.panes().length; i++) { try { c.priceScale("right", i).applyOptions({ autoScale: true }); } catch { /* ignore */ } }
    } else resetView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewCmd?.n]);

  // ── Delta and CVD: a pane each (on one pane the CVD line cut through the delta bars,
  //    and the axis could only fit one of them) ──
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    if (showDelta && !deltaRef.current) {
      deltaRef.current = c.addSeries(HistogramSeries, {
        priceLineVisible: false, lastValueVisible: false,
        priceFormat: { type: "custom", formatter: (v: number) => fmtUsd(v), minMove: 1 },
      }, c.panes().length);
      relayoutPanes(c);
      dataKeyRef.current = "";
    } else if (!showDelta && deltaRef.current) {
      try { c.removeSeries(deltaRef.current); } catch { /* ignore */ }
      deltaRef.current = null;
      relayoutPanes(c);
    }
  }, [showDelta]);
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    if (showCvd && !cvdRef.current) {
      const line = c.addSeries(LineSeries, {
        color: "#EDEDEF", lineWidth: 2, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false,
        priceFormat: { type: "custom", formatter: (v: number) => fmtUsd(v), minMove: 1 },
      }, c.panes().length);
      cvdRef.current = line;
      ribbonRef.current = new RibbonLayer();
      line.attachPrimitive(ribbonRef.current);
      // CVD as candles: each bar opens at the previous running total and closes at the new one.
      cvdCandleRef.current = c.addSeries(CandlestickSeries, {
        priceLineVisible: false, lastValueVisible: true,
        upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN,
        priceFormat: { type: "custom", formatter: (v: number) => fmtUsd(v), minMove: 1 },
      }, line.getPane().paneIndex());
      relayoutPanes(c);
      dataKeyRef.current = "";
    } else if (!showCvd && cvdRef.current) {
      try {
        if (ribbonRef.current) cvdRef.current.detachPrimitive(ribbonRef.current);
        if (cvdCandleRef.current) c.removeSeries(cvdCandleRef.current);
        c.removeSeries(cvdRef.current);
      } catch { /* ignore */ }
      ribbonRef.current = null;
      cvdRef.current = null;
      cvdCandleRef.current = null;
      relayoutPanes(c);
    }
  }, [showCvd]);

  // ── Vol pane (DVOL / realised vol): its own pane at the bottom ──
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    if (showVolPane && !dvolRef.current) {
      const fmt = { type: "custom" as const, formatter: (v: number) => v.toFixed(1), minMove: 0.1 };
      dvolRef.current = c.addSeries(LineSeries, {
        color: "#A78BFA", lineWidth: 2, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false, priceFormat: fmt,
      }, c.panes().length);
      const idx = dvolRef.current.getPane().paneIndex();
      rvRef.current = c.addSeries(LineSeries, {
        color: "#38BDF8", lineWidth: 1, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false, priceFormat: fmt,
      }, idx);
      relayoutPanes(c);
    } else if (!showVolPane && dvolRef.current) {
      try {
        c.removeSeries(dvolRef.current);
        if (rvRef.current) c.removeSeries(rvRef.current);
      } catch { /* ignore */ }
      dvolRef.current = null;
      rvRef.current = null;
      relayoutPanes(c);
    }
  }, [showVolPane]);

  // ── DVOL (step-aligned to the chart's candles) + rolling realised vol ──
  const rvBars = settings.rv.length;
  const rvSeries = useMemo(() => {
    if (!chart?.candles.length) return [];
    const ppy = (365 * 24 * 3600_000) / CHART_INTERVALS[chart.interval];
    return rollingRv(chart.candles, rvBars, ppy);
  }, [chart?.candles, chart?.interval, rvBars]);
  const dvolAligned = useMemo(() => {
    const d = vol?.dvol;
    if (!d?.length || !chart?.candles.length) return [];
    const out: { t: number; v: number }[] = [];
    let j = 0;
    for (const k of chart.candles) {
      while (j + 1 < d.length && d[j + 1].t <= k.t) j++;
      if (d[j].t <= k.t + CHART_INTERVALS[chart.interval]) out.push({ t: k.t, v: d[j].v });
    }
    return out;
  }, [vol?.dvol, chart?.candles, chart?.interval]);
  useEffect(() => {
    try {
      dvolRef.current?.applyOptions({ color: css(settings.dvol.color), lineWidth: settings.dvol.width as 1 });
      rvRef.current?.applyOptions({ color: css(settings.rv.color), lineWidth: settings.rv.width as 1 });
      dvolRef.current?.setData(on(indicators.dvol) ? dvolAligned.map((x) => ({ time: ts(x.t), value: x.v })) : []);
      rvRef.current?.setData(on(indicators.rv) ? rvSeries.map((x) => ({ time: ts(x.t), value: x.v })) : []);
    } catch { /* ignore */ }
  }, [dvolAligned, rvSeries, indicators.dvol, indicators.rv, showVolPane, settings.dvol, settings.rv]);

  // ── Order-flow panes: OI, funding, bar statistics (each its own pane) ──
  const showOi = on(indicators.oi), showFund = on(indicators.funding), showStats = on(indicators.barstats);
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    if (showOi && !oiLineRef.current) {
      // OI candles: open / high / low / close of open interest within each bar.
      oiLineRef.current = c.addSeries(CandlestickSeries, {
        upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN,
        priceLineVisible: false, lastValueVisible: true,
        priceFormat: { type: "custom", formatter: (v: number) => fmtUsd(v).replace("+", ""), minMove: 1 },
      }, c.panes().length);
      try { oiLineRef.current.priceScale().applyOptions({ scaleMargins: { top: 0.15, bottom: 0.12 } }); } catch { /* ignore */ }
      oiLine2Ref.current = c.addSeries(LineSeries, {
        color: "#EDEDEF", lineWidth: 2, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false,
        priceFormat: { type: "custom", formatter: (v: number) => fmtUsd(v).replace("+", ""), minMove: 1 },
      }, oiLineRef.current.getPane().paneIndex());
      relayoutPanes(c);
    } else if (!showOi && oiLineRef.current) {
      try { c.removeSeries(oiLineRef.current); if (oiLine2Ref.current) c.removeSeries(oiLine2Ref.current); } catch { /* ignore */ }
      oiLineRef.current = null;
      oiLine2Ref.current = null;
      relayoutPanes(c);
    }
  }, [showOi]);
  const showReg = on(indicators.regimes), showAbs = on(indicators.absorption);
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    if (showReg && !regRef.current) {
      regRef.current = c.addSeries(HistogramSeries, {
        priceLineVisible: false, lastValueVisible: false,
        priceFormat: { type: "custom", formatter: (v: number) => `${v.toFixed(2)}%`, minMove: 0.01 },
      }, c.panes().length);
      relayoutPanes(c);
    } else if (!showReg && regRef.current) {
      try { c.removeSeries(regRef.current); } catch { /* ignore */ }
      regRef.current = null;
      relayoutPanes(c);
    }
  }, [showReg]);
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    if (showAbs && !absPaneRef.current) {
      absPaneRef.current = c.addSeries(HistogramSeries, {
        priceLineVisible: false, lastValueVisible: false,
        priceFormat: { type: "custom", formatter: (v: number) => fmtUsd(v), minMove: 1 },
      }, c.panes().length);
      relayoutPanes(c);
    } else if (!showAbs && absPaneRef.current) {
      try { c.removeSeries(absPaneRef.current); } catch { /* ignore */ }
      absPaneRef.current = null;
      relayoutPanes(c);
    }
  }, [showAbs]);
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    if (showFund && !fundRef.current) {
      // Stepped area around zero: green above (longs pay), red below (shorts pay).
      fundRef.current = c.addSeries(BaselineSeries, {
        baseValue: { type: "price", price: 0 },
        topLineColor: "rgba(31,184,128,0.9)", topFillColor1: "rgba(31,184,128,0.28)", topFillColor2: "rgba(31,184,128,0.04)",
        bottomLineColor: "rgba(239,68,68,0.9)", bottomFillColor1: "rgba(239,68,68,0.04)", bottomFillColor2: "rgba(239,68,68,0.28)",
        lineWidth: 2, lineType: LineType.Simple, priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false,
        priceFormat: { type: "custom", formatter: (v: number) => `${v.toFixed(4)}%`, minMove: 0.0001 },
      }, c.panes().length);
      relayoutPanes(c);
    } else if (!showFund && fundRef.current) {
      try { c.removeSeries(fundRef.current); } catch { /* ignore */ }
      fundRef.current = null;
      relayoutPanes(c);
    }
  }, [showFund]);
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    if (showStats && !statsSeriesRef.current) {
      // An invisible carrier series gives the stats layer its own pane.
      statsSeriesRef.current = c.addSeries(LineSeries, {
        color: "rgba(0,0,0,0)", lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        priceFormat: { type: "custom", formatter: () => "", minMove: 1 },
      }, c.panes().length);
      statsLayerRef.current = new BarStatsLayer();
      statsSeriesRef.current.attachPrimitive(statsLayerRef.current);
      relayoutPanes(c);
    } else if (!showStats && statsSeriesRef.current) {
      try { c.removeSeries(statsSeriesRef.current); } catch { /* ignore */ }
      statsSeriesRef.current = null; statsLayerRef.current = null;
      relayoutPanes(c);
    }
  }, [showStats]);

  const oiQ = useOiHistory(coin, showOi || showReg);
  const fundQ = useFundingHistory(coin, showFund);

  // OI per bar: value at bar close + % change across the bar, coloured by regime.
  const oiBars = useMemo(() => {
    const pts = oiQ.data;
    if (!pts?.length || !chart?.candles.length) return [];
    const ivMs = CHART_INTERVALS[chart.interval];
    const live = of.ctx?.oiUsd ? { t: Date.now(), oi: of.ctx.oiUsd, px: of.lastPx ?? 0 } : null;
    const all = live && live.t > pts[pts.length - 1].t ? [...pts, live] : pts;
    const out: { t: number; o: number; h: number; l: number; oi: number; chg: number; regime: ReturnType<typeof oiRegime> }[] = [];
    let j = 0;
    let prevEnd: { t: number; oi: number } | null = null;
    for (const k of chart.candles) {
      const startJ = j;
      while (j + 1 < all.length && all[j + 1].t <= k.t + ivMs) j++;
      const end = all[j];
      if (!end || end.t > k.t + ivMs) continue;
      if (end.t < k.t - 15 * 60_000) { prevEnd = end; continue; } // no snapshot near this bar
      const start = prevEnd;
      prevEnd = end;
      const open = start?.oi ?? end.oi;
      let h = Math.max(open, end.oi), l = Math.min(open, end.oi);
      for (let q = startJ; q <= j; q++) if (all[q].t > k.t) { h = Math.max(h, all[q].oi); l = Math.min(l, all[q].oi); }
      const chg = start && start.t !== end.t && start.oi > 0 ? ((end.oi - start.oi) / start.oi) * 100 : 0;
      out.push({ t: k.t, o: open, h, l, oi: end.oi, chg, regime: oiRegime(k.c - k.o, chg) });
    }
    return out;
  }, [oiQ.data, chart?.candles, chart?.interval, of.ctx?.oiUsd, of.lastPx]);

  // Funding per bar: the hourly rate at that hour (sub-hour charts) or the bar's average.
  const fundBars = useMemo(() => {
    const f = fundQ.data;
    if (!f?.length || !chart?.candles.length) return [];
    // Every candle gets a value: the hourly rate in force (sub-hour charts) or the
    // average of the hours inside it (1h+), so the pane is continuous, not a barcode.
    const ivMs = CHART_INTERVALS[chart.interval];
    const sorted = [...f].sort((a, b) => a.t - b.t);
    const out: { t: number; rate: number }[] = [];
    let j = 0;
    for (const k of chart.candles) {
      const end = k.t + ivMs;
      const inside: number[] = [];
      while (j < sorted.length && sorted[j].t < end) {
        if (sorted[j].t >= k.t) inside.push(sorted[j].rate);
        j++;
      }
      const prev = j > 0 ? sorted[j - 1] : null;
      if (inside.length && ivMs >= 3_600_000) out.push({ t: k.t, rate: (inside.reduce((s, x) => s + x, 0) / inside.length) * 100 });
      else if (prev && k.t - prev.t < 2 * 3_600_000) out.push({ t: k.t, rate: prev.rate * 100 });
    }
    return out;
  }, [fundQ.data, chart?.candles, chart?.interval]);

  // Positioning card: each regime's share of |ΔOI| over the last 24 bars, and a dot
  // wherever the leading regime (rolling 24 bars) changes.
  const REG_WIN = settings.regimes.window;
  const regimeView = useMemo(() => {
    const bars = oiBars;
    const share = (xs: typeof bars) => {
      const tot: Record<string, number> = { "long-build": 0, "short-build": 0, "short-cover": 0, "long-unwind": 0 };
      let all = 0;
      for (const b of xs) if (b.regime !== "flat") { tot[b.regime] += Math.abs(b.chg); all += Math.abs(b.chg); }
      return { tot, all };
    };
    const dots: { t: number; regime: keyof typeof REGIME_STYLE }[] = [];
    let leader: string | null = null;
    for (let i = REG_WIN; i < bars.length; i++) {
      const { tot, all } = share(bars.slice(i - REG_WIN + 1, i + 1));
      if (all <= 0) continue;
      const lead = Object.entries(tot).sort((a, b) => b[1] - a[1])[0][0];
      if (leader && lead !== leader) dots.push({ t: bars[i].t, regime: lead as keyof typeof REGIME_STYLE });
      leader = lead;
    }
    const { tot, all } = share(bars.slice(-REG_WIN));
    return { share: Object.fromEntries(Object.entries(tot).map(([k2, v]) => [k2, all > 0 ? v / all : 0])), dots };
  }, [oiBars, REG_WIN]);

  const deltaByT = useMemo(() => new Map((chart?.delta ?? []).map((d) => [d.t, d])), [chart?.delta]);
  const absMarks = useMemo(() => {
    if (!on(indicators.absorption) || !chart?.candles.length) return [];
    return absorptionMarks(chart.candles, new Map([...deltaByT.entries()].map(([t, d]) => [t, d.net])), 200, settings.absorption.strength === "strict" ? 0.9 : 0.8);
  }, [indicators.absorption, chart?.candles, deltaByT, settings.absorption.strength]);

  useEffect(() => {
    try {
      const pair = themePair(lookRef.current);
      const oiUp = css(autoColor(settings.oi.up, "up", pair)), oiDn = css(autoColor(settings.oi.down, "down", pair));
      const oiLine = settings.oi.plot === "line";
      oiLineRef.current?.applyOptions({ upColor: oiUp, downColor: oiDn, borderUpColor: oiUp, borderDownColor: oiDn, wickUpColor: oiUp, wickDownColor: oiDn });
      oiLine2Ref.current?.applyOptions({ color: css(settings.oi.color) });
      oiLineRef.current?.setData(oiLine ? [] : oiBars.map((b) => ({ time: ts(b.t), open: b.o, high: b.h, low: b.l, close: b.oi })));
      oiLine2Ref.current?.setData(oiLine ? oiBars.map((b) => ({ time: ts(b.t), value: b.oi })) : []);
      regRef.current?.setData(oiBars.map((b) => ({ time: ts(b.t), value: b.chg, color: REGIME_STYLE[b.regime].color })));
      regMarkRef.current?.setMarkers(
        showReg
          ? (regimeView.dots.map((d) => ({ time: ts(d.t), position: "belowBar", shape: "circle", color: REGIME_STYLE[d.regime].color, size: 0.5 })) as SeriesMarker<Time>[])
          : []
      );
      const fu = FUND_UNITS[settings.funding.unit];
      const fUp = autoColor(settings.funding.up, "up", pair), fDn = autoColor(settings.funding.down, "down", pair);
      fundRef.current?.applyOptions({
        topLineColor: withAlpha(fUp, 0.9), topFillColor1: withAlpha(fUp, 0.28), topFillColor2: withAlpha(fUp, 0.04),
        bottomLineColor: withAlpha(fDn, 0.9), bottomFillColor1: withAlpha(fDn, 0.04), bottomFillColor2: withAlpha(fDn, 0.28),
        priceFormat: { type: "custom", formatter: (v: number) => `${v.toFixed(fu.dp)}%`, minMove: Math.pow(10, -fu.dp) },
      });
      fundRef.current?.setData(fundBars.map((b) => ({ time: ts(b.t), value: b.rate * fu.mult })));
      // Absorption: delta pane with the flagged bars lit, candles boxed + dotted on the chart.
      if (chart) {
        const flagged = new Map(absMarks.map((m) => [m.t, m.side]));
        absPaneRef.current?.setData(
          chart.candles.filter((k) => deltaByT.has(k.t)).map((k) => {
            const d = deltaByT.get(k.t)!;
            const f = flagged.get(k.t);
            const color = f ? (f === 1 ? "rgba(245,158,11,1)" : "rgba(56,189,248,1)") : withAlpha(d.net >= 0 ? pair.up : pair.down, 0.28);
            return { time: ts(k.t), value: d.net, color };
          })
        );
        const box = absBoxRef.current;
        if (box) {
          box.enabled = showAbs;
          box.times = chart.candles.map((k) => k.t);
          box.iv = CHART_INTERVALS[chart.interval];
          const byT = new Map(chart.candles.map((k) => [k.t, k]));
          box.boxes = absMarks.map((m) => ({ t: m.t, h: byT.get(m.t)?.h ?? 0, l: byT.get(m.t)?.l ?? 0, side: m.side }));
          box.refresh();
        }
      }
      const st = statsLayerRef.current;
      if (st && chart) {
        const k = chart.candles;
        statsSeriesRef.current?.setData(k.map((c) => ({ time: ts(c.t), value: 0 })));
        st.times = k.map((c) => c.t);
        st.up = rgbOf(pair.up);
        st.down = rgbOf(pair.down);
        st.iv = CHART_INTERVALS[chart.interval];
        let cvd = 0, day = -1;
        st.stats = k.map((c) => {
          const d = deltaByT.get(c.t);
          const dd = Math.floor(c.t / 86_400_000);
          if (settings.barstats.cvd === "day" && dd !== day) { day = dd; cvd = 0; } // session CVD resets each UTC day (unless continuous)
          if (d) cvd += d.net;
          return { t: c.t, vol: c.v * c.c, delta: d ? d.net : null, buy: d?.buy ?? 0, sell: d?.sell ?? 0, cvd: d ? cvd : null };
        });
        st.refresh();
      }
    } catch { /* ignore */ }
  }, [oiBars, fundBars, absMarks, deltaByT, chart, showOi, showFund, showStats, showReg, showAbs, regimeView, settings.oi, settings.funding, settings.barstats.cvd, look.up, look.down]);

  // ── Gamma levels: flip + biggest dealer-gamma strikes as price lines ──
  useEffect(() => {
    const cs = candleRef.current;
    if (!cs) return;
    const s = vol?.surface;
    // Right after a coin switch lastPx can still be the old coin's; trust the chain's spot then.
    const px = s && of.lastPx && Math.abs(of.lastPx - s.spot) / s.spot < 0.2 ? of.lastPx : s?.spot ?? 0;
    const levels = on(indicators.gex) && s && px > 0
      ? s.gex.filter((g) => Math.abs(g.strike - px) / px <= settings.gex.range / 100).sort((a, b) => b.abs - a.abs).slice(0, settings.gex.count)
      : [];
    const key = JSON.stringify([levels.map((l) => l.strike), settings.gex.color]);
    if (key === gexKeyRef.current) return;
    gexKeyRef.current = key;
    for (const l of gexLinesRef.current) { try { cs.removePriceLine(l); } catch { /* ignore */ } }
    gexLinesRef.current = [];
    // No flip line and no +/− colouring: dealer direction is unknown (see vol-panel).
    for (const l of levels) {
      gexLinesRef.current.push(cs.createPriceLine({
        price: l.strike, color: withAlpha(settings.gex.color, 0.85),
        lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "γ",
        axisLabelColor: "#3B2F66", axisLabelTextColor: "#E4DCFF",
      }));
    }
  }, [vol?.surface, of.lastPx, indicators.gex, settings.gex.count, settings.gex.range, settings.gex.color]);

  // ── Options levels: call / put walls, max pain, ±1σ expected move ──
  // Hovering today's range expands its tag (full range + how much price has used).
  useEffect(() => {
    const c = chartRef.current;
    const layer = optLayerRef.current;
    if (!c || !layer || !on(indicators.optlvl)) return;
    const h = (p: { point?: { x: number; y: number } }) => {
      const m = p.point ? { x: p.point.x, y: p.point.y } : null;
      if ((m == null) !== (layer.mouse == null) || m) { layer.mouse = m; layer.refresh(); }
    };
    c.subscribeCrosshairMove(h);
    return () => { c.unsubscribeCrosshairMove(h); layer.mouse = null; };
  }, [indicators.optlvl]);
  const optView = useMemo(
    () => (on(indicators.optlvl) ? levelsView(vol, of.lastPx, settings.optlvl.scope) : null),
    [vol, of.lastPx, indicators.optlvl, settings.optlvl.scope]
  );
  useEffect(() => {
    const cs = candleRef.current;
    const layer = optLayerRef.current;
    if (!cs || !layer) return;
    const o = settings.optlvl;
    const v = optView;
    const lines: OptLine[] = [];
    const boxes: OptBox[] = [];
    const pxFmt = (p: number) => { const d = precisionFor(p); return p.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); };
    if (v) {
      const mv = rgbOf(o.moveColor);
      const tag = v.source === "rv" ? " (RV)" : "";
      // Today / this week: ranges fixed at the expiry cycle start, so a break shows.
      for (const r of v.ranges) {
        if ((r.key === "1d" && !o.d1) || (r.key === "1w" && !o.w1)) continue;
        // How much of the range price has used, on the side it has moved to.
        const used = v.spot >= r.anchor ? (v.spot - r.anchor) / (r.hi - r.anchor) : (r.anchor - v.spot) / (r.anchor - r.lo);
        const side = v.spot >= r.anchor ? "upside" : "downside";
        const usedTxt = used > 1 ? `broken ${side === "upside" ? "above" : "below"}` : `${Math.round(used * 100)}% of the ${side} used`;
        boxes.push({
          start: r.start, end: r.end, lo: r.lo, hi: r.hi, rgb: mv, fill: r.key === "1d" && o.fill,
          tag: `${r.key === "1d" ? "Today" : "This week"} ±${r.pct.toFixed(1)}%${tag}`,
          detail: `${pxFmt(r.lo)} – ${pxFmt(r.hi)} · ${usedTxt}`,
        });
      }
      // Next 30 days from now: lines (no expiry cycle to anchor to).
      const m = v.moves.find((x) => x.key === "1m");
      if (m && o.m1) {
        lines.push({ price: m.hi, rgb: mv, dash: [10, 6], width: 1, label: `30D +1σ${tag}`, strong: false });
        lines.push({ price: m.lo, rgb: mv, dash: [10, 6], width: 1, label: `30D −1σ${tag}`, strong: false });
      }
      if (o.walls && v.call) lines.push({ price: v.call.strike, rgb: rgbOf(o.callColor), dash: [], width: 1.5, label: "Call wall", strong: true, edge: pxFmt(v.call.strike) });
      if (o.walls && v.put) lines.push({ price: v.put.strike, rgb: rgbOf(o.putColor), dash: [], width: 1.5, label: "Put wall", strong: true, edge: pxFmt(v.put.strike) });
      if (o.pain && v.pain) lines.push({ price: v.pain.strike, rgb: rgbOf(o.painColor), dash: [1, 3], width: 1, label: `Max pain ${fmtExpiry(v.pain.expiry)}`, strong: false, edge: pxFmt(v.pain.strike) });
    }
    if (chart?.candles.length) { layer.times = chart.candles.map((c) => c.t); layer.iv = CHART_INTERVALS[chart.interval]; }
    layer.enabled = lines.length > 0 || boxes.length > 0;
    layer.lines = lines;
    layer.boxes = boxes;
    layer.refresh();
    // Axis pills: walls only (ranges stay off the axis to keep it calm).
    const pills = lines.filter((l) => l.strong).map((l) => ({ price: l.price, rgb: l.rgb, strong: true }));
    const key = JSON.stringify([pills.map((p) => [+p.price.toPrecision(6), p.rgb]), o.axis]);
    if (key === optKeyRef.current) return;
    optKeyRef.current = key;
    for (const l of optAxisRef.current) { try { cs.removePriceLine(l); } catch { /* ignore */ } }
    optAxisRef.current = [];
    if (!o.axis) return;
    for (const p of pills) {
      optAxisRef.current.push(cs.createPriceLine({
        price: p.price, color: `rgba(${p.rgb},1)`, lineVisible: false, axisLabelVisible: true, title: "",
        axisLabelColor: `rgba(${p.rgb},${p.strong ? 0.9 : 0.35})`, axisLabelTextColor: p.strong ? "#08080A" : "#EDEDEF",
      }));
    }
  }, [optView, settings.optlvl, chart]);

  // ── Chart type: bars / line / area get their own series on the price pane ──
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    if (altRef.current) { try { c.removeSeries(altRef.current); } catch { /* ignore */ } altRef.current = null; }
    const common = lastPriceVis(lookRef.current);
    if (chartType === "bars") altRef.current = c.addSeries(BarSeries, { ...common, upColor: lookRef.current.up, downColor: lookRef.current.down, thinBars: false }, 0);
    else if (chartType === "line") altRef.current = c.addSeries(LineSeries, { ...common, color: LINE_COLOR, lineWidth: 2, crosshairMarkerVisible: true, crosshairMarkerRadius: 3 }, 0);
    else if (chartType === "area") altRef.current = c.addSeries(AreaSeries, { ...common, lineColor: LINE_COLOR, topColor: "rgba(237,237,239,0.16)", bottomColor: "rgba(237,237,239,0)", lineWidth: 2, crosshairMarkerVisible: true, crosshairMarkerRadius: 3 }, 0);
    if (altRef.current && precRef.current >= 0) {
      const p = precRef.current;
      altRef.current.applyOptions({ priceFormat: { type: "price", precision: p, minMove: Math.pow(10, -p) } });
    }
    dataKeyRef.current = ""; // force a full redraw in the new style
    try { c.priceScale("right", 0).applyOptions({ autoScale: true }); } catch { /* ignore */ }
  }, [chartType]);

  // ── Chart look (Settings → Chart): colours, canvas, crosshair, text, timezone ──
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    c.applyOptions(lookOptions(look));
    drawRef.current?.setTheme(themePair(look));
    // Formatters read lookRef; re-set them so the axis redraws in the new timezone.
    const { tick, time } = baseFmtRef.current;
    if (tick && time) c.applyOptions({ timeScale: { tickMarkFormatter: ((...a: never[]) => tick(...a)) as never }, localization: { timeFormatter: ((...a: never[]) => time(...a)) as never } });
    candleRef.current?.applyOptions(candleStyle(chartType, indicators.footprint === "on", look));
    const alt = altRef.current;
    if (alt) {
      alt.applyOptions(lastPriceVis(look));
      if (chartType === "bars") (alt as ISeriesApi<"Bar">).applyOptions({ upColor: look.up, downColor: look.down });
    }
    c.timeScale().applyOptions({ rightOffset: look.rightMargin });
    const cd = countdownRef.current;
    if (cd) { cd.enabled = look.countdown && look.lastPrice !== "off" && look.lastPrice !== "line"; cd.refresh(); }
    if (!look.hiLo) hlRef.current?.setMarkers([]);
    dataKeyRef.current = ""; // countdown pill colour
  }, [look, chartType, indicators.footprint]);

  // ── Remember the visible time range (for "keep time range on timeframe change") ──
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    const onTime = (r: { from: Time; to: Time } | null) => {
      if (r && typeof r.from === "number" && typeof r.to === "number") { const d = drawnRef.current; if (d) rangeRef.current = { coin: d.coin, iv: d.iv, from: r.from, to: r.to }; }
    };
    c.timeScale().subscribeVisibleTimeRangeChange(onTime);
    return () => { try { c.timeScale().unsubscribeVisibleTimeRangeChange(onTime); } catch { /* ignore */ } };
  }, []);

  // ── Watermark: coin + timeframe written faintly across the price pane ──
  useEffect(() => {
    const c = chartRef.current;
    if (!c || !look.watermark) return;
    let wm: { detach: () => void } | null = null;
    try {
      wm = createTextWatermark(c.panes()[0], {
        horzAlign: "center", vertAlign: "center",
        lines: [
          { text: coin, color: "rgba(237,237,239,0.06)", fontSize: 72, fontStyle: "600" },
          { text: interval, color: "rgba(237,237,239,0.05)", fontSize: 28, fontStyle: "500" },
        ],
      });
    } catch { /* ignore */ }
    return () => { try { wm?.detach(); } catch { /* ignore */ } };
  }, [look.watermark, coin, interval]);

  // ── Last bar, the moment Hyperliquid sends it ──
  // Only moves the bar already drawn: a new bar, Heikin Ashi and the indicators follow on the engine tick.
  const liveFeed = of.live;
  useEffect(() => {
    if (chartType === "heikin") return;
    return liveFeed.subscribeCandle(({ coin: c, interval: iv, candle: k }) => {
      const d = drawnRef.current, cs = candleRef.current;
      if (!d || !cs || d.coin !== c || d.iv !== iv || d.last !== k.t) return;
      const ohlc = { time: ts(k.t), open: k.o, high: k.h, low: k.l, close: k.c };
      try {
        cs.update(ohlc);
        (altRef.current as ISeriesApi<"Line"> | null)?.update((chartType === "bars" ? ohlc : { time: ts(k.t), value: k.c }) as never);
        const cd = countdownRef.current;
        if (cd && cd.price !== null) { cd.price = k.c; cd.refresh(); }
      } catch { /* chart gone */ }
    });
  }, [liveFeed, chartType]);

  // ── Candles, volume, VWAP, delta/CVD ──
  useEffect(() => {
    const cs = candleRef.current;
    if (!chart || !chart.candles.length) {
      // Between timeframes: hide the countdown so it doesn't hang at the old price.
      if (countdownRef.current) { countdownRef.current.price = null; countdownRef.current.refresh(); }
      return;
    }
    if (!cs) return;
    const k = chart.candles;
    const last = k[k.length - 1];
    // What the price pane draws: Heikin Ashi transforms the candles; everything else uses them as-is.
    const disp = displayCandles;
    const dLast = disp[disp.length - 1];

    const p = precisionFor(last.c);
    if (p !== precRef.current) {
      precRef.current = p;
      const fmt = { type: "price" as const, precision: p, minMove: Math.pow(10, -p) };
      cs.applyOptions({ priceFormat: fmt });
      vwapRef.current?.applyOptions({ priceFormat: fmt });
      altRef.current?.applyOptions({ priceFormat: fmt });
    }

    // Volume bars follow the chart theme's candle colours until the user sets their own in Volume's settings.
    const lk = lookRef.current;
    const volUp = css(settings.volume.up === DEFAULT_SETTINGS.volume.up ? `${lk.up}47` : settings.volume.up);
    const volDn = css(settings.volume.down === DEFAULT_SETTINGS.volume.down ? `${lk.down}47` : settings.volume.down);
    const key = `${chart.coin}|${chart.interval}|${chart.rev}|${chartType}|${k[0].t}|${k.length}|${volUp}|${volDn}`;
    try {
      drawnRef.current = { coin: chart.coin, iv: chart.interval, last: dLast.t };
      const volBar = (c: typeof last) => ({ time: ts(c.t), value: c.v * c.c, color: c.c >= c.o ? volUp : volDn });
      const ohlc = (c: typeof last) => ({ time: ts(c.t), open: c.o, high: c.h, low: c.l, close: c.c });
      const alt = altRef.current;
      const altPt = (c: typeof last) => (chartType === "bars" ? ohlc(c) : { time: ts(c.t), value: c.c });
      if (key === dataKeyRef.current) {
        cs.update(ohlc(dLast));
        (alt as ISeriesApi<"Line"> | null)?.update(altPt(dLast) as never);
        volRef.current?.update(volBar(last));
      } else {
        dataKeyRef.current = key;
        const prevRange = rangeRef.current;
        cs.setData(disp.map(ohlc));
        drawRef.current?.setData(chart.coin, k, CHART_INTERVALS[chart.interval]);
        (alt as ISeriesApi<"Line"> | null)?.setData(disp.map(altPt) as never);
        volRef.current?.setData(k.map(volBar));
        // Settings → Chart "keep time range": a new timeframe opens on the same start and end time.
        if (lookRef.current.keepRange && prevRange && prevRange.coin === chart.coin && prevRange.iv !== chart.interval) {
          try { chartRef.current?.timeScale().setVisibleRange({ from: prevRange.from as Time, to: prevRange.to as Time }); } catch { /* ignore */ }
        }
      }
      // Countdown under the last-price label, coloured like that label.
      const cd = countdownRef.current;
      if (cd) {
        cd.price = dLast.c;
        cd.endsAt = barEnd(last.t, chart.interval);
        const lineLike = chartType === "line" || chartType === "area";
        cd.back = lineLike ? LINE_COLOR : dLast.c >= dLast.o ? lookRef.current.up : lookRef.current.down;
        // Dark digits on a light candle colour (Mono was white on white).
        cd.text = lineLike || isLight(cd.back) ? "#0B0B0D" : "#FFFFFF";
        cd.refresh();
      }
      const vs = settings.vwap;
      const vw = on(indicators.vwap) ? vwapSeries(k, { src: vs.src, anchor: vs.anchor }) : [];
      // A new anchor period starts a new line. The library paints the stroke from a point to the
      // next one in the FIRST point's colour, so the period's last point carries the break.
      const brk = (i: number) => (i < vw.length - 1 && vw[i + 1].g !== vw[i].g ? CLEAR : undefined);
      vwapRef.current?.applyOptions({ color: css(vs.color), lineWidth: vs.width as 1 });
      vwapRef.current?.setData(vw.map((x, i) => ({ time: ts(x.t), value: x.v, color: brk(i) })));
      [1, -1, 2, -2].forEach((m, i) => {
        const outer = Math.abs(m) === 2;
        const show = outer ? vs.band2 : vs.band1;
        const mult = (outer ? vs.mult2 : vs.mult1) * Math.sign(m);
        vwapBandRefs.current[i]?.applyOptions({ color: withAlpha(vs.color, outer ? 0.25 : 0.45) });
        vwapBandRefs.current[i]?.setData(show ? vw.map((x, j) => ({ time: ts(x.t), value: x.v + mult * x.sd, color: brk(j) })) : []);
      });
      if (bandRef.current) {
        bandRef.current.enabled = vw.length > 1 && vs.band1 && vs.fill;
        bandRef.current.color = withAlpha(vs.color, 0.05);
        bandRef.current.times = k.map((c) => c.t);
        bandRef.current.iv = CHART_INTERVALS[chart.interval];
        bandRef.current.points = vw.map((x) => ({ t: x.t, lo: x.v - vs.mult1 * x.sd, hi: x.v + vs.mult1 * x.sd, g: x.g }));
        bandRef.current.refresh();
      }

      if (deltaRef.current || cvdRef.current) {
        const times = new Set(k.map((c) => c.t));
        const deltas = chart.delta.filter((d) => times.has(d.t));
        // Shade bars by size: the biggest 10% read solid, small ones fade.
        const ds = settings.delta;
        const pair = themePair(lookRef.current);
        const dUp = autoColor(ds.up, "up", pair), dDn = autoColor(ds.down, "down", pair);
        const mags = deltas.map((d) => Math.abs(d.net)).sort((a, b) => a - b);
        const p90 = mags[Math.floor(mags.length * 0.9)] || 1;
        deltaRef.current?.setData(
          on(indicators.delta)
            ? deltas.map((d) => {
                const a = ds.shade ? 0.55 + 0.45 * Math.min(1, Math.abs(d.net) / p90) : 0.75;
                return { time: ts(d.t), value: d.net, color: withAlpha(d.net >= 0 ? dUp : dDn, +a.toFixed(2)) };
              })
            : []
        );
        // CVD: never resets, resets each UTC day, or sums only the last N bars.
        const cs_ = settings.cvd;
        const byT = new Map(deltas.map((d) => [d.t, d.net]));
        const firstT = deltas[0]?.t ?? Infinity;
        const bars = k.filter((c) => c.t >= firstT);
        const nets = bars.map((c) => byT.get(c.t));
        const pts: { t: number; o: number; c: number }[] = [];
        let run = 0, day = -1;
        for (let i = 0; i < bars.length; i++) {
          const net = nets[i];
          if (cs_.reset === "daily") { const dd = Math.floor(bars[i].t / 86_400_000); if (dd !== day) { day = dd; run = 0; } }
          if (cs_.reset === "window" && i >= cs_.window) { const drop = nets[i - cs_.window]; if (drop !== undefined) run -= drop; }
          if (net === undefined) continue;
          const o = run;
          run += net;
          pts.push({ t: bars[i].t, o, c: run });
        }
        // With a rolling window the curve only means something once the window is full.
        const usable = cs_.reset === "window" ? pts.filter((p) => p.t >= (bars[Math.min(bars.length - 1, cs_.window - 1)]?.t ?? Infinity)) : pts;
        const cvdOnLine = on(indicators.cvd) && cs_.plot === "line";
        const cvdOnCandles = on(indicators.cvd) && cs_.plot === "candles";
        cvdRef.current?.applyOptions({ color: css(cs_.color), lineWidth: cs_.width as 1 });
        const cu = pair.up, cd_ = pair.down;
        cvdCandleRef.current?.applyOptions({ priceScaleId: cvdOnCandles ? "right" : "cvd", upColor: cu, downColor: cd_, borderUpColor: cu, borderDownColor: cd_, wickUpColor: cu, wickDownColor: cd_ });
        cvdRef.current?.setData(cvdOnLine ? usable.map((p) => ({ time: ts(p.t), value: p.c })) : []);
        const rib = ribbonRef.current;
        if (rib) {
          // Shading against the line's own 21-bar average: shows flow speeding up or fading.
          const pair = themePair(look);
          rib.enabled = cvdOnLine && cs_.shade && usable.length > 1;
          rib.times = k.map((c) => c.t);
          rib.iv = CHART_INTERVALS[chart.interval];
          rib.up = rgbOf(pair.up);
          rib.down = rgbOf(pair.down);
          let avg = usable[0]?.c ?? 0;
          rib.points = usable.map((p) => ({ t: p.t, v: p.c, avg: (avg += ((p.c - avg) * 2) / 22) }));
          rib.refresh();
        }
        cvdCandleRef.current?.setData(cvdOnCandles ? usable.map((p) => ({ time: ts(p.t), open: p.o, high: Math.max(p.o, p.c), low: Math.min(p.o, p.c), close: p.c })) : []);
      }
    } catch {
      dataKeyRef.current = "";
    }
  }, [chart, displayCandles, chartType, indicators.vwap, indicators.delta, indicators.cvd, showDelta, showCvd, settings.vwap, settings.cvd, settings.delta, settings.volume.up, settings.volume.down, look.up, look.down]);

  // ── High / low of the visible range (small labels, no markers drawn) ──
  useEffect(() => {
    const c = chartRef.current;
    const m = hlRef.current;
    if (!c || !m || !chart) return;
    if (!look.hiLo) { m.setMarkers([]); return; }
    const k = chart.candles;
    const update = () => {
      try {
        const r = c.timeScale().getVisibleLogicalRange();
        if (!r || !k.length) return;
        const a = Math.max(0, Math.floor(r.from));
        const b = Math.min(k.length - 1, Math.ceil(r.to));
        if (b <= a) return;
        let hi = a, lo = a;
        for (let i = a; i <= b; i++) {
          if (k[i].h > k[hi].h) hi = i;
          if (k[i].l < k[lo].l) lo = i;
        }
        const p = precisionFor(k[hi].h);
        const markers: SeriesMarker<Time>[] = [
          { time: ts(k[hi].t), position: "aboveBar", shape: "arrowDown", color: "rgba(237,237,239,0.85)", text: k[hi].h.toFixed(p), size: 0 },
          { time: ts(k[lo].t), position: "belowBar", shape: "arrowUp", color: "rgba(237,237,239,0.85)", text: k[lo].l.toFixed(p), size: 0 },
        ];
        m.setMarkers(markers);
      } catch { /* ignore */ }
    };
    update();
    c.timeScale().subscribeVisibleLogicalRangeChange(update);
    return () => { try { c.timeScale().unsubscribeVisibleLogicalRangeChange(update); } catch { /* ignore */ } };
  }, [chart, look.hiLo]);

  // ── Liquidation heatmap (map history) ──
  useEffect(() => {
    const lh = liqHeatRef.current;
    if (!lh) return;
    lh.enabled = on(indicators.liqheat) && !!chart && !!liqHeat?.frames.length;
    if (chart) { lh.times = chart.candles.map((c) => c.t); lh.iv = CHART_INTERVALS[interval]; }
    lh.frames = liqHeat?.frames ?? [];
    lh.opacity = 1 - settings.liqheat.dim / 100;
    lh.upper = settings.liqheat.upper / 100;
    lh.lower = settings.liqheat.lower / 100;
    lh.refresh();
  }, [chart, interval, liqHeat, indicators.liqheat, settings.liqheat]);

  useEffect(() => {
    magOptsRef.current = {
      liq: on(indicators.liqheat) && settings.liqheat.magnifier,
      book: on(indicators.heatmap) && settings.heatmap.magnifier,
    };
    if (!magOptsRef.current.liq && !magOptsRef.current.book) setMag(null);
  }, [indicators.liqheat, indicators.heatmap, settings.liqheat.magnifier, settings.heatmap.magnifier]);

  // ── Custom layers ──
  useEffect(() => {
    const heat = heatRef.current, fp = fpRef.current, bub = bubbleRef.current;
    if (!heat || !fp || !bub || !chart || !of.layers) return;
    const ivMs = CHART_INTERVALS[interval];
    const times = chart.candles.map((c) => c.t);
    for (const l of [heat, fp, bub]) { l.times = times; l.iv = ivMs; }
    const pair = themePair(look);
    for (const l of [fp, bub]) { l.up = rgbOf(pair.up); l.down = rgbOf(pair.down); }

    heat.enabled = on(indicators.heatmap);
    heat.upper = settings.heatmap.upper / 100;
    heat.lower = settings.heatmap.lower / 100;
    heat.dim = settings.heatmap.dim / 100;
    heat.scope = settings.heatmap.scope;
    heat.tone = settings.heatmap.tone;
    // From 5m up every column is a candle's average, which already removes the flicker.
    const perCandle = ivMs >= 5 * 60_000;
    heat.steady = settings.heatmap.steady && !perCandle;
    heat.closes = chart.candles.map((c) => c.c);
    // Recorded history first, then the live book from where it starts.
    const live = of.layers.heat;
    const liveStart = live[0]?.t ?? Infinity;
    if (!heat.enabled) heat.frames = [];
    else {
      const all = bookHeat?.length ? [...bookHeat.filter((f) => f.t < liveStart), ...live] : live;
      heat.frames = perCandle ? framesPerCandle(all, ivMs) : all;
    }

    fp.enabled = on(indicators.footprint);
    if (fp.enabled) {
      const ranges = chart.candles.slice(-40).map((c) => c.h - c.l).filter((x) => x > 0).sort((a, b) => a - b);
      const med = ranges[Math.floor(ranges.length / 2)] || (chart.candles[chart.candles.length - 1]?.c ?? 1) * 0.001;
      fp.row = niceStep(med / 12);
      fp.bars = buildFootprint(of.layers.tape, ivMs, fp.row, times[0] ?? 0);
    }

    bub.enabled = on(indicators.bubbles);
    bub.prints = bub.enabled ? of.allPrints.filter((p) => p.t >= (times[0] ?? 0)) : [];
    bub.minUsd = settings.bubbles.min || of.whaleMin;

    if (fpWasOn.current !== fp.enabled) {
      if (fpWasOn.current !== null || fp.enabled) {
        try {
          chartRef.current?.timeScale().applyOptions({ barSpacing: fp.enabled ? 72 : BAR_SPACING });
          chartRef.current?.timeScale().scrollToRealTime();
        } catch { /* ignore */ }
      }
      fpWasOn.current = fp.enabled;
    }
    candleRef.current?.applyOptions(candleStyle(chartType, fp.enabled, lookRef.current));
    for (const l of [heat, fp, bub]) l.refresh();
  }, [chart, of.layers, bookHeat, settings.heatmap, of.allPrints, of.whaleMin, interval, chartType, indicators.heatmap, indicators.footprint, indicators.bubbles, settings.bubbles.min, look]);

  // Liquidation map with levels price has traded through since the snapshot dropped (those positions are gone).
  const liqView = useMemo(() => {
    const m = liqMap?.map;
    if (!m) return null;
    const ivMs = CHART_INTERVALS[interval];
    let lo = Infinity, hi = -Infinity;
    for (const k of chart?.candles ?? []) if (k.t + ivMs > m.t) { lo = Math.min(lo, k.l); hi = Math.max(hi, k.h); }
    if (of.lastPx) { lo = Math.min(lo, of.lastPx); hi = Math.max(hi, of.lastPx); }
    return isFinite(lo) ? { ...m, levels: dropTraded(m.levels, m.px, lo, hi) } : m;
  }, [liqMap, chart, interval, of.lastPx]);

  // ── Profile layer + POC/VA axis pills + liquidation pills ──
  useEffect(() => {
    // Visible-range profile wins if both are on; session is the fallback.
    const useVp = on(indicators.vpvr) && !!vpvr;
    const active = useVp ? vpvr : on(indicators.profile) && profile ? profile : null;
    const ps = useVp ? settings.vpvr : settings.profile;
    const p = profRef.current;
    if (p) {
      p.enabled = !!active && !on(indicators.footprint);
      p.owner = active ? (useVp ? "vpvr" : "profile") : null;
      p.side = ps.side;
      p.display = ps.display;
      const pair = themePair(lookRef.current);
      p.up = rgbOf(autoColor(ps.up, "up", pair));
      p.down = rgbOf(autoColor(ps.down, "down", pair));
      p.widthFrac = ps.width / 100;
      if (active) { p.bins = active.bins; p.poc = active.poc; p.vah = active.vah; p.val = active.val; }
      p.refresh();
    }
    // Liquidation map (bars) when the recorder's map is in; dotted lines from the 240-wallet sample otherwise.
    const map = liqView;
    const lm = liqMapRef.current;
    if (lm) {
      lm.enabled = on(indicators.liqs) && !!map;
      const profSide = active && !on(indicators.footprint) ? ps.side : null;
      lm.side = settings.liqs.side === "auto" ? (profSide === "right" ? "left" : "right") : settings.liqs.side;
      lm.widthFrac = settings.liqs.width / 100;
      lm.longRgb = rgbOf(settings.liqs.longColor);
      lm.shortRgb = rgbOf(settings.liqs.shortColor);
      lm.levels = map?.levels ?? [];
      lm.price = of.lastPx ?? map?.px ?? 0;
      lm.minShare = settings.liqs.minShare / 100;
      const pin = map && (of.lastPx ?? 0) > 0 ? nearestClusters(map.levels, of.lastPx!, settings.liqs.range / 100) : null;
      lm.pinned = pin ? [
        ...(pin.below ? [{ px: pin.below.px, usd: pin.below.usd, long: true }] : []),
        ...(pin.above ? [{ px: pin.above.px, usd: pin.above.usd, long: false }] : []),
      ] : [];
      lm.refresh();
    }
    const cs = candleRef.current;
    if (!cs) return;
    const px = of.lastPx ?? 0;
    const liqs = on(indicators.liqs) && px > 0 && !map
      ? liqLevels.filter((l) => Math.abs(l.px - px) / px <= settings.liqs.range / 100).sort((a, b) => b.longUsd + b.shortUsd - (a.longUsd + a.shortUsd)).slice(0, settings.liqs.count)
      : [];
    const showLines = !!active && ps.lines;
    // Map mode: one axis pill per side, at the nearest big cluster.
    const near = on(indicators.liqs) && map && px > 0 ? nearestClusters(map.levels, px, settings.liqs.range / 100) : null;
    const nearList = near ? ([["below", near.below], ["above", near.above]] as const).filter(([, n]) => !!n) : [];
    const key = JSON.stringify([showLines && active ? [active.poc, active.vah, active.val].map((v) => v.toPrecision(6)) : null, liqs.map((l) => l.px.toPrecision(6)), nearList.map(([, n]) => n!.px.toPrecision(5) + Math.round(n!.usd / 1e5)), settings.liqs.longColor, settings.liqs.shortColor]);
    if (key === linesKeyRef.current) return;
    linesKeyRef.current = key;
    for (const l of linesRef.current) { try { cs.removePriceLine(l); } catch { /* ignore */ } }
    linesRef.current = [];
    if (showLines && active) {
      const lab = { axisLabelVisible: true, axisLabelColor: "#26262B", axisLabelTextColor: "#EDEDEF" };
      linesRef.current.push(cs.createPriceLine({ price: active.poc, color: "rgba(140,196,245,0.55)", lineWidth: 1, lineStyle: LineStyle.Solid, title: "POC", ...lab }));
      linesRef.current.push(cs.createPriceLine({ price: active.vah, color: "rgba(237,237,239,0.28)", lineWidth: 1, lineStyle: LineStyle.Solid, title: "VAH", ...lab }));
      linesRef.current.push(cs.createPriceLine({ price: active.val, color: "rgba(237,237,239,0.28)", lineWidth: 1, lineStyle: LineStyle.Solid, title: "VAL", ...lab }));
    }
    for (const l of liqs) {
      const longSide = l.longUsd >= l.shortUsd;
      // Size printed on the line, not as another axis pill (the axis was getting crowded).
      linesRef.current.push(cs.createPriceLine({
        price: l.px, color: withAlpha(longSide ? settings.liqs.longColor : settings.liqs.shortColor, 0.55),
        lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false,
        title: `liq ${fmtUsd(l.longUsd + l.shortUsd).replace("+", "")}`,
      }));
    }
    for (const [side, n] of nearList) {
      const c = side === "below" ? settings.liqs.longColor : settings.liqs.shortColor;
      linesRef.current.push(cs.createPriceLine({
        price: n!.px, color: withAlpha(c, 0.5), lineWidth: 1, lineStyle: LineStyle.Dotted,
        axisLabelVisible: true, axisLabelColor: withAlpha(c, 0.9), axisLabelTextColor: "#0B0B0D",
        title: `liq ${fmtUsd(n!.usd).replace("+", "")}`,
      }));
    }
  }, [liqView, profile, vpvr, liqLevels, of.lastPx, indicators.profile, indicators.vpvr, indicators.liqs, indicators.footprint, settings.vpvr, settings.profile, settings.liqs, look.up, look.down]);

  // ── Leave room on the right for a right-side profile, so it doesn't sit on the newest candles ──
  const profileGap = (() => {
    const useVp = on(indicators.vpvr);
    if (!useVp && !on(indicators.profile)) return 0;
    const ps = useVp ? settings.vpvr : settings.profile;
    return ps.side === "right" ? ps.width / 100 : 0;
  })();
  const gapRef = useRef(0);
  gapRef.current = profileGap;
  /** Right margin in bars: the usual 8, or enough to clear the profile. */
  function rightGap() {
    const c = chartRef.current;
    if (!c || gapRef.current <= 0) return 8;
    const ts_ = c.timeScale();
    const spacing = ts_.options().barSpacing || BAR_SPACING;
    return Math.max(8, Math.ceil((gapRef.current * ts_.width()) / spacing) + 3);
  }
  useEffect(() => {
    const c = chartRef.current;
    if (!c || !chart) return;
    // Only move the view when the user is at the live edge; never yank a scrolled-back chart.
    try { if (c.timeScale().scrollPosition() > -3) c.timeScale().scrollToPosition(rightGap(), false); } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileGap, !!chart]);

  // ── Studies: compute every study's output once per data change ──
  const studyOuts = useMemo(() => {
    const m = new Map<string, StudyOut>();
    const k = chart?.candles;
    if (!k?.length) return m;
    for (const st of studies) {
      const def = STUDY_BY_TYPE.get(st.type);
      if (!def) continue;
      try { m.set(st.uid, def.compute(k, st.v)); } catch { /* a bad study never breaks the chart */ }
    }
    return m;
  }, [chart?.candles, studies]);

  // ── Studies: keep one set of series per study in sync with its output ──
  useEffect(() => {
    const c = chartRef.current;
    const cs = candleRef.current;
    if (!c || !cs) return;
    const refs = studyRefs.current;
    const ivNow = CHART_INTERVALS[interval];
    const want = new Set(studies.filter((st) => st.state === "on" && visibleOn(settings.showOn, st.uid, ivNow) && studyOuts.has(st.uid)).map((st) => st.uid));
    let panesChanged = false;
    const drop = (uid: string) => {
      const e = refs.get(uid);
      if (!e) return;
      try {
        if (e.band && e.bandHost) e.bandHost.detachPrimitive(e.band);
        for (const l of e.levels) e.first()?.removePriceLine(l);
        if (e.hist) c.removeSeries(e.hist);
        for (const sr of e.lines.values()) c.removeSeries(sr);
      } catch { /* ignore */ }
      refs.delete(uid);
      if (e.own) panesChanged = true;
    };
    for (const uid of [...refs.keys()]) if (!want.has(uid)) drop(uid);
    const prec = precRef.current >= 0 ? precRef.current : 2;
    const k = chart?.candles ?? [];
    for (const st of studies) {
      if (!want.has(st.uid)) continue;
      const def = STUDY_BY_TYPE.get(st.type)!;
      const out = studyOuts.get(st.uid)!;
      const own = def.pane === "own";
      let e = refs.get(st.uid);
      if (!e) {
        const entry: StudyEntry = {
          own, lines: new Map(), hist: null, band: null, bandHost: null, levels: [], levelsKey: "", dataKey: "",
          first: () => entry.hist ?? entry.lines.values().next().value ?? null,
        };
        e = entry;
        refs.set(st.uid, e);
      }
      const entry = e;
      const fmt = out.fmt
        ? { type: "custom" as const, formatter: out.fmt, minMove: 1e-10 }
        : { type: "price" as const, precision: prec, minMove: Math.pow(10, -prec) };
      // Where new series go: the study's own pane (made on first series), or the price pane.
      const paneIdx = () => {
        if (!own) return 0;
        const f = entry.first();
        if (f) return f.getPane().paneIndex();
        panesChanged = true;
        return c.panes().length;
      };
      const base = { priceLineVisible: false, crosshairMarkerVisible: false, priceFormat: fmt, ...(own ? {} : { autoscaleInfoProvider: () => null }) };
      // Histogram first so lines draw over it.
      if (out.hist && !entry.hist) entry.hist = c.addSeries(HistogramSeries, { ...base, lastValueVisible: false }, paneIdx());
      if (!out.hist && entry.hist) { try { c.removeSeries(entry.hist); } catch { /* ignore */ } entry.hist = null; }
      const lineIds = new Set(out.lines.map((l) => l.id));
      for (const [id, sr] of entry.lines) if (!lineIds.has(id)) { try { c.removeSeries(sr); } catch { /* ignore */ } entry.lines.delete(id); entry.dataKey = ""; }
      for (const l of out.lines) {
        let sr = entry.lines.get(l.id);
        if (!sr) {
          sr = c.addSeries(LineSeries, { ...base, lastValueVisible: true }, paneIdx());
          entry.lines.set(l.id, sr);
          entry.dataKey = "";
        }
        sr.applyOptions({ color: css(l.color), lineWidth: l.width as 1, lineStyle: LINE_STYLE[l.style], priceFormat: fmt });
        // Own-pane studies keep their guide levels (RSI 70/30, Stoch 80/20) in view.
        if (own && out.levels?.length) {
          const lvMin = Math.min(...out.levels.map((x) => x.v)), lvMax = Math.max(...out.levels.map((x) => x.v));
          sr.applyOptions({
            autoscaleInfoProvider: (orig: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
              const r = orig();
              const lo = Math.min(lvMin, r?.priceRange?.minValue ?? lvMin), hi = Math.max(lvMax, r?.priceRange?.maxValue ?? lvMax);
              return { priceRange: { minValue: lo, maxValue: hi }, margins: { above: 6, below: 6 } };
            },
          });
        }
      }
      entry.hist?.applyOptions({ priceFormat: fmt });
      // Data: full set when anything but the newest bar changed, else just the newest bar.
      const key = `${chart?.coin}|${interval}|${k[0]?.t}|${k.length}|${JSON.stringify(st.v)}`;
      const pt = (p: { t: number; v: number; color?: string }) => (p.color ? { time: ts(p.t), value: p.v, color: css(p.color) } : { time: ts(p.t), value: p.v });
      try {
        if (key !== entry.dataKey) {
          entry.dataKey = key;
          for (const l of out.lines) entry.lines.get(l.id)?.setData(l.pts.map(pt));
          entry.hist?.setData(out.hist ? out.hist.pts.map(pt) : []);
        } else {
          for (const l of out.lines) { const last = l.pts[l.pts.length - 1]; if (last) entry.lines.get(l.id)?.update(pt(last)); }
          const hl = out.hist?.pts[out.hist.pts.length - 1];
          if (hl) entry.hist?.update(pt(hl));
        }
      } catch { entry.dataKey = ""; }
      // Guide levels (RSI 70/30, MACD zero) as dashed price lines.
      const host = entry.first();
      const lk = JSON.stringify(out.levels ?? []);
      if (host && lk !== entry.levelsKey) {
        for (const l of entry.levels) { try { host.removePriceLine(l); } catch { /* ignore */ } }
        entry.levels = (out.levels ?? []).map((lv) => host.createPriceLine({ price: lv.v, color: lv.color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: "" }));
        entry.levelsKey = lk;
      }
      // Band fill (Bollinger, AVWAP σ) on the study's first line.
      const bandHost = (entry.lines.values().next().value ?? null) as ISeriesApi<SeriesType> | null;
      if (out.band && bandHost) {
        if (!entry.band || entry.bandHost !== bandHost) {
          if (entry.band && entry.bandHost) { try { entry.bandHost.detachPrimitive(entry.band); } catch { /* ignore */ } }
          entry.band = new BandLayer();
          bandHost.attachPrimitive(entry.band);
          entry.bandHost = bandHost;
        }
        entry.band.enabled = true;
        entry.band.color = out.band.color;
        entry.band.times = k.map((x) => x.t);
        entry.band.iv = CHART_INTERVALS[interval];
        entry.band.points = out.band.pts;
        entry.band.refresh();
      } else if (entry.band) {
        entry.band.enabled = false;
        entry.band.refresh();
      }
    }
    if (panesChanged) relayoutPanes(c);
  }, [studyOuts, studies, interval, settings.showOn, chart?.coin, chart?.candles]);

  // ── Volume is an indicator: on / hidden / off ──
  useEffect(() => {
    volRef.current?.applyOptions({ visible: on(indicators.volume) });
    try { chartRef.current?.priceScale("vol").applyOptions({ scaleMargins: { top: 1 - settings.volume.height / 100, bottom: 0 } }); } catch { /* ignore */ }
  }, [indicators.volume, chart, settings.volume.height]);

  // ── Legend values (hover, else latest) ──
  const lastK = displayCandles[displayCandles.length - 1];
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!snapRef) return;
    snapRef.current = {
      chart: () => boxRef.current,
      shot: () => { try { return chartRef.current?.takeScreenshot(true, false) ?? null; } catch { return null; } },
      prepare: () => { drawRef.current?.deselect(); chartRef.current?.clearCrosshairPosition(); setSettingsFor(null); },
    };
    return () => { snapRef.current = null; };
  }, [snapRef]);
  const liveLeg = lastK ? { o: lastK.o, h: lastK.h, l: lastK.l, c: lastK.c, v: lastK.v * lastK.c, t: lastK.t } : null;
  const leg = hover && !(liveLeg && hover.t === liveLeg.t) ? hover : liveLeg;
  const prec = leg ? precisionFor(leg.c) : 2;
  const chg = leg ? leg.c - leg.o : 0;
  const chgPct = leg && leg.o ? (chg / leg.o) * 100 : 0;
  // Legend numbers take the chart theme's candle colours.
  const tone = themePair(look);
  const toneStyle = { color: chg >= 0 ? tone.up : tone.down };
  const atT = hoverT ?? lastK?.t ?? null;
  const deltaAt = atT != null && chart ? chart.delta.find((d) => d.t === atT)?.net : undefined;
  const vwapNow = chart && on(indicators.vwap) ? vwapSeries(chart.candles, { src: settings.vwap.src, anchor: settings.vwap.anchor }).slice(-1)[0]?.v : undefined;
  const liqNear = on(indicators.liqs) && liqView && of.lastPx ? nearestClusters(liqView.levels, of.lastPx, settings.liqs.range / 100) : null;
  // Kept short so it fits one legend row on a narrow chart: prices are on the axis pills.
  const liqLegend = (() => {
    const m = liqMap?.map;
    if (!m) return null;
    const part = (n: { usd: number; dist: number } | null, arrow: string) =>
      n ? `${arrow} ${fmtUsd(n.usd).replace("+", "")} ${n.dist >= 0 ? "+" : ""}${(n.dist * 100).toFixed(1)}%` : null;
    const parts = [part(liqNear?.below ?? null, "↓"), part(liqNear?.above ?? null, "↑")].filter(Boolean);
    const cov = m.coverage != null ? `${Math.round(m.coverage * 100)}% of OI` : null;
    return [parts.length ? parts.join("  ") : `none within ±${settings.liqs.range}%`, cov].filter(Boolean).join(" · ");
  })();
  const nearLiqs = on(indicators.liqs) && of.lastPx
    ? Math.min(settings.liqs.count, liqLevels.filter((l) => Math.abs(l.px - (of.lastPx as number)) / (of.lastPx as number) <= settings.liqs.range / 100).length)
    : 0;
  const heatMins = of.layers?.heat.length ? Math.round((of.layers.heat[of.layers.heat.length - 1].t - of.layers.heat[0].t) / 60000) : 0;

  const ivMs = CHART_INTERVALS[interval];
  const offTf = (key: string) => !visibleOn(settings.showOn, key, ivMs);
  const indValue = (id: IndicatorId): string => {
    const why = unsupportedReason(id, interval, coin, settings);
    if (why) return why;
    if (offTf(id)) return `Hidden on ${interval} · change in Visibility`;
    switch (id) {
      case "volume": return leg?.v != null ? fmtUsd(leg.v).replace("+", "") : "";
      case "vwap": return vwapNow != null ? vwapNow.toFixed(prec) : "";
      case "profile": return profile ? `POC ${profile.poc.toFixed(prec)}` : "";
      case "vpvr": return vpvr ? `POC ${vpvr.poc.toFixed(prec)}${settings.vpvr.display === "total" ? "" : vpvr.measured >= 0.5 ? " · buy/sell from trades" : " · buy/sell estimated"}` : "";
      // Heatmaps carry no legend text (Sid: not needed); only say so when a coin has nothing to show.
      case "heatmap": return bookHeat?.length || heatMins > 0 ? "" : bookHeat === undefined ? "Couldn't load, retrying" : !bookHeat ? "Loading" : "Not recorded for this coin";
      case "bubbles": return `≥ ${fmtUsd(settings.bubbles.min || of.whaleMin).replace("+", "")}`;
      case "liqheat": return liqHeat === undefined ? "Couldn't load, retrying" : !liqHeat ? "Loading" : liqHeat.frames.length ? "" : "Not recorded for this coin";
      case "liqs": return liqLegend ?? (liqMap?.stale ? `Map offline · ${nearLiqs} levels from 240 wallets` : `${nearLiqs} within ±${settings.liqs.range}%`);
      case "delta": return deltaAt != null ? fmtUsd(deltaAt) : "—";
      case "cvd": {
        // Value at the hovered bar (or the latest), read back from whichever CVD series is drawn.
        const ser = (settings.cvd.plot === "candles" ? cvdCandleRef.current : cvdRef.current) as ISeriesApi<SeriesType> | null;
        const data = (ser?.data() ?? []) as { time: Time; value?: number; close?: number }[];
        let pt = data[data.length - 1];
        if (atT != null) { const want = ts(atT); for (let k = data.length - 1; k >= 0; k--) if ((data[k].time as number) <= want) { pt = data[k]; break; } }
        const v = pt?.value ?? pt?.close;
        const note = of.chart?.deltaSource === "live" ? " · since tab opened" : settings.cvd.reset === "daily" ? " · today" : settings.cvd.reset === "window" ? ` · last ${settings.cvd.window} bars` : "";
        return v != null ? `${fmtUsd(v)}${note}` : note.replace(" · ", "");
      }
      case "dvol": {
        if (!vol || vol.coverage === "none" || (coin !== "BTC" && coin !== "ETH")) return `n/a for ${coin} · BTC & ETH only`;
        const at = atT != null ? dvolAligned.find((x) => x.t === atT)?.v : undefined;
        return (at ?? vol.dvolNow)?.toFixed(1) ?? "loading";
      }
      case "rv": {
        const at = atT != null ? rvSeries.find((x) => x.t === atT)?.v : undefined;
        return `${rvBars} bars · ${(at ?? rvSeries[rvSeries.length - 1]?.v)?.toFixed(1) ?? "—"}`;
      }
      case "oi": {
        const last = oiBars[oiBars.length - 1];
        const at = atT != null ? oiBars.find((b) => b.t === atT) ?? last : last;
        if (!at) return oiQ.isLoading ? "loading" : "no history yet";
        const u = (v: number) => fmtUsd(v).replace("+", "");
        return `O ${u(at.o)}  H ${u(at.h)}  L ${u(at.l)}  C ${u(at.oi)}`;
      }
      case "regimes": {
        const last = oiBars[oiBars.length - 1];
        const at = atT != null ? oiBars.find((b) => b.t === atT) ?? last : last;
        if (!at) return oiQ.isLoading ? "loading" : "no history yet";
        return `${at.chg >= 0 ? "+" : ""}${at.chg.toFixed(2)}% · ${REGIME_STYLE[at.regime].label}`;
      }
      case "funding": {
        let at = fundBars[fundBars.length - 1];
        if (atT != null) at = [...fundBars].reverse().find((b) => b.t <= atT) ?? at;
        if (!at) return fundQ.isLoading ? "loading" : "—";
        const fu = FUND_UNITS[settings.funding.unit];
        const r = at.rate * fu.mult;
        return `${r >= 0 ? "+" : ""}${r.toFixed(fu.dp)}%${fu.suffix}${settings.funding.unit !== "apr" ? ` · ${(at.rate * 24 * 365).toFixed(1)}% APR` : ""}`;
      }
      case "absorption": {
        const n = absMarks.length;
        const last = chart?.delta[chart.delta.length - 1];
        return `${n} flagged${last ? ` · Δ ${fmtUsd(last.net)}` : ""}`;
      }
      case "barstats": return chart?.deltaSource === "live" ? "delta since tab opened" : "";
      case "optlvl": {
        const v = optView;
        if (!v) return vol?.loading ? "loading" : "—";
        const parts: string[] = [];
        if (settings.optlvl.walls) {
          // Coins without full chains show no walls; the settings hint says why.
          if (v.call || v.put) parts.push(`C ${v.call ? fmtPct(pctFrom(v.call.strike, v.spot)) : "—"} · P ${v.put ? fmtPct(pctFrom(v.put.strike, v.spot)) : "—"}`);
        }
        const d = v.ranges.find((m) => m.key === "1d") ?? v.moves.find((m) => m.key === "1d");
        if (d) parts.push(`today ±${d.pct.toFixed(1)}%${v.source === "rv" ? " (realised)" : ""}`);
        return parts.join("  ·  ");
      }
      case "gex": {
        const s = vol?.surface;
        if (!s) return vol?.coverage === "none" ? `no listed ${coin} options` : "loading";
        return `top ${settings.gex.count} within ±10%`;
      }
      default: return "";
    }
  };

  const LOWER: IndicatorId[] = ["delta", "cvd", "dvol", "rv", "oi", "regimes", "funding", "barstats", "absorption"];
  // Lower-pane indicators that aren't drawn here (can't work, hidden, or off on this
  // timeframe) have no pane, so they're listed in the price legend where they can be switched back.
  const cant = (id: IndicatorId) => !!unsupportedReason(id, interval, coin, settings) || offTf(id);
  const drawn = (id: IndicatorId) => on(indicators[id]);
  const priceInds = INDICATORS.filter((i) => (!LOWER.includes(i.id) || !drawn(i.id)) && rawIndicators[i.id] !== "off");
  const volInds = INDICATORS.filter((i) => (i.id === "dvol" || i.id === "rv") && drawn(i.id));
  const rowProps = (id: IndicatorId) => ({
    label: INDICATORS.find((i) => i.id === id)!.label,
    value: indValue(id),
    hidden: rawIndicators[id] === "hidden",
    blocked: cant(id),
    onHide: () => toggleHide(id),
    onRemove: () => remove(id),
    onSettings: SETTING_FIELDS[id] ? () => openSettings(id) : undefined,
    settingsOpen: settingsFor === id,
    dot: swatchFor(id, settings, look),
  });
  const paneLegend = (id: IndicatorId, top: number | null | undefined) =>
    drawn(id) && top != null ? (
      <div style={{ top: top + 4 }} className="absolute left-1.5 z-20 pointer-events-none select-none mako-legend flex flex-col gap-0.5 px-1.5">
        <LegendRow {...rowProps(id)} />
      </div>
    ) : null;

  // ── Study legend rows ──
  const studyDrawn = (st: Study) => st.state === "on" && !offTf(st.uid);
  const studyRow = (st: Study) => {
    const def = STUDY_BY_TYPE.get(st.type)!;
    const out = studyOuts.get(st.uid);
    const fmt = out?.fmt ?? ((v: number) => v.toFixed(prec));
    const at = (pts: { t: number; v: number }[]) => {
      if (!pts.length) return undefined;
      if (atT == null) return pts[pts.length - 1].v;
      // Points are time-sorted: binary search for the hovered bar.
      let lo = 0, hi = pts.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (pts[m].t <= atT) lo = m; else hi = m - 1; }
      return pts[lo].t <= atT ? pts[lo].v : undefined;
    };
    const values: { text: string; color: string }[] = [];
    if (out && studyDrawn(st)) {
      for (const l of out.lines) { const v = at(l.pts); if (v != null) values.push({ text: `${l.name ? l.name + " " : ""}${fmt(v)}`, color: css(l.pts[l.pts.length - 1]?.color && l.pts[l.pts.length - 1].color !== CLEAR ? l.pts[l.pts.length - 1].color! : l.color) }); }
      if (out.hist) { const v = at(out.hist.pts); if (v != null) values.push({ text: fmt(v), color: v >= 0 ? UP : DOWN }); }
    }
    const firstColor = String(st.v.color ?? st.v.up ?? st.v.kColor ?? "#EDEDEF");
    return (
      <LegendRow
        key={st.uid}
        label={def.title(st.v)}
        value={offTf(st.uid) ? `Hidden on ${interval} · change in Visibility` : ""}
        values={values}
        hidden={st.state === "hidden"}
        blocked={offTf(st.uid)}
        onHide={() => setStudies((ss) => ss.map((x) => (x.uid === st.uid ? { ...x, state: x.state === "hidden" ? "on" : "hidden" } : x)))}
        onRemove={() => { setStudies((ss) => ss.filter((x) => x.uid !== st.uid)); if (settingsFor === st.uid) setSettingsFor(null); }}
        onSettings={() => openSettings(st.uid)}
        settingsOpen={settingsFor === st.uid}
        dot={css(firstColor)}
      />
    );
  };
  const priceStudies = studies.filter((st) => STUDY_BY_TYPE.get(st.type)?.pane === "price" || !studyDrawn(st));
  const paneStudies = studies.filter((st) => STUDY_BY_TYPE.get(st.type)?.pane === "own" && studyDrawn(st));

  // ── Double-click a plotted line (or anywhere in an indicator's own pane) = its settings,
  //    like TradingView / MMT. Drawings handle their own double-click before the chart sees it.
  dblRef.current = (p) => {
    const owners: [ISeriesApi<SeriesType> | null, string][] = [
      [vwapRef.current, "vwap"], ...vwapBandRefs.current.map((r) => [r, "vwap"] as [ISeriesApi<SeriesType> | null, string]),
      [cvdRef.current, "cvd"], [cvdCandleRef.current, "cvd"], [deltaRef.current, "delta"],
      [oiLineRef.current, "oi"], [oiLine2Ref.current, "oi"], [fundRef.current, "funding"],
      [rvRef.current, "rv"], [dvolRef.current, "dvol"], [volRef.current, "volume"], [statsSeriesRef.current, "barstats"],
    ];
    for (const [uid, e] of studyRefs.current) {
      if (e.hist) owners.push([e.hist, uid]);
      for (const sr of e.lines.values()) owners.push([sr, uid]);
    }
    const usable = (k: string) => (studies.some((x) => x.uid === k) || (SETTING_FIELDS[k as IndicatorId] && rawIndicators[k as IndicatorId] !== "off")) ? k : null;
    let key: string | null = null;
    if (p.hoveredSeries) key = usable(owners.find(([sr]) => sr === p.hoveredSeries)?.[1] ?? "");
    // Volume profile rows (a drawn layer, not a series), price pane only.
    const prof = profRef.current;
    if (!key && p.point && (p.paneIndex ?? 0) === 0 && prof?.owner) {
      let w = 0;
      try { w = chartRef.current?.paneSize(0).width ?? 0; } catch { /* ignore */ }
      if (w && prof.hit(p.point.x, p.point.y, w)) key = usable(prof.owner);
    }
    const lmap = liqMapRef.current;
    if (!key && p.point && (p.paneIndex ?? 0) === 0 && lmap?.enabled) {
      let w = 0;
      try { w = chartRef.current?.paneSize(0).width ?? 0; } catch { /* ignore */ }
      if (w && lmap.bandAt(p.point.x, p.point.y, w)) key = usable("liqs");
    }
    // Our own hit test: the line whose value at the clicked bar is within 6px of the cursor.
    if (!key && p.point) {
      let best = 7;
      for (const [sr, k] of owners) {
        if (!sr || !usable(k)) continue;
        let pane = -1;
        try { pane = sr.getPane().paneIndex(); } catch { continue; }
        if (pane !== (p.paneIndex ?? 0)) continue;
        const d = p.seriesData.get(sr) as { value?: number; close?: number } | undefined;
        const v = d?.value ?? d?.close;
        if (v == null || !Number.isFinite(v)) continue;
        const y = sr.priceToCoordinate(v);
        if (y == null) continue;
        // Lower panes also fall back to "whole pane" below, so the price pane is what this is for.
        const dist = Math.abs(y - p.point.y);
        if (dist < best) { best = dist; key = k; }
      }
    }
    if (!key && p.paneIndex != null && p.paneIndex > 0) {
      // Lower panes belong to one indicator (or CVD + delta: CVD first, it's the one on the axis).
      const inPane = owners.filter(([sr]) => { try { return !!sr && sr.getPane().paneIndex() === p.paneIndex; } catch { return false; } }).map(([, k]) => k);
      key = usable(inPane.includes("cvd") && on(indicators.cvd) ? "cvd" : inPane[0] ?? "");
    }
    if (key) setSettingsFor(key);
  };

  // ── What the settings panel is editing ──
  const target: SettingsTarget | null = (() => {
    if (!settingsFor) return null;
    const st = studies.find((x) => x.uid === settingsFor);
    if (st) {
      const def = STUDY_BY_TYPE.get(st.type)!;
      return {
        key: st.uid, title: def.title(st.v), desc: def.desc, fields: def.fields, values: st.v,
        set: (k: string, v: FieldValue) => setStudies((ss) => ss.map((x) => (x.uid === st.uid ? { ...x, v: { ...x.v, [k]: v } } : x))),
        reset: () => setStudies((ss) => ss.map((x) => (x.uid === st.uid ? { ...x, v: { ...def.defaults, color: x.v.color ?? def.defaults.color } as Values } : x))),
        showOn: settings.showOn[st.uid],
        setShowOn: (v) => setSettings((s0) => ({ ...s0, showOn: { ...s0.showOn, [st.uid]: v } })),
      };
    }
    const id = settingsFor as IndicatorId;
    const fields = SETTING_FIELDS[id];
    if (!fields || rawIndicators[id] === undefined || rawIndicators[id] === "off") return null;
    const sk = id as keyof Omit<ChartSettings, "showOn" | "rev">;
    const info = INDICATORS.find((i) => i.id === id);
    return {
      key: id, title: info?.label ?? id, desc: info?.desc, fields, values: settings[sk] as unknown as Values,
      set: (k: string, v: FieldValue) => setSettings((s0) => ({ ...s0, [sk]: { ...s0[sk], [k]: v } })),
      reset: () => setSettings((s0) => ({ ...s0, [sk]: structuredClone(DEFAULT_SETTINGS[sk]) })),
      showOn: settings.showOn[id],
      setShowOn: (v) => setSettings((s0) => ({ ...s0, showOn: { ...s0.showOn, [id]: v } })),
    };
  })();

  const toggleHide = (id: IndicatorId) => setIndicators((s) => ({ ...s, [id]: s[id] === "hidden" ? "on" : "hidden" }));
  const remove = (id: IndicatorId) => setIndicators((s) => ({ ...s, [id]: "off" }));

  return (
    <div className="w-full h-full flex">
    <DrawToolbar ui={drawUi} ctrl={drawRef.current} />
    <div ref={boxRef} className="@container relative flex-1 min-w-0 h-full">
      <div ref={wrapRef} data-snap-canvas className="absolute inset-0" />
      <DrawSelectionBar ui={drawUi} ctrl={drawRef.current} />
      {mag && <MagCard mag={mag} prec={prec} width={boxRef.current?.clientWidth ?? 0} height={boxRef.current?.clientHeight ?? 0} />}
      <DrawTextEditor ui={drawUi} ctrl={drawRef.current} />

      {/* Legend — price pane */}
      <div ref={legendRef} className="mako-legend absolute left-1.5 top-1.5 z-20 pointer-events-none select-none px-1.5 py-1">
        <div className="flex items-center gap-2 text-[13px] whitespace-nowrap">
          <span className="font-semibold text-txt-primary">{coin}-PERP</span>
          <span className="text-txt-muted">Hyperliquid</span>
          <span className="text-txt-muted">·</span>
          <span className="text-txt-secondary">{interval}</span>
          {priceInds.length + priceStudies.length > 0 && (
            <button
              data-snap-skip
              onClick={() => setLegend(!legendOpen)}
              aria-label={legendOpen ? "Hide indicator list" : "Show indicator list"}
              className={cn(
                "pointer-events-auto flex items-center gap-1 h-5 min-w-6 justify-center rounded-md px-1 text-[12px] text-txt-muted hover:text-txt-primary hover:bg-white/[0.08]",
                !legendOpen && "border border-border bg-elevated/90 px-1.5",
              )}
            >
              {legendOpen ? <CaretUp size={14} /> : <CaretDown size={14} />}
              {!legendOpen && <span className="ds-num">{priceInds.length + priceStudies.length}</span>}
            </button>
          )}
        </div>
        {leg && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 ds-num text-[13px] whitespace-nowrap">
            <span className="text-txt-muted">O <span style={toneStyle}>{leg.o.toFixed(prec)}</span></span>
            <span className="text-txt-muted">H <span style={toneStyle}>{leg.h.toFixed(prec)}</span></span>
            <span className="text-txt-muted">L <span style={toneStyle}>{leg.l.toFixed(prec)}</span></span>
            <span className="text-txt-muted">C <span style={toneStyle}>{leg.c.toFixed(prec)}</span></span>
            <span style={toneStyle}>{chg >= 0 ? "+" : ""}{chg.toFixed(prec)} ({chgPct >= 0 ? "+" : ""}{chgPct.toFixed(2)}%)</span>
          </div>
        )}
        {priceInds.length + priceStudies.length > 0 && legendOpen && (
          <div className="mt-1 flex flex-col">
            {priceInds.map((i) => (
              <LegendRow key={i.id} {...rowProps(i.id)} />
            ))}
            {priceStudies.map(studyRow)}
          </div>
        )}
      </div>

      {/* Legend — lower pane */}
      {paneLegend("oi", paneTops.oi)}
      {paneLegend("absorption", paneTops.absorption)}
      {/* Share of each regime over the last N bars, on the pane's own header row. */}
      {drawn("regimes") && paneTops.regimes != null && (
        <div className="mako-legend absolute left-1.5 z-20 px-1.5 pointer-events-none select-none flex items-center gap-5 whitespace-nowrap" style={{ top: paneTops.regimes + 4 }}>
          <LegendRow {...rowProps("regimes")} />
          {oiBars.length > 0 && <div className="hidden @min-[600px]:flex items-center gap-3 text-[12px]">
          <span className="text-txt-muted hidden @min-[900px]:inline">Last {REG_WIN} bars</span>
          {(["long-build", "short-build", "short-cover", "long-unwind"] as const).map((r) => (
            <span key={r} className="flex items-center gap-1.5 text-txt-secondary ds-num">
              <span className="w-1.5 h-1.5 rounded-sm" style={{ background: REGIME_STYLE[r].color }} />
              <span className="hidden @min-[900px]:inline">{REGIME_STYLE[r].label}</span>
              <span className="text-txt-primary">{Math.round((regimeView.share[r] ?? 0) * 100)}%</span>
            </span>
          ))}
          </div>}
        </div>
      )}
      {paneLegend("funding", paneTops.funding)}
      {paneLegend("barstats", paneTops.stats)}
      {paneLegend("delta", paneTops.delta)}
      {paneLegend("cvd", paneTops.cvd)}
      {/* Legend — vol pane */}
      {volInds.length > 0 && paneTops.vol != null && (
        <div className="absolute left-1.5 z-20 pointer-events-none select-none mako-legend flex flex-col gap-0.5 px-1.5" style={{ top: paneTops.vol + 4 }}>
          {volInds.map((i) => (
            <LegendRow key={i.id} {...rowProps(i.id)} />
          ))}
        </div>
      )}

      {paneStudies.map((st) => paneTops[st.uid] != null && (
        <div key={st.uid} className="absolute left-1.5 z-20 pointer-events-none select-none mako-legend flex flex-col gap-0.5 px-1.5" style={{ top: (paneTops[st.uid] as number) + 4 }}>
          {studyRow(st)}
        </div>
      ))}

      {target && (
        <div className="absolute z-40 top-2 right-[78px] bottom-10 pointer-events-none flex items-start justify-end">
          <IndicatorSettingsPanel target={target} iv={ivMs} onClose={() => setSettingsFor(null)} />
        </div>
      )}

      {!chart && <div className="mako-late absolute inset-0 flex items-center justify-center text-[12px] text-txt-muted">Loading chart…</div>}
      {awayFromLive && chart && (
        <Button size="sm" variant="soft" onClick={resetView} tip="Scroll to the latest bar" tipSide="top" className="absolute bottom-9 right-[86px] z-20">
          Latest <span aria-hidden>»</span>
        </Button>
      )}
    </div>
    </div>
  );
}

function LegendRow({ label, value, values, hidden, blocked, onHide, onRemove, onSettings, settingsOpen, dot }: {
  label: string; value: string; values?: { text: string; color: string }[]; hidden: boolean; blocked?: boolean; onHide: () => void; onRemove: () => void;
  onSettings?: () => void; settingsOpen?: boolean; dot?: string;
}) {
  // TradingView-style row: the whole row is a target (double-click = settings), and the
  // hover buttons are 24px squares rather than bare 14px icons.
  return (
    <div
      onDoubleClick={onSettings}
      className={cn(
        "group flex items-center gap-2 h-[26px] pl-1.5 pr-0.5 -ml-1.5 text-[13px] pointer-events-auto w-fit rounded-md border border-transparent cursor-default transition-colors",
        settingsOpen ? "bg-white/[0.07] border-white/[0.1]" : "hover:bg-white/[0.05] hover:border-white/[0.08]",
      )}
    >
      {dot && <span className={cn("w-2.5 h-[3px] rounded-full shrink-0", blocked && "opacity-40")} style={{ background: dot }} />}
      <span className={cn(hidden || blocked ? "text-txt-dim" : "text-txt-secondary")}>{label}</span>
      {value && <span className={cn(blocked ? "text-txt-muted" : "ds-num", !blocked && (hidden ? "text-txt-dim" : "text-txt-primary"))}>{value}</span>}
      {!hidden && values?.map((v, i) => <span key={i} className="ds-num" style={{ color: v.color }}>{v.text}</span>)}
      <span className={cn("items-center gap-0.5", settingsOpen ? "flex" : "hidden group-hover:flex group-focus-within:flex")}>
        {onSettings && (
          <Button square size="xs" on={settingsOpen || undefined} onClick={onSettings} tip="Settings (or double-click the row)"><GearSix size={15} /></Button>
        )}
        <Button square size="xs" onClick={onHide} tip={hidden ? "Show" : "Hide"}>{hidden ? <EyeSlash size={15} /> : <Eye size={15} />}</Button>
        <Button square size="xs" onClick={onRemove} tip="Remove"><X size={14} /></Button>
      </span>
    </div>
  );
}

/** Keep a strip clear for each legend, so names and values never sit on the data. */
function fitHeaders(c: IChartApi, legendH: number) {
  const HEAD = 34;
  c.panes().forEach((p, i) => {
    const h = p.getHeight();
    if (h < 20) return;
    // Price pane: the legend plus the high label. A long list stops at about a third
    // of the pane, so many indicators can't squash the candles.
    const top = i === 0 ? Math.min(0.38, Math.max(0.12, (legendH + 26) / h)) : Math.min(0.5, HEAD / h);
    const sc = c.priceScale("right", i);
    const now = sc.options().scaleMargins;
    if (Math.abs(now.top - top) < 0.004) return;
    sc.applyOptions({ scaleMargins: { top, bottom: i === 0 ? 0.08 : 0.1 } });
  });
}

/** Main pane gets most of the height; each lower pane shares the rest. */
function relayoutPanes(c: IChartApi) {
  try {
    const panes = c.panes();
    const n = panes.length;
    if (n <= 1) return;
    // The bar-statistics pane (transparent carrier series) only needs ~3 text rows.
    const isStats = (i: number) => panes[i].getSeries().some((s) => (s.options() as { color?: string }).color === "rgba(0,0,0,0)");
    const lower = [...Array(n).keys()].slice(1);
    const statsN = lower.filter(isStats).length;
    const main = n === 2 ? 0.75 : 0.62;
    const statsF = 0.16;
    const otherN = lower.length - statsN;
    const mainF = otherN === 0 ? 1 - statsF * statsN : main;
    panes[0].setStretchFactor(mainF);
    for (const i of lower) panes[i].setStretchFactor(isStats(i) ? statsF : (1 - mainF - statsF * statsN) / Math.max(1, otherN));
  } catch { /* ignore */ }
}


// ── Heatmap magnifier card (OpenMarket-style): 3 moments × 7 price rows around the cursor ──
function MagCard({ mag, prec, width, height }: { mag: { x: number; y: number; kind: "liq" | "book"; grid: MagGrid }; prec: number; width: number; height: number }) {
  const { grid } = mag;
  const fmt = (v: number | null) => {
    if (v == null) return "—";
    if (v <= 0) return "0";
    if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
    if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e7 ? 1 : 2)}M`;
    if (v >= 1e3) return `${(v / 1e3).toFixed(v >= 1e4 ? 0 : 1)}K`;
    return v.toFixed(0);
  };
  // Biggest row (summed over the 3 moments) gets the highlight.
  let best = -1, bestSum = 0;
  grid.rows.forEach((r, i) => { const s = r.vals.reduce<number>((a, v) => a + (v ?? 0), 0); if (s > bestSum) { bestSum = s; best = i; } });
  const W = 262, H = 26 + grid.rows.length * 24;
  let left = mag.x + 18, top = mag.y - H / 2;
  if (left + W > width - 70) left = mag.x - W - 18;
  top = Math.max(6, Math.min(height - H - 30, top));
  const fmtT = (t: number | null) => (t == null ? "" : new Date(t).toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit" }));
  return (
    <div className="absolute z-30 pointer-events-none select-none rounded-lg border border-white/10 bg-panel/95 shadow-xl overflow-hidden" style={{ left, top, width: W }}>
      <div className="flex items-center justify-between gap-2 whitespace-nowrap px-2 h-[26px] text-[11px] text-txt-muted border-b border-white/[0.06]">
        <span>{mag.kind === "liq" ? "Liquidations · USD" : "Resting orders · USD"}</span>
        <span className="ds-num">{[...new Set([fmtT(grid.times.find((t) => t != null) ?? null), fmtT([...grid.times].reverse().find((t) => t != null) ?? null)])].filter(Boolean).join(" to ")}</span>
      </div>
      {grid.rows.map((r, i) => {
        const hot = i === best;
        return (
          <div key={r.px} className={`grid grid-cols-[1fr_1fr_1fr_76px] h-6 items-center ds-num text-[12px] ${hot ? "bg-[#F5E23D] text-black font-semibold" : "text-txt-primary"}`}>
            {r.vals.map((v, j) => {
              const centre = i === 3 && j === 1;
              const est = r.est?.[j];
              return (
                <div key={j} className={`h-full flex items-center justify-center border-r ${hot ? "border-black/10" : "border-white/[0.05]"} ${centre ? (hot ? "outline outline-2 -outline-offset-2 outline-black/70 text-[13px] font-bold" : "outline outline-1 -outline-offset-2 outline-white/60 text-[13px] font-bold") : ""} ${est && !hot ? "text-txt-muted" : ""}`}>
                  {est && v ? "~" : ""}{fmt(v)}
                </div>
              );
            })}
            <div className={`h-full flex items-center justify-end pr-2 ${hot ? "" : "text-txt-secondary bg-white/[0.03]"}`}>{r.px.toFixed(prec)}</div>
          </div>
        );
      })}
    </div>
  );
}
