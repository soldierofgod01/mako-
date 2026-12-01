"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  createChart,
  createSeriesMarkers,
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
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { ChevronDown, ChevronUp, Eye, EyeOff, Settings2, X } from "lucide-react";
import { absorptionMarks, heikinAshi, volumeProfile, vwapSeries, type VolumeProfile } from "@/lib/bias/chart-math";
import { fmtUsd } from "@/lib/bias/engine";
import { buildFootprint, niceStep } from "@/lib/bias/footprint";
import type { LiqLevel } from "@/lib/cohorts/cohorts";
import type { VolState } from "@/lib/vol/use-vol";
import { rollingRv } from "@/lib/vol/options";
import { barEnd, CHART_INTERVALS, type ChartInterval, type OrderflowState } from "@/lib/hooks/use-orderflow";
import { AbsorptionBoxLayer, BandLayer, BarStatsLayer, BubbleLayer, CountdownLayer, FootprintLayer, HeatmapLayer, ProfileLayer } from "./primitives";
import { oiRegime, REGIME_STYLE, useFundingHistory, useOiHistory } from "@/lib/flow/use-positioning";
import { cn } from "@/lib/utils";
import { SETTING_FIELDS, unsupportedReason, type ChartSettings } from "./chart-settings";
import { DrawingController, type DrawUiState } from "./drawings";
import { DrawTextEditor, DrawToolbar } from "./draw-toolbar";
import { DrawSelectionBar } from "./draw-settings";
import type { SnapApi } from "./chart-snapshot";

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
const UP_VOL = "rgba(31,184,128,0.28)";
const DOWN_VOL = "rgba(239,68,68,0.28)";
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
function candleStyle(type: ChartType, footprint: boolean) {
  if (footprint) return { upColor: "rgba(31,184,128,0.10)", downColor: "rgba(239,68,68,0.10)", borderUpColor: "rgba(31,184,128,0.35)", borderDownColor: "rgba(239,68,68,0.35)", wickUpColor: UP, wickDownColor: DOWN, lastValueVisible: true, priceLineVisible: true };
  if (type === "bars" || type === "line" || type === "area")
    return { upColor: CLEAR, downColor: CLEAR, borderUpColor: CLEAR, borderDownColor: CLEAR, wickUpColor: CLEAR, wickDownColor: CLEAR, lastValueVisible: false, priceLineVisible: false };
  if (type === "hollow") return { upColor: CLEAR, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, lastValueVisible: true, priceLineVisible: true };
  return { upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, lastValueVisible: true, priceLineVisible: true };
}

export type IndicatorId = "volume" | "vwap" | "vpvr" | "profile" | "heatmap" | "footprint" | "bubbles" | "liqs" | "delta" | "cvd" | "dvol" | "rv" | "gex" | "oi" | "regimes" | "funding" | "absorption" | "barstats";
export type IndicatorState = "off" | "on" | "hidden";
export type Indicators = Record<IndicatorId, IndicatorState>;

