"use client";
import { useBookHeat, useLiqHeat, useLiqMap } from "@/lib/liqmap/use-liqmap";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowCounterClockwise, ArrowsVertical, CaretDown, CaretRight, ChartBar, Check, Info, ListDashes, MagnifyingGlass, Plus, SidebarSimple } from "@phosphor-icons/react";
import { useAppStore } from "@/stores/app-store";
import { candleQueryOptions, useOrderflow, CHART_INTERVALS, INTERVAL_LABEL, horizonForInterval, type ChartInterval, type OrderflowState } from "@/lib/hooks/use-orderflow";
import { CHART_TYPES, DEFAULT_INDICATORS, INDICATORS, OrderflowChart, PARKED_INDICATORS, type ChartType, type IndicatorId, type Indicators, type ScaleMode, type ViewCmd } from "./orderflow-chart";
import { DEFAULT_SETTINGS, loadSettings, SETTINGS_KEY, SETTINGS_KEY_V1, unsupportedReason, type ChartSettings } from "./chart-settings";
import { loadStudies, newStudy, STUDIES, STUDIES_KEY, STUDY_BY_TYPE, type Study, type StudyType } from "./studies";
import { OrderBookPanel } from "./order-book";
import type { SnapApi } from "./chart-snapshot";
import { ShareButton } from "./share-dialog";
import { useVol, type VolState } from "@/lib/vol/use-vol";
import { useRegime } from "@/lib/bias/use-regime";
import { usePlan } from "@/lib/billing/use-plan";
import { ProLock } from "@/components/billing/pro-lock";
import { RegimeCard } from "./regime-card";
import { TokenIcon } from "@/components/scanner/token-icon";
import { fmtUsd, HORIZONS, WARMUP_MINUTES, type BiasResult, type Signal } from "@/lib/bias/engine";

/** Warm-up length for the horizon this read is on. */
const warmupFor = (b: BiasResult | null | undefined) => HORIZONS.find((h) => h.id === b?.horizon)?.warmupMin ?? WARMUP_MINUTES;
import { fmtPrice } from "@/lib/bias/format";
import { cn } from "@/lib/utils";
import { Button, PRESS } from "@/components/ui/button";
import { Glide, listKeys, reallyMoved } from "@/components/ui/glide";
import { Lit } from "@/components/ui/lit";
import { Menu, MenuItem, Popover } from "@/components/ui/menu";
import { Roll } from "@/components/ui/roll";
import { Tip } from "@/components/ui/tip";
import { useCommands } from "@/lib/commands";
import { usePrefs } from "@/lib/prefs/prefs";
import { SetupsMenu } from "@/components/settings/setups-menu";
import { GearSix } from "@phosphor-icons/react";

export { fmtPrice };

// The coin / timeframe from Settings → Trading apply when Mako opens, not on
// every return to the Terminal (switching pages keeps what you were on).
let startupApplied = false;

// ════════════════════════════════════════════════════════════════
// Terminal — pick a coin, read its range regime and order flow.
// Headline (bias v2, Nov 2026): range regime — will the range break or hold.
// It has a measured edge; the long/short flow lean did not, so it is shown
// below as context only.
// Layout (exchange-terminal style, Nov 2026):
//   market bar
//   chart (own toolbar) │ live order book │ bias + evidence
//   status strip
// Interpretation, not trade calls — the trader decides.
// ════════════════════════════════════════════════════════════════

interface MarketRow {
  symbol: string;
  coin: string;
  markPrice: number;
  volume24hUsd: number;
  priceChange24hPct?: number;
}

const usd = (x: number) => fmtUsd(x).replace("+", "");

/** The chart as it was left: timeframe, indicators, type, scale, panels. */
function readSaved() {
  const out = {
    interval: "15m" as ChartInterval, indicators: DEFAULT_INDICATORS, settings: DEFAULT_SETTINGS, studies: [] as Study[],
    chartType: "candles" as ChartType, scaleMode: "normal" as ScaleMode, panelOpen: true, bookOpen: true,
  };
  if (typeof window === "undefined") return out;
  try {
    const v = localStorage.getItem("mako:chart:interval");
    const shared = new URLSearchParams(window.location.search).get("tf");
    const fixed = !startupApplied ? usePrefs.getState().trading.tf : null;
    const iv = [shared, fixed, v].find((x) => x && x in CHART_INTERVALS);
    if (iv) out.interval = iv as ChartInterval;
    out.settings = loadSettings(localStorage.getItem(SETTINGS_KEY), localStorage.getItem(SETTINGS_KEY_V1));
    out.studies = loadStudies(localStorage.getItem(STUDIES_KEY));
    const ct = localStorage.getItem("mako:chart:type") as ChartType | null;
    if (ct && CHART_TYPES.some((t) => t.id === ct)) out.chartType = ct;
    const sm = localStorage.getItem("mako:chart:scale");
    if (sm === "log" || sm === "pct") out.scaleMode = sm;
    if (localStorage.getItem("mako:terminal:panel") === "0") out.panelOpen = false;
    if (localStorage.getItem("mako:terminal:book") === "0") out.bookOpen = false;
    const ind = localStorage.getItem("mako:chart:indicators:v2");
    if (ind) {
      out.indicators = { ...DEFAULT_INDICATORS, ...JSON.parse(ind) } as Indicators;
      for (const id of PARKED_INDICATORS) out.indicators[id] = "off";
    }
  } catch { /* keep the defaults for whatever couldn't be read */ }
  return out;
}