const ALL_INDICATORS: { id: IndicatorId; label: string; desc: string }[] = [
  { id: "volume", label: "Volume", desc: "Traded volume per candle, in USD" },
  { id: "vwap", label: "VWAP", desc: "Daily volume-weighted average price, with σ bands" },
  { id: "vpvr", label: "Volume profile", desc: "Visible range · POC and value area" },
  { id: "profile", label: "Session volume profile", desc: "Today (UTC) · POC and value area" },
  { id: "heatmap", label: "Order book heatmap", desc: "Resting liquidity over time · live session" },
  { id: "footprint", label: "Footprint", desc: "Buy × sell volume per price inside each candle" },
  { id: "bubbles", label: "Large trades", desc: "Big market orders as bubbles · since the tab opened" },
  { id: "liqs", label: "Liquidation levels", desc: "Where tracked wallets get force-closed" },
  { id: "delta", label: "Delta", desc: "Net aggressive buying minus selling per candle" },
  { id: "cvd", label: "CVD", desc: "Cumulative volume delta" },
  { id: "dvol", label: "DVOL", desc: "Deribit 30-day implied vol · BTC and ETH" },
  { id: "rv", label: "Realised vol", desc: "Rolling realised vol, annualised" },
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
export const PARKED_INDICATORS: IndicatorId[] = ["heatmap", "footprint"];
export const INDICATORS = ALL_INDICATORS.filter((i) => !PARKED_INDICATORS.includes(i.id));

export const DEFAULT_INDICATORS: Indicators = {
  volume: "on", vwap: "off", vpvr: "off", profile: "off", heatmap: "off", footprint: "off", bubbles: "off", liqs: "off", delta: "off", cvd: "off", dvol: "off", rv: "off", gex: "off", oi: "off", regimes: "off", funding: "off", absorption: "off", barstats: "off",
};

const on = (s: IndicatorState) => s === "on";

/** Legend swatch per indicator — matches what's drawn. */
const SWATCH: Partial<Record<IndicatorId, string>> = {
  volume: "linear-gradient(90deg, rgba(31,184,128,0.6) 50%, rgba(239,68,68,0.6) 50%)",
  vwap: "#E0B341",
  vpvr: "linear-gradient(90deg, rgba(31,184,128,0.8) 50%, rgba(239,68,68,0.8) 50%)",
  profile: "linear-gradient(90deg, rgba(31,184,128,0.8) 50%, rgba(239,68,68,0.8) 50%)",
  liqs: "linear-gradient(90deg, #F59E0B 50%, #60A5FA 50%)",
  gex: "#A78BFA",
  delta: "linear-gradient(90deg, #1FB880 50%, #EF4444 50%)",
  cvd: "#EDEDEF",
  dvol: "#A78BFA",
  rv: "#38BDF8",
  oi: "linear-gradient(90deg, #1FB880 50%, #EF4444 50%)",
  regimes: "linear-gradient(90deg, #1FB880 25%, #EF4444 25% 50%, #38BDF8 50% 75%, #F59E0B 75%)",
  funding: "linear-gradient(90deg, #1FB880 50%, #EF4444 50%)",
  absorption: "linear-gradient(90deg, #38BDF8 50%, #F59E0B 50%)",
  barstats: "#9B9BA0",
  bubbles: "linear-gradient(90deg, #1FB880 50%, #EF4444 50%)",
};

/** Hyperliquid prices carry at most 5 significant figures, so BTC trades in whole
 *  dollars (60,367) and a $0.012345 coin in 6 decimals. Show exactly that many. */
export function precisionFor(px: number) {
  if (!(px > 0)) return 2;
  const intDigits = Math.floor(Math.log10(px)) + 1;
  return Math.min(8, Math.max(0, 5 - intDigits));
}
const ts = (ms: number) => Math.floor(ms / 1000) as UTCTimestamp;

interface Props {
  of: OrderflowState;
  coin: string;
  interval: ChartInterval;
  indicators: Indicators;
  setIndicators: (f: (i: Indicators) => Indicators) => void;
  liqLevels: LiqLevel[];
  vol?: VolState;
  chartType?: ChartType;
  scaleMode?: ScaleMode;
  viewCmd?: ViewCmd;
  /** Called when the view nears the oldest loaded candle. */
  onNeedOlder?: () => void;
  settings: ChartSettings;
  setSettings: (f: (s: ChartSettings) => ChartSettings) => void;
  /** Filled with a function that renders a shareable snapshot of the chart. */
  snapRef?: React.MutableRefObject<Pick<SnapApi, "chart" | "shot" | "prepare"> | null>;
}

interface Hover {
  o: number; h: number; l: number; c: number; v?: number; t: number;
}

export function OrderflowChart({ of, coin, interval, indicators: rawIndicators, setIndicators, liqLevels, vol, chartType = "candles", scaleMode = "normal", viewCmd, onNeedOlder, settings, setSettings, snapRef }: Props) {
  // An indicator that can't work on this coin / timeframe stays listed (with the reason)
  // but draws nothing: treat it as off for drawing.
  const indicators = useMemo(() => {
    const out = { ...rawIndicators };
    for (const id of Object.keys(out) as IndicatorId[]) if (out[id] === "on" && unsupportedReason(id, interval, coin)) out[id] = "hidden";
    return out;
  }, [rawIndicators, interval, coin]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const altRef = useRef<ISeriesApi<"Bar"> | ISeriesApi<"Line"> | ISeriesApi<"Area"> | null>(null);
  const countdownRef = useRef<CountdownLayer | null>(null);
  const drawRef = useRef<DrawingController | null>(null);
  const [drawUi, setDrawUi] = useState<DrawUiState>({ tool: "cursor", magnet: false, locked: false, hidden: false, selected: null, count: 0, editing: null, keepDrawing: false, iv: 60_000 });
  const intervalRef = useRef<ChartInterval>(interval);
  intervalRef.current = interval;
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
  const dvolRef = useRef<ISeriesApi<"Line"> | null>(null);
  const rvRef = useRef<ISeriesApi<"Line"> | null>(null);
  const gexLinesRef = useRef<IPriceLine[]>([]);
  const oiLineRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const regRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const regMarkRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const absPaneRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const absBoxRef = useRef<AbsorptionBoxLayer | null>(null);
  const fundRef = useRef<ISeriesApi<"Baseline"> | null>(null);
  const statsSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const statsLayerRef = useRef<BarStatsLayer | null>(null);
  const absMarkRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const gexKeyRef = useRef("");
  const hlRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const heatRef = useRef<HeatmapLayer | null>(null);
  const fpRef = useRef<FootprintLayer | null>(null);
  const bubbleRef = useRef<BubbleLayer | null>(null);
  const profRef = useRef<ProfileLayer | null>(null);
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
  // Settings popover for one indicator, anchored under its legend row.
  const [settingsFor, setSettingsFor] = useState<{ id: IndicatorId; top: number; left: number } | null>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!settingsFor) return;
    const close = (e: MouseEvent) => { if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) setSettingsFor(null); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setSettingsFor(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [settingsFor]);
  const openSettings = (id: IndicatorId, el: HTMLElement) => {
    const wrap = wrapRef.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!wrap) return;
    setSettingsFor((cur) => (cur?.id === id ? null : { id, top: r.bottom - wrap.top + 6, left: Math.max(6, r.left - wrap.left - 8) }));
  };
  const [paneTops, setPaneTops] = useState<Record<string, number | null>>({});

  const chart = of.chart && of.chart.interval === interval && of.chart.coin === coin ? of.chart : null;
  const showLower = on(indicators.delta) || on(indicators.cvd);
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
    return b - a >= 4 ? volumeProfile(k.slice(a, b + 1), settings.vpvr.rows, flowMap) : null;
  }, [chart, vis, flowMap, indicators.vpvr, settings.vpvr.rows]);

  const profile: VolumeProfile | null = useMemo(
    () => (chart ? volumeProfile(chart.profile, settings.profile.rows) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chart?.profile, settings.profile.rows]
  );

  // ── Create once ──
  useEffect(() => {
    if (!wrapRef.current) return;
    const c = createChart(wrapRef.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" }, // canvas shows through (depth pass)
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
        rightOffset: 8,
        barSpacing: BAR_SPACING,
        fixLeftEdge: true, // can't scroll into empty space before the oldest candle HL serves
        // TradingView-style ticks: year / month / day at those boundaries, clock time otherwise.
        tickMarkFormatter: (t: number, type: TickMarkType) => {
          const d = new Date(t * 1000);
          if (type === TickMarkType.Year) return String(d.getFullYear());
          if (type === TickMarkType.Month) return d.toLocaleDateString([], { month: "short" });
          if (type === TickMarkType.DayOfMonth) return String(d.getDate());
          return d.toLocaleTimeString([], { hour12: false, hour: "2-digit", minute: "2-digit" });
        },
      },
      localization: {
        // Crosshair label: date only on daily-and-up charts.
        timeFormatter: (t: number) =>
          new Date(t * 1000).toLocaleString([], CHART_INTERVALS[intervalRef.current] >= 86_400_000
            ? { weekday: "short", day: "numeric", month: "short", year: "2-digit" }
            : { hour12: false, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
      },
    });
    candleRef.current = c.addSeries(CandlestickSeries, {
      ...candleStyle(typeRef.current, false),
      // Line / area charts scale to their own series (closes), not the hidden wicks.
      autoscaleInfoProvider: (orig: () => AutoscaleInfo | null) => (typeRef.current === "line" || typeRef.current === "area" ? null : orig()),
    });
    countdownRef.current = new CountdownLayer();
    candleRef.current.attachPrimitive(countdownRef.current);
    // Drawings live on the candle series (price pane) and take mouse input on the chart wrapper.
    const dc = new DrawingController();
    dc.onState = setDrawUi;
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
    bandRef.current = new BandLayer();
    bandRef.current.enabled = false;
    candleRef.current.attachPrimitive(bandRef.current);
    for (const l of [heatRef.current, fpRef.current, bubbleRef.current, profRef.current]) {
      l.enabled = false;
      candleRef.current.attachPrimitive(l);
    }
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
          delta: topOf(deltaRef.current), vol: topOf(dvolRef.current), oi: topOf(oiLineRef.current),
          regimes: topOf(regRef.current), absorption: topOf(absPaneRef.current),
          funding: topOf(fundRef.current), stats: topOf(statsSeriesRef.current),
        };
        setPaneTops((p) => (Object.keys(next).every((k) => p[k] === next[k]) ? p : next));
      } catch { /* ignore */ }
    }, 500);

    return () => {
      clearInterval(ph);
      dc.unbind();
      drawRef.current = null;
      c.unsubscribeCrosshairMove(onMove);
      c.remove();
      chartRef.current = null;
      candleRef.current = null;
      altRef.current = null;
      countdownRef.current = null;
      deltaRef.current = null;
      cvdRef.current = null;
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

  // ── Lower pane (delta / CVD): created only when one is on ──
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    if (showLower && !deltaRef.current) {
      deltaRef.current = c.addSeries(HistogramSeries, {
        priceLineVisible: false, lastValueVisible: false,
        priceFormat: { type: "custom", formatter: (v: number) => fmtUsd(v), minMove: 1 },
      }, c.panes().length);
      const idx = deltaRef.current.getPane().paneIndex();
      cvdRef.current = c.addSeries(LineSeries, {
        color: "#EDEDEF", lineWidth: 1, priceScaleId: "cvd", priceLineVisible: false, lastValueVisible: true, crosshairMarkerVisible: false,
        priceFormat: { type: "custom", formatter: (v: number) => fmtUsd(v), minMove: 1 },
      }, idx);
      relayoutPanes(c);
      dataKeyRef.current = "";
    } else if (!showLower && deltaRef.current) {
      try {
        c.removeSeries(deltaRef.current);
        if (cvdRef.current) c.removeSeries(cvdRef.current);
      } catch { /* ignore */ }
      deltaRef.current = null;
      cvdRef.current = null;
      relayoutPanes(c);
    }
  }, [showLower]);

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
      dvolRef.current?.setData(on(indicators.dvol) ? dvolAligned.map((x) => ({ time: ts(x.t), value: x.v })) : []);
      rvRef.current?.setData(on(indicators.rv) ? rvSeries.map((x) => ({ time: ts(x.t), value: x.v })) : []);
    } catch { /* ignore */ }
  }, [dvolAligned, rvSeries, indicators.dvol, indicators.rv, showVolPane]);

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
      relayoutPanes(c);
    } else if (!showOi && oiLineRef.current) {
      try { c.removeSeries(oiLineRef.current); } catch { /* ignore */ }
      oiLineRef.current = null;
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
    return absorptionMarks(chart.candles, new Map([...deltaByT.entries()].map(([t, d]) => [t, d.net])));
  }, [indicators.absorption, chart?.candles, deltaByT]);

  useEffect(() => {
    try {
      oiLineRef.current?.setData(oiBars.map((b) => ({ time: ts(b.t), open: b.o, high: b.h, low: b.l, close: b.oi })));
      regRef.current?.setData(oiBars.map((b) => ({ time: ts(b.t), value: b.chg, color: REGIME_STYLE[b.regime].color })));
      regMarkRef.current?.setMarkers(
        showReg
          ? (regimeView.dots.map((d) => ({ time: ts(d.t), position: "belowBar", shape: "circle", color: REGIME_STYLE[d.regime].color, size: 0.5 })) as SeriesMarker<Time>[])
          : []
      );
      fundRef.current?.setData(fundBars.map((b) => ({ time: ts(b.t), value: b.rate })));
      // Absorption: delta pane with the flagged bars lit, candles boxed + dotted on the chart.
      if (chart) {
        const flagged = new Map(absMarks.map((m) => [m.t, m.side]));
        absPaneRef.current?.setData(
          chart.candles.filter((k) => deltaByT.has(k.t)).map((k) => {
            const d = deltaByT.get(k.t)!;
            const f = flagged.get(k.t);
            const color = f ? (f === 1 ? "rgba(245,158,11,1)" : "rgba(56,189,248,1)") : d.net >= 0 ? "rgba(31,184,128,0.28)" : "rgba(239,68,68,0.28)";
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
        st.iv = CHART_INTERVALS[chart.interval];
        let cvd = 0, day = -1;
        st.stats = k.map((c) => {
          const d = deltaByT.get(c.t);
          const dd = Math.floor(c.t / 86_400_000);
          if (dd !== day) { day = dd; cvd = 0; } // session CVD resets each UTC day
          if (d) cvd += d.net;
          return { t: c.t, vol: c.v * c.c, delta: d ? d.net : null, buy: d?.buy ?? 0, sell: d?.sell ?? 0, cvd: d ? cvd : null };
        });
        st.refresh();
      }
    } catch { /* ignore */ }
  }, [oiBars, fundBars, absMarks, deltaByT, chart, showOi, showFund, showStats, showReg, showAbs, regimeView]);

  // ── Gamma levels: flip + biggest dealer-gamma strikes as price lines ──
  useEffect(() => {
    const cs = candleRef.current;
    if (!cs) return;
    const s = vol?.surface;
    // Right after a coin switch lastPx can still be the old coin's; trust the chain's spot then.
    const px = s && of.lastPx && Math.abs(of.lastPx - s.spot) / s.spot < 0.2 ? of.lastPx : s?.spot ?? 0;
    const levels = on(indicators.gex) && s && px > 0
      ? s.gex.filter((g) => Math.abs(g.strike - px) / px <= 0.1).sort((a, b) => b.abs - a.abs).slice(0, settings.gex.count)
      : [];
    const key = JSON.stringify(levels.map((l) => l.strike));
    if (key === gexKeyRef.current) return;
    gexKeyRef.current = key;
    for (const l of gexLinesRef.current) { try { cs.removePriceLine(l); } catch { /* ignore */ } }
    gexLinesRef.current = [];
    // No flip line and no +/− colouring: dealer direction is unknown (see vol-panel).
    for (const l of levels) {
      gexLinesRef.current.push(cs.createPriceLine({
        price: l.strike, color: "rgba(167,139,250,0.85)",
        lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "γ",
        axisLabelColor: "#3B2F66", axisLabelTextColor: "#E4DCFF",
      }));
    }
  }, [vol?.surface, of.lastPx, indicators.gex, settings.gex.count]);

  // ── Chart type: bars / line / area get their own series on the price pane ──
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    if (altRef.current) { try { c.removeSeries(altRef.current); } catch { /* ignore */ } altRef.current = null; }
    const common = { priceLineVisible: true, lastValueVisible: true };
    if (chartType === "bars") altRef.current = c.addSeries(BarSeries, { ...common, upColor: UP, downColor: DOWN, thinBars: false }, 0);
    else if (chartType === "line") altRef.current = c.addSeries(LineSeries, { ...common, color: LINE_COLOR, lineWidth: 2, crosshairMarkerVisible: true, crosshairMarkerRadius: 3 }, 0);
    else if (chartType === "area") altRef.current = c.addSeries(AreaSeries, { ...common, lineColor: LINE_COLOR, topColor: "rgba(237,237,239,0.16)", bottomColor: "rgba(237,237,239,0)", lineWidth: 2, crosshairMarkerVisible: true, crosshairMarkerRadius: 3 }, 0);
    if (altRef.current && precRef.current >= 0) {
      const p = precRef.current;
      altRef.current.applyOptions({ priceFormat: { type: "price", precision: p, minMove: Math.pow(10, -p) } });
    }
    dataKeyRef.current = ""; // force a full redraw in the new style
    try { c.priceScale("right", 0).applyOptions({ autoScale: true }); } catch { /* ignore */ }
  }, [chartType]);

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

    const key = `${chart.coin}|${chart.interval}|${chartType}|${k[0].t}|${k.length}`;
    try {
      const volBar = (c: typeof last) => ({ time: ts(c.t), value: c.v * c.c, color: c.c >= c.o ? UP_VOL : DOWN_VOL });
      const ohlc = (c: typeof last) => ({ time: ts(c.t), open: c.o, high: c.h, low: c.l, close: c.c });
      const alt = altRef.current;
      const altPt = (c: typeof last) => (chartType === "bars" ? ohlc(c) : { time: ts(c.t), value: c.c });
      if (key === dataKeyRef.current) {
        cs.update(ohlc(dLast));
        (alt as ISeriesApi<"Line"> | null)?.update(altPt(dLast) as never);
        volRef.current?.update(volBar(last));
      } else {
        dataKeyRef.current = key;
        cs.setData(disp.map(ohlc));
        drawRef.current?.setData(chart.coin, k, CHART_INTERVALS[chart.interval]);
        (alt as ISeriesApi<"Line"> | null)?.setData(disp.map(altPt) as never);
        volRef.current?.setData(k.map(volBar));
      }
      // Countdown under the last-price label, coloured like that label.
      const cd = countdownRef.current;
      if (cd) {
        cd.price = dLast.c;
        cd.endsAt = barEnd(last.t, chart.interval);
        const lineLike = chartType === "line" || chartType === "area";
        cd.back = lineLike ? LINE_COLOR : dLast.c >= dLast.o ? UP : DOWN;
        cd.text = lineLike ? "#0B0B0D" : "#FFFFFF";
        cd.refresh();
      }
      const vw = on(indicators.vwap) ? vwapSeries(k) : [];
      vwapRef.current?.setData(vw.map((x) => ({ time: ts(x.t), value: x.v })));
      const bands = settings.vwap.bands;
      [1, -1, 2, -2].forEach((m, i) => {
        const show = bands === "2" || (bands === "1" && Math.abs(m) === 1);
        vwapBandRefs.current[i]?.setData(show ? vw.map((x) => ({ time: ts(x.t), value: x.v + m * x.sd })) : []);
      });
      if (bandRef.current) {
        bandRef.current.enabled = vw.length > 1 && bands !== "off";
        bandRef.current.times = k.map((c) => c.t);
        bandRef.current.iv = CHART_INTERVALS[chart.interval];
        bandRef.current.points = vw.map((x) => ({ t: x.t, lo: x.v - x.sd, hi: x.v + x.sd }));
        bandRef.current.refresh();
      }

      if (deltaRef.current) {
        const times = new Set(k.map((c) => c.t));
        const deltas = chart.delta.filter((d) => times.has(d.t));
        // With CVD on, CVD owns the readable right axis and delta sits on an overlay scale.
        const cvdOn = on(indicators.cvd);
        deltaRef.current.applyOptions({ priceScaleId: cvdOn ? "delta" : "right" });
        cvdRef.current?.applyOptions({ priceScaleId: cvdOn ? "right" : "cvd" });
        // Shade bars by size: the biggest 10% read solid, small ones fade.
        const mags = deltas.map((d) => Math.abs(d.net)).sort((a, b) => a - b);
        const p90 = mags[Math.floor(mags.length * 0.9)] || 1;
        deltaRef.current.setData(
          on(indicators.delta)
            ? deltas.map((d) => {
                const a = (0.3 + 0.6 * Math.min(1, Math.abs(d.net) / p90)).toFixed(2);
                return { time: ts(d.t), value: d.net, color: d.net >= 0 ? `rgba(31,184,128,${a})` : `rgba(239,68,68,${a})` };
              })
            : []
        );
        let run = 0, day = -1;
        const daily = settings.cvd.reset === "daily";
        const byT = new Map(deltas.map((d) => [d.t, d.net]));
        const firstT = deltas[0]?.t ?? Infinity;
        cvdRef.current?.setData(
          on(indicators.cvd)
            ? k.filter((c) => c.t >= firstT).map((c) => {
                const dd = Math.floor(c.t / 86_400_000);
                if (daily && dd !== day) { day = dd; run = 0; }
                const net = byT.get(c.t);
                return net === undefined ? { time: ts(c.t) } : { time: ts(c.t), value: (run += net) };
              })
            : []
        );
      }
    } catch {
      dataKeyRef.current = "";
    }
  }, [chart, displayCandles, chartType, indicators.vwap, indicators.delta, indicators.cvd, showLower, settings.vwap.bands, settings.cvd.reset]);

  // ── High / low of the visible range (small labels, no markers drawn) ──
  useEffect(() => {
    const c = chartRef.current;
    const m = hlRef.current;
    if (!c || !m || !chart) return;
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
  }, [chart]);

  // ── Custom layers ──
  useEffect(() => {
    const heat = heatRef.current, fp = fpRef.current, bub = bubbleRef.current;
    if (!heat || !fp || !bub || !chart || !of.layers) return;
    const ivMs = CHART_INTERVALS[interval];
    const times = chart.candles.map((c) => c.t);
    for (const l of [heat, fp, bub]) { l.times = times; l.iv = ivMs; }

    heat.enabled = on(indicators.heatmap);
    heat.frames = of.layers.heat;

    fp.enabled = on(indicators.footprint);
    if (fp.enabled) {
      const ranges = chart.candles.slice(-40).map((c) => c.h - c.l).filter((x) => x > 0).sort((a, b) => a - b);
      const med = ranges[Math.floor(ranges.length / 2)] || (chart.candles[chart.candles.length - 1]?.c ?? 1) * 0.001;
      fp.row = niceStep(med / 12);
      fp.bars = buildFootprint(of.layers.tape, ivMs, fp.row, times[0] ?? 0);
    }

    bub.enabled = on(indicators.bubbles);
    bub.prints = bub.enabled ? of.allPrints.filter((p) => p.t >= (times[0] ?? 0)) : [];
    bub.minUsd = of.whaleMin;

    if (fpWasOn.current !== fp.enabled) {
      if (fpWasOn.current !== null || fp.enabled) {
        try {
          chartRef.current?.timeScale().applyOptions({ barSpacing: fp.enabled ? 72 : BAR_SPACING });
          chartRef.current?.timeScale().scrollToRealTime();
        } catch { /* ignore */ }
      }
      fpWasOn.current = fp.enabled;
    }
    candleRef.current?.applyOptions(candleStyle(chartType, fp.enabled));
    for (const l of [heat, fp, bub]) l.refresh();
  }, [chart, of.layers, of.allPrints, of.whaleMin, interval, chartType, indicators.heatmap, indicators.footprint, indicators.bubbles]);

  // ── Profile layer + POC/VA axis pills + liquidation pills ──
  useEffect(() => {
    // Visible-range profile wins if both are on; session is the fallback.
    const useVp = on(indicators.vpvr) && !!vpvr;
    const active = useVp ? vpvr : on(indicators.profile) && profile ? profile : null;
    const ps = useVp ? settings.vpvr : settings.profile;
    const p = profRef.current;
    if (p) {
      p.enabled = !!active && !on(indicators.footprint);
      p.side = ps.side;
      p.widthFrac = ps.width / 100;
      if (active) { p.bins = active.bins; p.poc = active.poc; p.vah = active.vah; p.val = active.val; }
      p.refresh();
    }
    const cs = candleRef.current;
    if (!cs) return;
    const px = of.lastPx ?? 0;
    const liqs = on(indicators.liqs) && px > 0
      ? liqLevels.filter((l) => Math.abs(l.px - px) / px <= settings.liqs.range / 100).sort((a, b) => b.longUsd + b.shortUsd - (a.longUsd + a.shortUsd)).slice(0, settings.liqs.count)
      : [];
    const showLines = !!active && ps.lines === "on";
    const key = JSON.stringify([showLines && active ? [active.poc, active.vah, active.val].map((v) => v.toPrecision(6)) : null, liqs.map((l) => l.px.toPrecision(6))]);
    if (key === linesKeyRef.current) return;
    linesKeyRef.current = key;
    for (const l of linesRef.current) { try { cs.removePriceLine(l); } catch { /* ignore */ } }
    linesRef.current = [];
    if (showLines && active) {
      const lab = { axisLabelVisible: true, axisLabelColor: "#26262B", axisLabelTextColor: "#EDEDEF" };
      linesRef.current.push(cs.createPriceLine({ price: active.poc, color: "rgba(237,237,239,0.6)", lineWidth: 1, lineStyle: LineStyle.Solid, title: "POC", ...lab }));
      linesRef.current.push(cs.createPriceLine({ price: active.vah, color: "rgba(237,237,239,0.28)", lineWidth: 1, lineStyle: LineStyle.Dashed, title: "VAH", ...lab }));
      linesRef.current.push(cs.createPriceLine({ price: active.val, color: "rgba(237,237,239,0.28)", lineWidth: 1, lineStyle: LineStyle.Dashed, title: "VAL", ...lab }));
    }
    for (const l of liqs) {
      const longSide = l.longUsd >= l.shortUsd;
      // Size printed on the line, not as another axis pill (the axis was getting crowded).
      linesRef.current.push(cs.createPriceLine({
        price: l.px, color: longSide ? "rgba(245,158,11,0.55)" : "rgba(96,165,250,0.55)",
        lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: false,
        title: `liq ${fmtUsd(l.longUsd + l.shortUsd).replace("+", "")}`,
      }));
    }
  }, [profile, vpvr, liqLevels, of.lastPx, indicators.profile, indicators.vpvr, indicators.liqs, indicators.footprint, settings.vpvr, settings.profile, settings.liqs]);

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
  const tone = chg >= 0 ? "text-positive" : "text-negative";
  const atT = hoverT ?? lastK?.t ?? null;
  const deltaAt = atT != null && chart ? chart.delta.find((d) => d.t === atT)?.net : undefined;
  const vwapNow = chart && on(indicators.vwap) ? vwapSeries(chart.candles).slice(-1)[0]?.v : undefined;
  const nearLiqs = on(indicators.liqs) && of.lastPx
    ? Math.min(settings.liqs.count, liqLevels.filter((l) => Math.abs(l.px - (of.lastPx as number)) / (of.lastPx as number) <= settings.liqs.range / 100).length)
    : 0;
  const heatMins = of.layers?.heat.length ? Math.round((of.layers.heat[of.layers.heat.length - 1].t - of.layers.heat[0].t) / 60000) : 0;

  const indValue = (id: IndicatorId): string => {
    const why = unsupportedReason(id, interval, coin);
    if (why) return why;
    switch (id) {
      case "volume": return leg?.v != null ? fmtUsd(leg.v).replace("+", "") : "";
      case "vwap": return vwapNow != null ? vwapNow.toFixed(prec) : "";
      case "profile": return profile ? `POC ${profile.poc.toFixed(prec)}` : "";
      case "vpvr": return vpvr ? `POC ${vpvr.poc.toFixed(prec)} · ${vpvr.measured >= 0.5 ? "buy/sell from trades" : "buy/sell estimated"}` : "";
      case "heatmap": return `${heatMins}m recorded`;
      case "bubbles": return `≥ ${fmtUsd(of.whaleMin).replace("+", "")}`;
      case "liqs": return `${nearLiqs} within ±${settings.liqs.range}%`;
      case "delta": return deltaAt != null ? fmtUsd(deltaAt) : "—";
      case "cvd": return of.chart?.deltaSource === "live" ? "since tab opened" : "";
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
        return `${at.rate >= 0 ? "+" : ""}${at.rate.toFixed(4)}%/h · ${(at.rate * 24 * 365).toFixed(1)}% APR`;
      }
      case "absorption": {
        const n = absMarks.length;
        const last = chart?.delta[chart.delta.length - 1];
        return `${n} flagged${last ? ` · Δ ${fmtUsd(last.net)}` : ""}`;
      }
      case "barstats": return chart?.deltaSource === "live" ? "delta since tab opened" : "";
      case "gex": {
        const s = vol?.surface;
        if (!s) return vol?.coverage === "none" ? `no listed ${coin} options` : "loading";
        return `top ${settings.gex.count} within ±10%`;
      }
      default: return "";
    }
  };

  const LOWER: IndicatorId[] = ["delta", "cvd", "dvol", "rv", "oi", "regimes", "funding", "barstats", "absorption"];
  // Lower-pane indicators that can't work here have no pane, so they're listed (with the reason) in the price legend.
  const cant = (id: IndicatorId) => !!unsupportedReason(id, interval, coin);
  const priceInds = INDICATORS.filter((i) => (!LOWER.includes(i.id) || cant(i.id)) && indicators[i.id] !== "off");
  const lowerInds = INDICATORS.filter((i) => (i.id === "delta" || i.id === "cvd") && !cant(i.id) && indicators[i.id] !== "off");
  const volInds = INDICATORS.filter((i) => (i.id === "dvol" || i.id === "rv") && !cant(i.id) && indicators[i.id] !== "off");
  const rowProps = (id: IndicatorId) => ({
    label: INDICATORS.find((i) => i.id === id)!.label,
    value: indValue(id),
    hidden: indicators[id] === "hidden",
    blocked: cant(id),
    onHide: () => toggleHide(id),
    onRemove: () => remove(id),
    onSettings: SETTING_FIELDS[id] && !cant(id) ? (el: HTMLElement) => openSettings(id, el) : undefined,
    settingsOpen: settingsFor?.id === id,
    dot: SWATCH[id],
  });
  const paneLegend = (id: IndicatorId, top: number | null | undefined) =>
    indicators[id] !== "off" && top != null ? (
      <div className="absolute left-1.5 z-20 pointer-events-none select-none flex flex-col gap-0.5 rounded-md bg-[#070709]/80 px-1.5" style={{ top: top + 4 }}>
        <LegendRow {...rowProps(id)} />
      </div>
    ) : null;

  const toggleHide = (id: IndicatorId) => setIndicators((s) => ({ ...s, [id]: s[id] === "hidden" ? "on" : "hidden" }));
  const remove = (id: IndicatorId) => setIndicators((s) => ({ ...s, [id]: "off" }));

  return (
    <div className="w-full h-full flex">
    <DrawToolbar ui={drawUi} ctrl={drawRef.current} />
    <div ref={boxRef} className="relative flex-1 min-w-0 h-full">
      <div ref={wrapRef} data-snap-canvas className="absolute inset-0" />
      <DrawSelectionBar ui={drawUi} ctrl={drawRef.current} />
      <DrawTextEditor ui={drawUi} ctrl={drawRef.current} />

      {/* Legend — price pane */}
      <div className="absolute left-1.5 top-1.5 z-20 pointer-events-none select-none rounded-md bg-[#070709]/80 px-1.5 py-1">
        <div className="flex items-center gap-2 text-[13.5px] whitespace-nowrap">
          <span className="font-semibold text-txt-primary">{coin}-PERP</span>
          <span className="text-txt-muted">Hyperliquid</span>
          <span className="text-txt-muted">·</span>
          <span className="text-txt-secondary">{interval}</span>
        </div>
        {leg && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 ds-num text-[12.5px] whitespace-nowrap">
            <span className="text-txt-muted">O <span className={tone}>{leg.o.toFixed(prec)}</span></span>
            <span className="text-txt-muted">H <span className={tone}>{leg.h.toFixed(prec)}</span></span>
            <span className="text-txt-muted">L <span className={tone}>{leg.l.toFixed(prec)}</span></span>
            <span className="text-txt-muted">C <span className={tone}>{leg.c.toFixed(prec)}</span></span>
            <span className={tone}>{chg >= 0 ? "+" : ""}{chg.toFixed(prec)} ({chgPct >= 0 ? "+" : ""}{chgPct.toFixed(2)}%)</span>
          </div>
        )}
        {priceInds.length > 0 && legendOpen && (
          <div className="mt-1.5 flex flex-col gap-0.5">
            {priceInds.map((i) => (
              <LegendRow key={i.id} {...rowProps(i.id)} />
            ))}
          </div>
        )}
        {priceInds.length > 0 && (
          <button
            data-snap-skip
            onClick={() => setLegend(!legendOpen)}
            title={legendOpen ? "Hide indicator list" : "Show indicator list"}
            className={cn(
              "pointer-events-auto mt-1 flex items-center gap-1 h-[20px] rounded px-1 -ml-1 text-[12px] text-txt-muted hover:text-txt-primary hover:bg-white/[0.06]",
              !legendOpen && "border border-border bg-[#0F0F12]/90 px-1.5 ml-0",
            )}
          >
            {legendOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            {!legendOpen && <span className="ds-num">{priceInds.length}</span>}
          </button>
        )}
      </div>

      {/* Legend — lower pane */}
      {paneLegend("oi", paneTops.oi)}
      {paneLegend("regimes", paneTops.regimes)}
      {paneLegend("absorption", paneTops.absorption)}
      {showReg && (
        <div className="absolute right-[86px] top-2 z-20 pointer-events-none select-none rounded-md border border-border bg-[#070709]/90 px-2.5 py-1.5 text-[12px] min-w-[160px]">
          <div className="text-txt-muted mb-0.5">Positioning · last {REG_WIN} bars</div>
          {(["long-build", "short-build", "short-cover", "long-unwind"] as const).map((r) => (
            <div key={r} className="flex items-center justify-between gap-3 ds-num">
              <span className="flex items-center gap-1.5 text-txt-secondary"><span className="w-1.5 h-1.5 rounded-sm" style={{ background: REGIME_STYLE[r].color }} />{REGIME_STYLE[r].label}</span>
              <span className="text-txt-primary">{Math.round((regimeView.share[r] ?? 0) * 100)}%</span>
            </div>
          ))}
        </div>
      )}
      {paneLegend("funding", paneTops.funding)}
      {lowerInds.length > 0 && paneTops.delta != null && (
        <div className="absolute left-1.5 z-20 pointer-events-none select-none flex flex-col gap-0.5 rounded-md bg-[#070709]/80 px-1.5" style={{ top: paneTops.delta + 4 }}>
          {lowerInds.map((i) => (
            <LegendRow key={i.id} {...rowProps(i.id)} />
          ))}
        </div>
      )}

      {/* Legend — vol pane */}
      {volInds.length > 0 && paneTops.vol != null && (
        <div className="absolute left-1.5 z-20 pointer-events-none select-none flex flex-col gap-0.5 rounded-md bg-[#070709]/80 px-1.5" style={{ top: paneTops.vol + 4 }}>
          {volInds.map((i) => (
            <LegendRow key={i.id} {...rowProps(i.id)} />
          ))}
        </div>
      )}

      {settingsFor && SETTING_FIELDS[settingsFor.id] && (
        <div
          ref={settingsRef}
          data-snap-skip
          className="absolute z-40 w-[264px] rounded-xl border border-border-strong bg-elevated shadow-2xl p-3"
          style={{ top: settingsFor.top, left: settingsFor.left }}
        >
          <div className="flex items-center justify-between mb-2.5">
            <span className="text-[13px] font-semibold text-txt-primary">{INDICATORS.find((i) => i.id === settingsFor.id)?.label}</span>
            <button onClick={() => setSettingsFor(null)} className="text-txt-muted hover:text-txt-primary" title="Close"><X className="w-3.5 h-3.5" /></button>
          </div>
          <div className="flex flex-col gap-2.5">
            {SETTING_FIELDS[settingsFor.id]!.map((f) => {
              const id = settingsFor.id as keyof ChartSettings;
              const cur = (settings[id] as unknown as Record<string, string | number>)[f.key];
              return (
                <div key={f.key}>
                  <div className="text-[11.5px] text-txt-muted mb-1">{f.label}</div>
                  <div className="flex flex-wrap gap-1">
                    {f.options.map((o) => (
                      <button
                        key={String(o.v)}
                        onClick={() => setSettings((s) => ({ ...s, [id]: { ...s[id], [f.key]: o.v } }))}
                        className={cn(
                          "h-7 px-3 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors",
                          cur === o.v ? "bg-elevated-2 text-txt-primary" : "text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]"
                        )}
                      >
                        {o.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!chart && <div className="absolute inset-0 flex items-center justify-center text-[12px] text-txt-muted">Loading chart…</div>}
      {awayFromLive && chart && (
        <button
          onClick={resetView}
          title="Scroll to the latest bar"
          className="absolute bottom-9 right-[86px] z-20 h-7 px-2.5 rounded-full border border-border bg-[#0F0F12]/95 text-[12px] text-txt-secondary hover:text-txt-primary flex items-center gap-1"
        >
          Latest <span aria-hidden>»</span>
        </button>
      )}
    </div>
    </div>
  );
}

function LegendRow({ label, value, hidden, blocked, onHide, onRemove, onSettings, settingsOpen, dot }: {
  label: string; value: string; hidden: boolean; blocked?: boolean; onHide: () => void; onRemove: () => void;
  onSettings?: (el: HTMLElement) => void; settingsOpen?: boolean; dot?: string;
}) {
  return (
    <div className="group flex items-center gap-2 h-[20px] text-[12.5px] pointer-events-auto w-fit pr-1 rounded hover:bg-white/[0.04]">
      {dot && <span className={cn("w-2.5 h-[3px] rounded-full shrink-0", blocked && "opacity-40")} style={{ background: dot }} />}
      <span className={cn(hidden ? "text-txt-dim" : "text-txt-secondary")}>{label}</span>
      {value && <span className={cn(blocked ? "text-txt-muted" : "ds-num", !blocked && (hidden ? "text-txt-dim" : "text-txt-primary"))}>{value}</span>}
      <span className={cn("items-center gap-1.5 ml-0.5", settingsOpen ? "flex" : "hidden group-hover:flex")}>
        {onSettings && (
          <button onClick={(e) => onSettings(e.currentTarget)} className={cn("hover:text-txt-primary", settingsOpen ? "text-txt-primary" : "text-txt-muted")} title="Settings">
            <Settings2 className="w-3.5 h-3.5" />
          </button>
        )}
        <button onClick={onHide} className="text-txt-muted hover:text-txt-primary" title={hidden ? "Show" : "Hide"}>
          {hidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>
        <button onClick={onRemove} className="text-txt-muted hover:text-txt-primary" title="Remove">
          <X className="w-3.5 h-3.5" />
        </button>
      </span>
    </div>
  );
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
    const statsF = 0.1;
    const otherN = lower.length - statsN;
    const mainF = otherN === 0 ? 1 - statsF * statsN : main;
    panes[0].setStretchFactor(mainF);
    for (const i of lower) panes[i].setStretchFactor(isStats(i) ? statsF : (1 - mainF - statsF * statsN) / Math.max(1, otherN));
  } catch { /* ignore */ }
}