export function BiasModule() {
  const { biasCoin, setBiasCoin } = useAppStore();

  // Restore last coin (store default is BTC), unless a shared chart link names one.
  useEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get("chart")) return;
      const fixed = !startupApplied ? usePrefs.getState().trading.coin : null;
      if (fixed) { if (fixed !== biasCoin) setBiasCoin(fixed); return; }
      const saved = localStorage.getItem("mako:bias:coin");
      if (saved && saved !== biasCoin) setBiasCoin(saved);
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Saved settings are read before the first render (AppShell only mounts this in the browser, after the
  // account's settings are in), so the chart opens on the right timeframe instead of loading 15m first.
  const [saved] = useState(readSaved);
  const [interval, setIntervalState] = useState<ChartInterval>(saved.interval);
  const [indicators, setIndicatorsState] = useState<Indicators>(saved.indicators);
  const [panelOpen, setPanelOpen] = useState(saved.panelOpen);
  const [bookOpen, setBookOpen] = useState(saved.bookOpen);
  const [chartType, setChartTypeState] = useState<ChartType>(saved.chartType);
  const [scaleMode, setScaleModeState] = useState<ScaleMode>(saved.scaleMode);
  const [viewCmd, setViewCmd] = useState<ViewCmd>({ n: 0, kind: "fit" });
  const snapRef = useRef<Pick<SnapApi, "chart" | "shot" | "prepare"> | null>(null);
  const biasRef = useRef<HTMLDivElement>(null);
  // Snapshot "Chart" with the panel open: hide the panel for a moment so the chart is captured full width.
  const [snapWide, setSnapWide] = useState(false);
  const [settings, setSettingsState] = useState<ChartSettings>(saved.settings);
  const [studies, setStudiesState] = useState<Study[]>(saved.studies);
  useEffect(() => {
    startupApplied = true;
    // A shared chart link has done its job; drop it from the address bar.
    const q = new URLSearchParams(window.location.search);
    if (q.has("tf") || q.has("chart")) window.history.replaceState(null, "", window.location.pathname);
  }, []);
  const setInterval_ = (i: ChartInterval) => {
    setIntervalState(i);
    try { localStorage.setItem("mako:chart:interval", i); } catch { /* ignore */ }
  };
  const setChartType = (t: ChartType) => {
    setChartTypeState(t);
    try { localStorage.setItem("mako:chart:type", t); } catch { /* ignore */ }
  };
  const setScaleMode = (m: ScaleMode) => {
    setScaleModeState(m);
    try { localStorage.setItem("mako:chart:scale", m); } catch { /* ignore */ }
  };
  const fireView = (kind: ViewCmd["kind"]) => setViewCmd((v) => ({ n: v.n + 1, kind }));
  const setIndicators = (f: (i: Indicators) => Indicators) =>
    setIndicatorsState((prev) => {
      const next = f(prev);
      try { localStorage.setItem("mako:chart:indicators:v2", JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  const setSettings = (f: (s: ChartSettings) => ChartSettings) =>
    setSettingsState((prev) => {
      const next = f(prev);
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  const setStudies = (f: (s: Study[]) => Study[]) =>
    setStudiesState((prev) => {
      const next = f(prev);
      try { localStorage.setItem(STUDIES_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  // The walkthrough points at the Bias panel: show it (not saved) if it was hidden.
  useEffect(() => {
    const show = () => setPanelOpen(true);
    window.addEventListener("mako:tour", show);
    return () => window.removeEventListener("mako:tour", show);
  }, []);
  const togglePanel = () =>
    setPanelOpen((v) => {
      try { localStorage.setItem("mako:terminal:panel", v ? "0" : "1"); } catch { /* ignore */ }
      return !v;
    });
  const toggleBook = () =>
    setBookOpen((v) => {
      try { localStorage.setItem("mako:terminal:book", v ? "0" : "1"); } catch { /* ignore */ }
      return !v;
    });

  // Sent from the search window ("eth 4h", "add CVD").
  useCommands("terminal", (c) => {
    if ("tf" in c) setInterval_(c.tf);
    else if ("indicator" in c) { const id = c.indicator as IndicatorId; setIndicators((s) => ({ ...s, [id]: s[id] !== "off" ? "off" : "on" })); }
    else if ("study" in c) setStudies((s) => [...s, newStudy(c.study as StudyType, s)]);
    else if ("scale" in c) setScaleMode(c.scale);
    else if (c.toggle === "panel") togglePanel();
    else toggleBook();
  });

  const of = useOrderflow(biasCoin, interval);
  const liqLevels = of.cohorts?.data?.liqLevels ?? [];
  const liqMap = useLiqMap(biasCoin, indicators.liqs !== "off");
  const liqHeatFrom = of.chart?.candles?.[0]?.t ?? Date.now() - 24 * 60 * 60_000;
  const liqHeat = useLiqHeat(biasCoin, liqHeatFrom, indicators.liqheat !== "off");
  const bookHeat = useBookHeat(biasCoin, liqHeatFrom, indicators.heatmap !== "off");
  const vol = useVol(biasCoin, of.ctx?.markPx ?? of.lastPx, CHART_INTERVALS[interval]);
  const regime = useRegime(biasCoin);
  // Bias card is free on BTC, Pro on every other coin.
  const { pro } = usePlan();
  const biasLocked = !pro && biasCoin.toUpperCase() !== "BTC";

  return (
    <div className="flex-1 flex flex-col gap-2 overflow-hidden">
      <MarketBar coin={biasCoin} onPick={setBiasCoin} of={of} vol={vol} panelOpen={panelOpen} onTogglePanel={togglePanel} bookOpen={bookOpen} onToggleBook={toggleBook} />
      <div className="flex-1 flex gap-2 min-h-0">
        <div className="flex-1 min-w-0 flex flex-col gap-2">
          <div className="flex-1 min-h-0 flex gap-2">
            <section className="flex-1 min-w-0 ds-card-panel overflow-hidden flex flex-col">
              <ChartToolbar
                interval={interval} onInterval={setInterval_} indicators={indicators} setIndicators={setIndicators} coin={biasCoin}
                studies={studies} setStudies={setStudies} settings={settings}
                chartType={chartType} onChartType={setChartType} scaleMode={scaleMode} onScaleMode={setScaleMode} onView={fireView}
                snapRef={snapRef} biasRef={biasRef} panelOpen={panelOpen} setSnapWide={setSnapWide}
              />
              <div className="flex-1 min-h-0 relative">
                <OrderflowChart
                  of={of} coin={biasCoin} interval={interval} indicators={indicators} setIndicators={setIndicators}
                  liqLevels={liqLevels} liqMap={liqMap} liqHeat={liqHeat} bookHeat={bookHeat} vol={vol} chartType={chartType} scaleMode={scaleMode} viewCmd={viewCmd} onNeedOlder={of.loadOlder}
                  settings={settings} setSettings={setSettings} studies={studies} setStudies={setStudies} snapRef={snapRef}
                />
              </div>
            </section>
            {bookOpen && (
              <div className="hidden lg:flex w-[248px] xl:w-[272px] shrink-0 flex-col min-h-0">
                <OrderBookPanel feed={of.live} coin={biasCoin} whaleMin={of.whaleMin} />
              </div>
            )}
          </div>
        </div>
        {panelOpen && (
          <aside className={cn("terminal-side w-[320px] xl:w-[340px] shrink-0 overflow-y-auto rounded-xl", snapWide && "hidden")}>
            <div ref={biasRef} className="flex flex-col gap-2">
              <div data-tour="range">
                <RegimeCard regime={biasLocked && !regime.locked ? { ...regime, locked: true, lockedState: regime.h4?.state ?? null } : regime} livePx={of.lastPx ?? null} />
              </div>
              {biasLocked ? (
                <div data-tour="flow">
                  <ProLock compact className="rounded-xl" title="Flow read on every coin" line="Free on BTC. Pro unlocks it for every perp.">
                    <div className="flex flex-col gap-2">
                      <BiasCard bias={of.bias} of={of} active={horizonForInterval(interval)} />
                      <EvidenceList bias={of.bias} />
                    </div>
                  </ProLock>
                </div>
              ) : (
                <>
                  <div data-tour="flow">
                    <BiasCard bias={of.bias} of={of} active={horizonForInterval(interval)} />
                  </div>
                  <EvidenceList bias={of.bias} />
                </>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

// ─── Market bar ─────────────────────────────────────────────────

function MarketBar({ coin, onPick, of, vol, panelOpen, onTogglePanel, bookOpen, onToggleBook }: {
  coin: string; onPick: (c: string) => void; of: OrderflowState; vol: VolState;
  panelOpen: boolean; onTogglePanel: () => void; bookOpen: boolean; onToggleBook: () => void;
}) {
  const ctx = of.ctx;
  const countdown = useFundingCountdown();
  const chg = ctx?.change24hPct ?? 0;
  const px = of.lastPx;
  const chgAbs = px != null && ctx ? px - px / (1 + chg / 100) : null;
  // Shown per 8h, like the Screener's default (Hyperliquid pays hourly at 1/8 of this).
  const funding8h = ctx ? ctx.fundingHourly * 8 * 100 : null;
  const tone = chg >= 0 ? "text-positive" : "text-negative";
  return (
    <div className="h-16 shrink-0 ds-card-panel flex items-center gap-5 max-xl:gap-3.5 min-[1400px]:gap-6 pl-3 pr-3">
      <div className="flex items-center gap-2">
        <CoinPicker coin={coin} onPick={onPick} />
      </div>
      <div className="flex flex-col leading-[1.15] min-w-[112px]">
        <span className="ds-num text-[20px] font-semibold text-txt-primary"><Roll text={fmtPrice(px)} id={coin} /></span>
        <span className={cn("ds-num text-[13px]", ctx ? tone : "text-txt-muted")}>
          {ctx ? <Roll text={`${chg >= 0 ? "+" : "−"}${Math.abs(chg).toFixed(2)}%`} id={coin} /> : "—"}
        </span>
      </div>
      <Sep />
      <Stat wide id={coin} label="24h change" value={ctx && chgAbs != null ? `${chgAbs >= 0 ? "+" : "−"}${Math.abs(chgAbs) >= 1 ? Math.abs(chgAbs).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : fmtPrice(Math.abs(chgAbs))}` : "—"} tone={ctx ? (chg >= 0 ? "pos" : "neg") : undefined} />
      {/* Within a hair of the last price beside it, so it's the one to go when space runs out. */}
      <Stat wide id={coin} label="Mark" value={ctx ? fmtPrice(ctx.markPx) : "—"} />
      <Stat id={coin} label="24h volume" value={ctx ? usd(ctx.volume24hUsd) : "—"} />
      <Stat id={coin} label="Open interest" value={ctx ? usd(ctx.oiUsd) : "—"} />
      <Stat
        label="Funding 8h / countdown"
        value={funding8h == null ? "—" : `${funding8h >= 0 ? "+" : ""}${funding8h.toFixed(4)}%  ${countdown}`}
        tone={funding8h == null ? undefined : funding8h > 0.03 ? "neg" : funding8h < -0.01 ? "pos" : undefined}
      />
      <VolStat vol={vol} />
      <div className="ml-auto flex items-center gap-2 max-xl:gap-1.5">
        <div data-tour="setups" className="flex"><SetupsMenu /></div>
        {/* The book only shows from lg up, so its toggle does too. */}
        <Button variant="outline" size="lg" on={bookOpen} onClick={onToggleBook} tip={bookOpen ? "Hide order book" : "Show order book"} className="max-lg:hidden px-3 max-xl:px-2.5!">
          <ListDashes size={16} />
          Book
        </Button>
        <Button variant="outline" size="lg" on={panelOpen} onClick={onTogglePanel} tip={panelOpen ? "Hide bias panel" : "Show bias panel"} className="px-3 max-xl:px-2.5!">
          <SidebarSimple size={16} mirrored />
          Bias
        </Button>
      </div>
    </div>
  );
}

/** Implied vs realised vol at a glance; click for the full read in Analytics. */
function VolStat({ vol }: { vol: VolState }) {
  const setActiveModule = useAppStore((s) => s.setActiveModule);
  const iv = vol.dvolNow ?? vol.surface?.atm30 ?? null;
  const rv = vol.rv?.d30 ?? null;
  if (iv == null && rv == null) return null;
  const daily = iv != null ? iv / Math.sqrt(365) : null;
  return (
    <Tip label="Implied vol (options) vs 30-day realised vol, and the daily move options price in. Full read in Analytics.">
    <button
      onClick={() => setActiveModule("analytics")}
      className={cn("hidden xl:flex flex-col leading-[1.2] shrink-0 text-left rounded-md px-1.5 -mx-1.5 hover:bg-elevated", PRESS)}
    >
      <span className="text-[12px] text-txt-muted whitespace-nowrap">Vol · IV / RV</span>
      <span className="ds-num text-[15px] font-medium text-txt-primary mt-0.5 whitespace-nowrap">
        {iv != null ? iv.toFixed(0) : "—"} / {rv != null ? rv.toFixed(0) : "—"}
        {daily != null && <span className="max-[1399px]:hidden text-txt-secondary text-[13px]"> · ±{daily.toFixed(1)}%/day</span>}
      </span>
    </button>
    </Tip>
  );
}

const Sep = () => <span className="w-px h-7 bg-border shrink-0" />;

/** With an `id` (the coin) the value rolls when it changes. */
function Stat({ label, value, tone, wide, id }: { label: string; value: string; tone?: "pos" | "neg"; wide?: boolean; id?: string }) {
  return (
    <div className={cn("hidden flex-col leading-[1.2] shrink-0", wide ? "xl:flex" : "lg:flex")}>
      <span className="text-[12px] text-txt-muted whitespace-nowrap">{label}</span>
      <span className={cn("ds-num text-[15px] font-medium whitespace-pre mt-0.5", tone === "pos" ? "text-positive" : tone === "neg" ? "text-negative" : "text-txt-primary")}>{id ? <Roll text={value} id={id} /> : value}</span>
    </div>
  );
}

/** Timeframes shown as pills; the rest live in the ▾ menu (TradingView-style favourites). */
const INTERVAL_GROUPS: { label: string; items: ChartInterval[] }[] = [
  { label: "Minutes", items: ["1m", "3m", "5m", "15m", "30m"] },
  { label: "Hours", items: ["1h", "2h", "4h", "8h", "12h"] },
  { label: "Days", items: ["1d", "3d", "1w", "1M"] },
];

function ChartToolbar({ interval, onInterval, indicators, setIndicators, studies, setStudies, settings, coin, chartType, onChartType, scaleMode, onScaleMode, onView, snapRef, biasRef, panelOpen, setSnapWide }: {
  panelOpen: boolean;
  setSnapWide: (v: boolean) => void;
  snapRef: React.MutableRefObject<Pick<SnapApi, "chart" | "shot" | "prepare"> | null>;
  biasRef: React.RefObject<HTMLDivElement | null>;
  interval: ChartInterval; onInterval: (i: ChartInterval) => void; coin: string;
  indicators: Indicators; setIndicators: (f: (i: Indicators) => Indicators) => void;
  studies: Study[]; setStudies: (f: (s: Study[]) => Study[]) => void; settings: ChartSettings;
  chartType: ChartType; onChartType: (t: ChartType) => void;
  scaleMode: ScaleMode; onScaleMode: (m: ScaleMode) => void;
  onView: (k: ViewCmd["kind"]) => void;
}) {
  // Start loading a timeframe while the mouse rests on its button; a quick pass over the row loads nothing.
  const queryClient = useQueryClient();
  const warmTimer = useRef(0);
  const warm = (i: ChartInterval) => ({
    onPointerEnter: () => {
      window.clearTimeout(warmTimer.current);
      if (i !== interval) warmTimer.current = window.setTimeout(() => void queryClient.prefetchQuery({ ...candleQueryOptions(coin, i), staleTime: 15_000 }), 70);
    },
    onPointerLeave: () => window.clearTimeout(warmTimer.current),
  });
  useEffect(() => () => window.clearTimeout(warmTimer.current), []);
  const pinned = usePrefs((s) => s.trading.pinned);
  const openSettings = usePrefs((s) => s.openSettings);
  const [tfOpen, setTfOpen] = useState(false);
  // Only as many pinned timeframes as fit: the rest stay in the ▾ menu, so the buttons on the
  // right (reset, camera, settings) are never pushed off a narrow chart.
  const barRef = useRef<HTMLDivElement>(null);
  const [barW, setBarW] = useState(0);
  useLayoutEffect(() => {
    const el = barRef.current;
    if (!el) return;
    setBarW(el.clientWidth);
    const ro = new ResizeObserver(([e]) => setBarW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const slim = barW > 0 && barW < 520;
  const fits = barW === 0 ? 99 : Math.max(1, Math.floor((barW - (barW >= 860 ? 470 : slim ? 276 : 372)) / (barW >= 860 ? 50 : 43)));
  const all = pinned.includes(interval) ? pinned : [...pinned, interval];
  const shown = all.length <= fits ? all : all.filter((i) => i !== interval).slice(0, fits - 1).concat(interval).sort((a, b) => all.indexOf(a) - all.indexOf(b));
  return (
    // @container: on narrow chart columns the Indicators label and timeframe padding shrink so the
    // camera and settings buttons on the right stay visible.
    <div ref={barRef} className="@container h-10 shrink-0 flex items-center gap-2 px-2 border-b border-border">
      <div className="relative isolate flex items-center gap-0.5">
        <Glide on={interval} className="rounded-lg bg-elevated-2" />
        {shown.map((i) => (
          <Button key={i} glide={i} on={interval === i} onClick={() => onInterval(i)} {...warm(i)} className="@max-[860px]:px-2! ds-num">
            {INTERVAL_LABEL[i]}
          </Button>
        ))}
        <Popover
          open={tfOpen} onOpenChange={setTfOpen} tip="All timeframes" className="w-[184px] p-1.5"
          trigger={<Button square aria-label="All timeframes" className="w-7! aria-expanded:bg-elevated-2 aria-expanded:text-txt-primary"><CaretDown size={14} /></Button>}
        >
          {INTERVAL_GROUPS.map((g) => (
            <div key={g.label} className="pb-1 last:pb-0">
              <div className="px-1.5 pt-1 pb-1 text-[11px] font-medium text-txt-muted">{g.label}</div>
              <div className="grid grid-cols-3 gap-1">
                {g.items.map((i) => (
                  <Button key={i} size="sm" on={interval === i} onClick={() => { onInterval(i); setTfOpen(false); }} {...warm(i)} className="ds-num">{INTERVAL_LABEL[i]}</Button>
                ))}
              </div>
            </div>
          ))}
        </Popover>
      </div>
      <span className="w-px h-5 bg-border" />
      <Menu
        tip="Chart type" className="w-[190px]"
        trigger={<Button square aria-label="Chart type" className="aria-expanded:bg-elevated-2 aria-expanded:text-txt-primary"><ChartTypeIcon t={chartType} size={20} /></Button>}
      >
        {CHART_TYPES.map((t) => (
          <MenuItem key={t.id} on={chartType === t.id} icon={<ChartTypeIcon t={t.id} />} onSelect={() => onChartType(t.id)}>{t.label}</MenuItem>
        ))}
      </Menu>
      <span className="w-px h-5 bg-border" />
      <IndicatorsMenu indicators={indicators} setIndicators={setIndicators} studies={studies} setStudies={setStudies} settings={settings} interval={interval} coin={coin} />

      {/* Price scale — right side, like TradingView's bottom-right controls */}
      <div className="ml-auto flex items-center gap-0.5">
        {slim ? (
          <Menu
            tip="Price scale" align="end" className="w-[170px]"
            trigger={<Button square aria-label="Price scale" className="aria-expanded:bg-elevated-2 aria-expanded:text-txt-primary"><ArrowsVertical size={18} /></Button>}
          >
            <MenuItem on={scaleMode === "pct"} onSelect={() => onScaleMode(scaleMode === "pct" ? "normal" : "pct")}>Percentage</MenuItem>
            <MenuItem on={scaleMode === "log"} onSelect={() => onScaleMode(scaleMode === "log" ? "normal" : "log")}>Logarithmic</MenuItem>
            <MenuItem onSelect={() => onView("fit")}>Auto-fit price</MenuItem>
          </Menu>
        ) : (
          <>
            <Button on={scaleMode === "pct"} onClick={() => onScaleMode(scaleMode === "pct" ? "normal" : "pct")} tip="Percentage scale" className="@max-[860px]:px-2! ds-num">%</Button>
            <Button on={scaleMode === "log"} onClick={() => onScaleMode(scaleMode === "log" ? "normal" : "log")} tip="Logarithmic scale" className="@max-[860px]:px-2! ds-num">log</Button>
            <Button onClick={() => onView("fit")} tip="Auto-fit the price axis" className="@max-[860px]:px-2! ds-num">auto</Button>
          </>
        )}
        <Button square onClick={() => onView("reset")} tip="Reset chart view"><ArrowCounterClockwise size={18} /></Button>
        <span className="w-px h-5 bg-border mx-1" />
        <ShareButton snapRef={snapRef} biasRef={biasRef} panelOpen={panelOpen} setSnapWide={setSnapWide} coin={coin} interval={interval} label={INTERVAL_LABEL[interval] ?? interval} />
        <Button square onClick={() => openSettings("chart")} tip="Chart look: colours, grid, timezone"><GearSix size={18} /></Button>
      </div>
    </div>
  );
}

/** 16px glyphs for each chart type (TradingView-like). */
function ChartTypeIcon({ t, size = 16 }: { t: ChartType; size?: number }) {
  // Stroke matches Phosphor's regular weight at the size drawn, like the drawing toolbar's icons.
  const c = { width: size, height: size, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 16 / size * 1.4, strokeLinecap: "round" as const };
  switch (t) {
    case "candles":
      return <svg {...c}><path d="M5 2v2.5M5 11v3M11 1.5v3.5M11 10v4" /><rect x="3.3" y="4.5" width="3.4" height="6.5" rx="0.6" fill="currentColor" /><rect x="9.3" y="5" width="3.4" height="5" rx="0.6" fill="currentColor" /></svg>;
    case "hollow":
      return <svg {...c}><path d="M5 2v2.5M5 11v3M11 1.5v3.5M11 10v4" /><rect x="3.3" y="4.5" width="3.4" height="6.5" rx="0.6" /><rect x="9.3" y="5" width="3.4" height="5" rx="0.6" fill="currentColor" /></svg>;
    case "heikin":
      return <svg {...c}><path d="M5 3v2M5 10v3M11 2v3M11 10.5v3" /><rect x="3.3" y="5" width="3.4" height="5" rx="1.4" fill="currentColor" /><rect x="9.3" y="5" width="3.4" height="5.5" rx="1.4" /></svg>;
    case "bars":
      return <svg {...c}><path d="M5 2.5v11M3 5h2M5 11h2M11 1.5v11M9 9.5h2M11 3.5h2" /></svg>;
    case "line":
      return <svg {...c}><path d="M1.5 12l4-4.5 3 2.5L14.5 3.5" /></svg>;
    case "area":
      return <svg {...c}><path d="M1.5 12l4-4.5 3 2.5L14.5 3.5" /><path d="M1.5 12l4-4.5 3 2.5L14.5 3.5V14H1.5z" fill="currentColor" fillOpacity="0.22" stroke="none" /></svg>;
  }
}

// ─── Evidence (compact; click a row for the explanation) ────────

function EvidenceList({ bias }: { bias: BiasResult | null }) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (!bias) return null;
  return (
    <div data-snap-group className="ds-panel">
      <div className="h-10 px-4 flex items-center justify-between border-b border-border">
        <span className="text-[13px] font-semibold text-txt-primary">Flow readings</span>
        <span className="text-[11px] text-txt-muted">tap for detail</span>
      </div>
      {bias.source === "recorder" ? (
        <div data-snap-row className="px-4 py-3 text-[12px] text-txt-muted leading-[1.45]">
          Readings fill in once this tab has a few minutes of live tape.
        </div>
      ) : (
        bias.signals.map((s) => (
          <EvidenceRow key={s.id} s={s} open={openId === s.id} onToggle={() => setOpenId((v) => (v === s.id ? null : s.id))} />
        ))
      )}
      <Tip side="top" label="Order flow is read live from Hyperliquid from the moment this tab opens. HL has no public historical tape, so delta, prints and OI change build up over the session. Cohorts come from Hyperliquid's public leaderboard; past PnL doesn't guarantee future skill.">
        <div data-snap-row className="px-4 py-2.5 border-t border-border flex items-center gap-1.5 text-[11px] text-txt-muted">
          <Info size={13} />
          What the flow is doing, not a trade call.
        </div>
      </Tip>
    </div>
  );
}

function EvidenceRow({ s, open, onToggle }: { s: Signal; open: boolean; onToggle: () => void }) {
  // Only flows with a factual sign get colour (who aggressed, which side size took).
  const signed = s.id === "delta" || s.id === "whales";
  const tone = signed && s.score >= 0.15 ? "text-positive" : signed && s.score <= -0.15 ? "text-negative" : "text-txt-secondary";
  return (
    <div data-snap-row className={cn("border-t border-border first-of-type:border-t-0", !s.available && "opacity-55")}>
      <button onClick={onToggle} aria-expanded={open} className="w-full px-4 py-2 flex items-center gap-2 text-left ds-row-hover outline-none focus-visible:outline-2 focus-visible:outline-white/70 focus-visible:-outline-offset-2 active:bg-white/[0.06]">
        <CaretRight size={11} className={cn("text-txt-muted shrink-0 transition-transform", open && "rotate-90")} />
        <span className="flex-1 min-w-0">
          <span className="block text-[13px] font-medium text-txt-primary truncate">{s.label}</span>
          <span className={cn("block ds-num text-[12px] leading-snug", tone)}>{s.available ? <Phrases text={s.value} /> : "—"}</span>
        </span>
      </button>
      {open && (s.available ? s.read : s.why) && <p className="px-4 pl-[33px] pb-2.5 -mt-0.5 text-[12px] text-txt-secondary leading-[1.5]">{s.available ? s.read : s.why}</p>}
    </div>
  );
}

/** "a · b · c" that wraps only between the parts, so "−$3.5M 15m" never splits across lines. */
function Phrases({ text }: { text: string }) {
  const parts = text.split(" · ");
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>
          <span className="whitespace-nowrap">{p}{i < parts.length - 1 ? " ·" : ""}</span>
          {i < parts.length - 1 ? " " : ""}
        </span>
      ))}
    </>
  );
}

// ─── Shared pieces ──────────────────────────────────────────────

function useFundingCountdown() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (now == null) return "";
  // Hyperliquid pays funding every hour, on the hour.
  const left = 3_600_000 - (now % 3_600_000);
  const m = Math.floor(left / 60_000);
  const s = Math.floor((left % 60_000) / 1000);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}


/** Indicator groups in the menu, in order. */
const INDICATOR_GROUPS: { key: string; label: string; short: string; ids: IndicatorId[] }[] = [
  { key: "price", label: "Price & volume", short: "Price & vol", ids: ["volume", "vwap", "vpvr", "profile"] },
  { key: "flow", label: "Order flow", short: "Order flow", ids: ["heatmap", "delta", "cvd", "absorption", "barstats", "bubbles"] },
  { key: "pos", label: "Positioning", short: "Positioning", ids: ["oi", "regimes", "funding", "liqs", "liqheat"] },
  { key: "vol", label: "Volatility & options", short: "Volatility", ids: ["optlvl", "gex", "dvol", "rv"] },
];
/** Standard TA studies: their own pill, and listed after the order-flow tools in All. */
const TECH_GROUP = { key: "tech", label: "Technicals", short: "Technicals" };

const ROW = "w-full flex items-start gap-3 px-2.5 py-1.5 rounded-lg text-left outline-none focus-visible:bg-elevated transition-colors";

function IndicatorsMenu({ indicators, setIndicators, studies, setStudies, settings, interval, coin }: {
  indicators: Indicators; setIndicators: (f: (i: Indicators) => Indicators) => void;
  studies: Study[]; setStudies: (f: (s: Study[]) => Study[]) => void; settings: ChartSettings;
  interval: ChartInterval; coin: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const inputRef = useRef<HTMLInputElement>(null);
  const active = INDICATORS.filter((i) => indicators[i.id] !== "off").length + studies.length;
  const byId = new Map(INDICATORS.map((i) => [i.id, i]));
  const needle = q.trim().toLowerCase();
  const groups = INDICATOR_GROUPS.filter((g) => cat === "all" || g.key === cat).map((g) => ({
    ...g,
    items: g.ids.map((id) => byId.get(id)).filter((i): i is NonNullable<typeof i> => !!i)
      .filter((i) => !needle || i.label.toLowerCase().includes(needle) || i.desc.toLowerCase().includes(needle) || g.label.toLowerCase().includes(needle)),
  })).filter((g) => g.items.length);
  const techItems = cat === "all" || cat === "tech"
    ? STUDIES.filter((d) => !needle || d.label.toLowerCase().includes(needle) || d.desc.toLowerCase().includes(needle) || d.type.includes(needle) || "technicals".includes(needle))
    : [];
  const toggle = (id: IndicatorId) => setIndicators((s) => ({ ...s, [id]: s[id] !== "off" ? "off" : "on" }));
  const addStudy = (t: StudyType) => setStudies((s) => [...s, newStudy(t, s)]);
  // What the arrow keys can land on: everything but indicators this coin or timeframe can't show.
  const picks: { key: string; run: () => void }[] = [
    ...groups.flatMap((g) => g.items).filter((i) => indicators[i.id] !== "off" || !unsupportedReason(i.id, interval, coin, settings)).map((i) => ({ key: i.id as string, run: () => toggle(i.id) })),
    ...techItems.map((d) => ({ key: `t:${d.type}`, run: () => addStudy(d.type) })),
  ];
  const [sel, setSel] = useState<string | null>(null);
  const at = Math.max(0, picks.findIndex((p) => p.key === sel));
  const pick = picks[at];
  const listRef = useRef<HTMLDivElement>(null);
  const moveTo = (i: number) => {
    setSel(picks[i].key);
    listRef.current?.querySelector(`[data-glide="${picks[i].key}"]`)?.scrollIntoView({ block: "nearest" });
  };
  const top = () => { setSel(null); if (listRef.current) listRef.current.scrollTop = 0; };
  return (
    <div data-tour="indicators" className="flex">
      <Popover
        open={open} onOpenChange={(v) => { if (v) { setQ(""); setSel(null); } setOpen(v); }} focusRef={inputRef}
        className="w-[472px] flex flex-col max-h-[min(600px,var(--radix-popover-content-available-height))]"
        trigger={
          <Button aria-label="Indicators" className="aria-expanded:bg-elevated-2 aria-expanded:text-txt-primary">
            <ChartBar size={18} />
            <span className="hidden @[860px]:inline">Indicators</span>
            {active > 0 && <span className="ds-num text-[11px] text-txt-muted">{active}</span>}
          </Button>
        }
      >
          <div className="p-2 border-b border-border">
            <div className="h-8 flex items-center gap-2 px-2.5 rounded-lg bg-panel border border-border focus-within:border-white/[0.22]">
              <MagnifyingGlass size={14} className="text-txt-muted shrink-0" />
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => { setQ(e.target.value); top(); }}
                onKeyDown={(e) => listKeys(e, at, picks.length, moveTo, () => pick?.run())}
                placeholder="Search indicators"
                className="flex-1 min-w-0 bg-transparent outline-none text-[13px] text-txt-primary placeholder:text-txt-muted"
              />
            </div>
            <div className="relative isolate mt-2 flex items-center gap-1 overflow-x-auto" style={{ scrollbarWidth: "none" }}>
              <Glide on={cat} className="rounded-lg bg-elevated-2" />
              {[
                { key: "all", short: "All", n: active },
                ...INDICATOR_GROUPS.map((g) => ({ key: g.key, short: g.short, n: g.ids.filter((id) => byId.has(id) && indicators[id] !== "off").length })),
                { key: TECH_GROUP.key, short: TECH_GROUP.short, n: studies.length },
              ].map((g) => (
                <Button key={g.key} glide={g.key} size="sm" on={cat === g.key} onClick={() => { setCat(g.key); top(); }} className="px-2! gap-1!">
                  {g.short}
                  {g.n > 0 && <span className="ds-num text-[11px] text-txt-muted">{g.n}</span>}
                </Button>
              ))}
            </div>
          </div>
          <div ref={listRef} className="overflow-y-auto overscroll-contain p-1.5">
            <div className="relative isolate">
            <Glide fast on={pick?.key} className="rounded-lg bg-white/[0.07]" />
            {groups.map((g) => (
              <div key={g.label}>
                {g.items.map((i) => {
                  const isOn = indicators[i.id] !== "off";
                  const why = unsupportedReason(i.id, interval, coin, settings);
                  const locked = !!why && !isOn; // can always switch an indicator off
                  return (
                    <button
                      key={i.id} data-glide={i.id}
                      disabled={locked} onMouseMove={(e) => { if (!locked && reallyMoved(e)) setSel(i.id); }}
                      onClick={() => toggle(i.id)}
                      role="checkbox"
                      aria-checked={isOn}
                      className={cn(ROW, locked ? "cursor-default" : "active:bg-white/[0.05]")}
                    >
                      <span className={cn("mt-[2px] w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors", isOn ? "bg-sel border-sel" : "border-white/[0.22]", locked && "opacity-40")}>
                        {isOn && <Check size={11} weight="bold" className="text-black" />}
                      </span>
                      <span className="min-w-0">
                        <span className={cn("block text-[13px] font-medium", locked ? "text-txt-dim" : "text-txt-primary")}>{i.label}</span>
                        <span className="block text-[12px] leading-[1.4] text-txt-muted">{why ?? i.desc}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
            {techItems.map((d) => {
              const n = studies.filter((s) => s.type === d.type).length;
              return (
                <button
                  key={d.type} data-glide={`t:${d.type}`} onMouseMove={(e) => { if (reallyMoved(e)) setSel(`t:${d.type}`); }}
                  onClick={() => addStudy(d.type)}
                  className={cn("group active:bg-white/[0.05]", ROW)}
                >
                  <span className={cn("mt-[2px] w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors", n ? "bg-sel border-sel" : "border-white/[0.22]")}>
                    {n ? <span className="text-[11px] font-bold text-black ds-num leading-none">{n}</span> : <Plus size={10} weight="bold" className="text-txt-muted group-hover:text-txt-primary" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium text-txt-primary">{d.label}</span>
                    <span className="block text-[12px] leading-[1.4] text-txt-muted">
                      {d.desc}{n ? ` · ${studies.filter((s) => s.type === d.type).map((s) => STUDY_BY_TYPE.get(s.type)!.title(s.v)).join(", ")} on chart` : ""}
                    </span>
                  </span>
                  <span className="mt-[2px] text-[11px] text-txt-muted opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 whitespace-nowrap">{n ? "+ Add another" : "+ Add"}</span>
                </button>
              );
            })}
            {!groups.length && !techItems.length && <div className="px-3 py-6 text-center text-[13px] text-txt-muted">No indicator matches “{q}”{cat !== "all" && " in this group"}</div>}
            </div>
          </div>
      </Popover>
    </div>
  );
}


export function CoinPicker({ coin, onPick }: { coin: string; onPick: (c: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const { data } = useQuery({
    queryKey: ["bias-markets"],
    queryFn: async (): Promise<MarketRow[]> => {
      const res = await fetch("/api/scanner");
      if (!res.ok) throw new Error("markets");
      const j = await res.json();
      return j.markets ?? [];
    },
    staleTime: 60_000,
    enabled: open,
  });

  const s = q.trim().toUpperCase();
  const rows = useMemo(() => {
    const all = data ?? [];
    if (!s) return all.slice(0, 60);
    // Names that start with it come first.
    const hit = all.filter((m) => m.coin.toUpperCase().includes(s));
    const first = (m: MarketRow) => m.coin.toUpperCase().startsWith(s);
    return [...hit.filter(first), ...hit.filter((m) => !first(m))].slice(0, 60);
  }, [data, s]);
  const at = Math.min(sel, Math.max(0, rows.length - 1));
  const pick = (c: string) => { onPick(c); setOpen(false); };
  const moveTo = (i: number) => { setSel(i); listRef.current?.querySelector(`[data-glide="${rows[i].coin}"]`)?.scrollIntoView({ block: "nearest" }); };

  return (
    <Popover
      open={open} onOpenChange={(v) => { if (v) { setQ(""); setSel(0); } setOpen(v); }} focusRef={inputRef} className="w-[340px] overflow-hidden"
      trigger={
        <button type="button" className={cn("group flex items-center gap-2 h-9 pl-[7px] pr-3 rounded-lg border border-white/[0.1] bg-elevated hover:bg-elevated-2 hover:border-white/[0.18] aria-expanded:bg-elevated-2 aria-expanded:border-white/[0.18]", PRESS)}>
          <TokenIcon symbol={coin} size={22} />
          <span className="text-[15px] font-semibold text-txt-primary">{coin}</span>
          <span className="text-[11px] text-txt-muted whitespace-nowrap max-xl:hidden">-PERP</span>
          <CaretDown size={14} className="text-txt-muted transition-transform duration-200 group-hover:text-txt-primary group-aria-expanded:rotate-180 motion-reduce:transition-none" />
        </button>
      }
    >
          <div className="flex items-center gap-2.5 px-4 h-11 border-b border-border">
            <MagnifyingGlass size={16} className="text-txt-muted" />
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => { setQ(e.target.value); setSel(0); if (listRef.current) listRef.current.scrollTop = 0; }}
              onKeyDown={(e) => listKeys(e, at, rows.length, moveTo, () => pick(rows[at].coin))}
              placeholder="Search Hyperliquid perps"
              className="flex-1 bg-transparent outline-none text-[14px] placeholder:text-txt-muted"
            />
          </div>
          <div ref={listRef} className="max-h-[372px] overflow-y-auto overscroll-contain p-1.5">
            <div className="relative isolate">
              <Glide fast on={rows[at]?.coin} className="rounded-lg bg-white/[0.08]" />
              {!data && <div className="px-3 py-4 text-[13px] text-txt-muted">Loading markets…</div>}
              {data && rows.length === 0 && <div className="px-3 py-4 text-[13px] text-txt-muted">No market matches “{q.trim()}”</div>}
              {rows.map((m, i) => {
                const hit = s ? m.coin.toUpperCase().indexOf(s) : -1;
                const chg = m.priceChange24hPct;
                return (
                  <button
                    key={m.coin} data-glide={m.coin} tabIndex={-1}
                    onMouseMove={(e) => { if (reallyMoved(e)) setSel(i); }}
                    onClick={() => pick(m.coin)}
                    className="w-full flex items-center gap-2.5 px-2.5 h-9 rounded-lg text-left outline-none active:scale-[0.99] transition-transform motion-reduce:transform-none"
                  >
                    <TokenIcon symbol={m.coin} size={20} />
                    <span className="text-[13px] font-semibold text-txt-primary"><Lit text={m.coin} idx={hit < 0 ? [] : Array.from({ length: s.length }, (_, k) => hit + k)} /></span>
                    {m.coin === coin && <Check size={13} weight="bold" className="text-txt-muted" />}
                    <span className="ml-auto ds-num text-[13px] text-txt-secondary">{fmtPrice(m.markPrice)}</span>
                    <span className={cn("w-[58px] text-right ds-num text-[12px]", chg == null ? "text-txt-muted" : chg >= 0 ? "text-positive" : "text-negative")}>
                      {chg == null ? fmtUsd(m.volume24hUsd).replace("+", "") : `${chg >= 0 ? "+" : "−"}${Math.abs(chg).toFixed(2)}%`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
    </Popover>
  );
}


// ─── Flow card (descriptive, bias v3) ──────────────────────────
// What the tape is doing — no long/short call, no score. Direction from
// order flow tested at coin-flip, so the card states facts only.

const deltaOf = (b: BiasResult | null | undefined) => b?.signals.find((s) => s.id === "delta");

/** Net share of taker volume needed before we call a side "aggressing". */
const SIDE_T = 0.1;
const sideOf = (r: number | null) => (r == null ? 0 : r >= SIDE_T ? 1 : r <= -SIDE_T ? -1 : 0);
const ratioOf = (b: BiasResult | null | undefined) => {
  const d = deltaOf(b);
  return d?.available && d.meta ? d.meta.ratio : null;
};

/** Headline: one side only when no other window clearly points the other way. */
function flowHeadline(ratio: number | null, mtf: OrderflowState["mtf"], active: "5m" | "15m" | "1h"): { text: string; side: number } {
  if (ratio == null) return { text: mtf?.[active].flow?.full ? "Few trades" : "Reading the tape", side: 0 };
  const side = sideOf(ratio);
  if (mtf) {
    const others = (["5m", "15m", "1h"] as const).filter((h) => h !== active).map((h) => ({ h, s: sideOf(ratioOf(mtf[h])) }));
    const against = others.filter((o) => o.s !== 0 && o.s !== side);
    // Windows disagree: say so plainly; the 5m/15m/1h tiles below show which way each leans.
    if (against.length) return { text: "Mixed flow", side: 0 };
  }
  return { text: side > 0 ? "Buyers aggressing" : side < 0 ? "Sellers aggressing" : "Balanced", side };
}

function BiasCard({ bias, of, active }: { bias: BiasResult | null; of: OrderflowState; active: "5m" | "15m" | "1h" }) {
  if (!bias) {
    return <div className="ds-panel ds-panel-signature h-[190px] skeleton" />;
  }
  const loading = of.flowLoading;
  const d = loading ? undefined : deltaOf(bias);
  const ratio = d?.available && d.meta ? d.meta.ratio : null;
  const warm = Math.min(1, bias.tapeMinutes / warmupFor(bias));
  // Recorder + live trades fill the window at once; without the recorder, only what this tab has seen.
  const winMin = { "5m": 5, "15m": 15, "1h": 60 }[active];
  const seen = bias.flow ? (bias.flow.full ? winMin : Math.floor(bias.flow.min)) : bias.source === "recorder" ? winMin : Math.floor(Math.min(winMin, bias.tapeMinutes));
  const win = loading || seen >= winMin ? active : `${Math.max(1, seen)}m (of ${active})`;
  const markerLeft = ratio == null ? "50%" : `${50 + Math.max(-1, Math.min(1, ratio / 0.4)) * 50}%`;
  const oi = bias.signals.find((s) => s.id === "oi");
  // Green/red glow follows who is aggressing (net taker volume), stronger past 20% net.
  const head = flowHeadline(ratio, of.mtf, active);
  // Green/red when one-sided (stronger past 20% net); low grey for mixed or balanced.
  const glow =
    ratio == null ? undefined
      : head.side === 0 ? "radial-gradient(120% 70% at 85% -10%, rgba(150,150,160,0.07), transparent 65%)"
      : `radial-gradient(120% 70% at 85% -10%, ${head.side > 0 ? "rgba(31,184,128," : "rgba(239,68,68,"}${Math.abs(ratio) >= 0.2 ? 0.16 : 0.08}), transparent 65%)`;
  return (
    <div className="ds-panel ds-panel-signature p-4 relative overflow-hidden">
      {glow && <div className="absolute inset-0 pointer-events-none" style={{ background: glow }} />}
      <div className="relative">
      <div className="flex items-start justify-between">
        <div>
          <Tip label="What the tape is doing right now. A description, not a trade call."><div className="ds-label mb-1 w-fit">Flow · last {win}</div></Tip>
          <div className="text-[15px] font-semibold tracking-[-0.01em] leading-none text-txt-primary">
            {loading ? "Loading flow" : head.text}
          </div>
        </div>
        {ratio != null && d?.meta && (
          <div className="text-right">
            <div className={cn("ds-num text-[15px] font-semibold leading-none", sideOf(ratio) > 0 ? "text-positive" : sideOf(ratio) < 0 ? "text-negative" : "text-txt-secondary")}>
              {Number.isFinite(d.meta.net) ? fmtUsdSigned(d.meta.net) : signedShare(ratio, d.meta.capped)}
            </div>
            <div className="ds-label mt-1">
              {Number.isFinite(d.meta.net) ? `${shareTxt(ratio)} of volume net ${ratio >= 0 ? "buy" : "sell"}` : `of volume net ${ratio >= 0 ? "buy" : "sell"}`}
            </div>
          </div>
        )}
      </div>

      {/* Net aggression gauge (share of taker volume) */}
      <div className="mt-4 relative h-2 rounded-full bg-elevated overflow-hidden">
        <div className="absolute inset-y-0 left-1/2 w-px bg-border-strong" />
      </div>
      <div className="relative h-0">
        <div
          className="absolute -top-[13px] w-[3px] h-[14px] rounded-full bg-txt-primary transition-[left] duration-700"
          style={{ left: `calc(${markerLeft} - 1.5px)` }}
        />
      </div>
      <div className="flex justify-between mt-1.5 ds-micro">
        <span>Sellers</span>
        <span>Balanced</span>
        <span>Buyers</span>
      </div>

      {oi?.available && <p className="mt-3 text-[13px] text-txt-secondary leading-[1.45]">{oi.read}</p>}

      {of.mtf && <MtfRow mtf={of.mtf} active={active} loading={loading} />}

      {bias.flow?.full && !d?.available && d?.why && <p className="mt-3 text-[13px] text-txt-secondary leading-[1.45]">{d.why}</p>}

      {!loading && !bias.flow && of.restored && of.restored.minutes > 0 && (
        <p className="mt-3 text-[12px] text-txt-muted">
          Resumed {of.restored.minutes} min of saved tape
          {of.restored.gapSec > 90 ? ` · ${Math.round(of.restored.gapSec / 60)} min gap while away (not reconstructed)` : ""}.
        </p>
      )}
      {bias.warmingUp && !loading && !bias.flow && (
        <div className="mt-4">
          <div className="flex justify-between ds-label mb-1.5">
            <span>Reading the tape — fills in after {warmupFor(bias)} min</span>
            <span className="ds-num">{Math.floor(warm * 100)}%</span>
          </div>
          <div className="h-1 rounded-full bg-elevated overflow-hidden">
            <div className="h-full bg-txt-secondary transition-[width] duration-1000" style={{ width: `${warm * 100}%` }} />
          </div>
        </div>
      )}
      {of.status === "error" && (
        <p className="mt-4 text-[12px] text-negative leading-[1.5]">
          Can&rsquo;t reach Hyperliquid&rsquo;s live feed from this network. The flow read needs the live tape.
        </p>
      )}
      </div>
    </div>
  );
}

/** Net share of volume. Recorder reads cap at ±30% (score is stored clamped), so show "≥ 30%". */
function shareTxt(r: number, capped = false): string {
  const p = Math.abs(Math.round(r * 100));
  return capped && p >= 30 ? "≥30%" : `${p}%`;
}
function signedShare(r: number, capped = false): string {
  const p = Math.abs(Math.round(r * 100));
  const sg = r > 0 && p > 0 ? "+" : r < 0 && p > 0 ? "−" : "";
  return capped && p >= 30 ? `≥${sg}30%` : `${sg}${p}%`;
}

function fmtUsdSigned(x: number): string {
  const a = Math.abs(x);
  const s = x < 0 ? "−" : "+";
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(1)}K`;
  return `${s}$${a.toFixed(0)}`;
}

// ─── Multi-timeframe ────────────────────────────────────────────

function MtfRow({ mtf, active, loading }: { mtf: NonNullable<OrderflowState["mtf"]>; active: "5m" | "15m" | "1h"; loading: boolean }) {
  const items = [mtf["5m"], mtf["15m"], mtf["1h"]];
  return (
    <div className="mt-4">
      <div className="grid grid-cols-3 gap-2">
        {items.map((b) => {
          const d = loading ? undefined : deltaOf(b);
          const need = ({ "5m": 5, "15m": 15, "1h": 60 } as const)[b.horizon];
          const got = Math.max(1, Math.floor(b.flow?.min ?? b.tapeMinutes));
          const r = d?.available && d.meta ? d.meta.ratio : null;
          const tone = r == null ? "text-txt-muted" : sideOf(r) > 0 ? "text-positive" : sideOf(r) < 0 ? "text-negative" : "text-txt-secondary";
          return (
            <div key={b.horizon} className={cn("rounded-lg border px-2.5 py-2 whitespace-nowrap", b.horizon === active ? "border-border-strong bg-elevated/40" : "border-border bg-void")}>
              <div className="ds-num text-[11px] text-txt-muted">{loading || b.flow?.full
                  ? b.horizon
                  : b.source === "recorder" && !b.flow
                  ? <>{b.horizon}<Tip label="From the 24/7 recorder until this tab's tape warms up"><span className="ml-1">rec</span></Tip></>
                  : b.flow || b.tapeMinutes < need
                    ? <Tip label={`Only ${got} min of trades so far`}><span>{got}m of {b.horizon}</span></Tip>
                    : b.horizon}</div>
              <div className={cn("ds-num text-[15px] font-semibold leading-[1.35] mt-0.5", tone)}>
                {r == null ? (b.flow?.full ? "—" : "…") : signedShare(r, d?.meta?.capped)}
              </div>
              <div className={cn("text-[12px] font-medium mt-0.5", r == null ? "text-txt-muted" : "text-txt-secondary")}>
                {r == null ? (b.flow?.full ? "Few trades" : loading ? "Loading" : "Warming up") : sideOf(r) > 0 ? "Net buying" : sideOf(r) < 0 ? "Net selling" : "Balanced"}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
