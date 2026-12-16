"use client";
import { useBookHeat, useLiqHeat, useLiqMap } from "@/lib/liqmap/use-liqmap";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, Plus, Search } from "lucide-react";
import { ArrowCounterClockwise, CaretDown, CaretRight, ChartBar, Info, ListDashes, SidebarSimple } from "@phosphor-icons/react";
import { useAppStore } from "@/stores/app-store";
import { useOrderflow, CHART_INTERVALS, INTERVAL_LABEL, horizonForInterval, type ChartInterval, type OrderflowState } from "@/lib/hooks/use-orderflow";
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
}

const usd = (x: number) => fmtUsd(x).replace("+", "");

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

  const [interval, setIntervalState] = useState<ChartInterval>("15m");
  const [indicators, setIndicatorsState] = useState<Indicators>(DEFAULT_INDICATORS);
  const [panelOpen, setPanelOpen] = useState(true);
  const [bookOpen, setBookOpen] = useState(true);
  const [chartType, setChartTypeState] = useState<ChartType>("candles");
  const [scaleMode, setScaleModeState] = useState<ScaleMode>("normal");
  const [viewCmd, setViewCmd] = useState<ViewCmd>({ n: 0, kind: "fit" });
  const snapRef = useRef<Pick<SnapApi, "chart" | "shot" | "prepare"> | null>(null);
  const biasRef = useRef<HTMLDivElement>(null);
  // Snapshot "Chart" with the panel open: hide the panel for a moment so the chart is captured full width.
  const [snapWide, setSnapWide] = useState(false);
  const [settings, setSettingsState] = useState<ChartSettings>(DEFAULT_SETTINGS);
  const [studies, setStudiesState] = useState<Study[]>([]);
  useEffect(() => {
    try {
      setSettingsState(loadSettings(localStorage.getItem(SETTINGS_KEY), localStorage.getItem(SETTINGS_KEY_V1)));
      setStudiesState(loadStudies(localStorage.getItem(STUDIES_KEY)));
      const ct = localStorage.getItem("mako:chart:type") as ChartType | null;
      if (ct && CHART_TYPES.some((t) => t.id === ct)) setChartTypeState(ct);
      const sm = localStorage.getItem("mako:chart:scale") as ScaleMode | null;
      if (sm === "log" || sm === "pct") setScaleModeState(sm);
      const v = localStorage.getItem("mako:chart:interval") as ChartInterval | null;
      const shared = new URLSearchParams(window.location.search).get("tf") as ChartInterval | null;
      const fixedTf = !startupApplied ? usePrefs.getState().trading.tf : null;
      if (shared && shared in CHART_INTERVALS) setIntervalState(shared);
      else if (fixedTf && fixedTf in CHART_INTERVALS) setIntervalState(fixedTf);
      else if (v && v in CHART_INTERVALS) setIntervalState(v);
      startupApplied = true;
      const ind = localStorage.getItem("mako:chart:indicators:v2");
      if (ind) {
        const saved = { ...DEFAULT_INDICATORS, ...JSON.parse(ind) } as Indicators;
        for (const id of PARKED_INDICATORS) saved[id] = "off";
        setIndicatorsState(saved);
      }
      if (localStorage.getItem("mako:terminal:panel") === "0") setPanelOpen(false);
      if (localStorage.getItem("mako:terminal:book") === "0") setBookOpen(false);
      // A shared chart link has done its job; drop it from the address bar.
      if (shared || new URLSearchParams(window.location.search).has("chart")) window.history.replaceState(null, "", window.location.pathname);
    } catch { /* ignore */ }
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
    <div className="h-16 shrink-0 ds-card-panel flex items-center gap-6 pl-2 pr-3">
      <div className="flex items-center gap-2">
        <CoinPicker coin={coin} onPick={onPick} />
      </div>
      <div className="flex flex-col leading-[1.15] min-w-[112px]">
        <span className="ds-num text-[20px] font-semibold text-txt-primary">{fmtPrice(px)}</span>
        <span className={cn("ds-num text-[12.5px]", ctx ? tone : "text-txt-muted")}>
          {ctx ? `${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%` : "—"}
        </span>
      </div>
      <Sep />
      <Stat wide label="24h change" value={ctx && chgAbs != null ? `${chgAbs >= 0 ? "+" : "−"}${Math.abs(chgAbs) >= 1 ? Math.abs(chgAbs).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : fmtPrice(Math.abs(chgAbs))}` : "—"} tone={ctx ? (chg >= 0 ? "pos" : "neg") : undefined} />
      <Stat label="Mark" value={ctx ? fmtPrice(ctx.markPx) : "—"} />
      <Stat label="24h volume" value={ctx ? usd(ctx.volume24hUsd) : "—"} />
      <Stat label="Open interest" value={ctx ? usd(ctx.oiUsd) : "—"} />
      <Stat
        label="Funding 8h / countdown"
        value={funding8h == null ? "—" : `${funding8h >= 0 ? "+" : ""}${funding8h.toFixed(4)}%  ${countdown}`}
        tone={funding8h == null ? undefined : funding8h > 0.03 ? "neg" : funding8h < -0.01 ? "pos" : undefined}
      />
      <VolStat vol={vol} />
      <div className="ml-auto flex items-center gap-2">
        <div data-tour="setups" className="flex"><SetupsMenu /></div>
        {/* The book only shows from lg up, so its toggle does too. */}
        <button
          onClick={onToggleBook}
          title={bookOpen ? "Hide order book" : "Show order book"}
          className={cn(
            "hidden lg:flex h-8 px-3 rounded-full text-[12.5px] font-medium whitespace-nowrap items-center gap-1.5 transition-colors",
            bookOpen ? "bg-elevated-2 text-sel" : "text-txt-muted hover:text-txt-primary hover:bg-elevated"
          )}
        >
          <ListDashes size={15} />
          Book
        </button>
        <button
          onClick={onTogglePanel}
          title={panelOpen ? "Hide bias panel" : "Show bias panel"}
          className={cn(
            "h-8 px-3 rounded-full text-[12.5px] font-medium whitespace-nowrap flex items-center gap-1.5 transition-colors",
            panelOpen ? "bg-elevated-2 text-sel" : "text-txt-muted hover:text-txt-primary hover:bg-elevated"
          )}
        >
          <SidebarSimple size={15} mirrored />
          Bias
        </button>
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
    <button
      onClick={() => setActiveModule("analytics")}
      title="Implied vol (options) vs 30-day realised vol, and the daily move options price in. Full read in Analytics."
      className="hidden xl:flex flex-col leading-[1.2] shrink-0 text-left rounded-md px-1.5 -mx-1.5 hover:bg-elevated"
    >
      <span className="text-[11.5px] text-txt-muted whitespace-nowrap">Vol · IV / RV</span>
      <span className="ds-num text-[14.5px] font-medium text-txt-primary mt-0.5 whitespace-nowrap">
        {iv != null ? iv.toFixed(0) : "—"} / {rv != null ? rv.toFixed(0) : "—"}
        {daily != null && <span className="text-txt-secondary text-[12.5px]"> · ±{daily.toFixed(1)}%/day</span>}
      </span>
    </button>
  );
}

const Sep = () => <span className="w-px h-7 bg-border shrink-0" />;

function Stat({ label, value, tone, wide }: { label: string; value: string; tone?: "pos" | "neg"; wide?: boolean }) {
  return (
    <div className={cn("hidden flex-col leading-[1.2] shrink-0", wide ? "xl:flex" : "lg:flex")}>
      <span className="text-[11.5px] text-txt-muted whitespace-nowrap">{label}</span>
      <span className={cn("ds-num text-[14.5px] font-medium whitespace-pre mt-0.5", tone === "pos" ? "text-positive" : tone === "neg" ? "text-negative" : "text-txt-primary")}>{value}</span>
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
  const pinned = usePrefs((s) => s.trading.pinned);
  const openSettings = usePrefs((s) => s.openSettings);
  const shown = pinned.includes(interval) ? pinned : [...pinned, interval];
  return (
    // @container: on narrow chart columns the Indicators label and timeframe padding shrink so the
    // camera and settings buttons on the right stay visible.
    <div className="@container h-10 shrink-0 flex items-center gap-2 px-2 border-b border-border">
      <div className="flex items-center gap-0.5">
        {shown.map((i) => (
          <button
            key={i}
            onClick={() => onInterval(i)}
            className={cn(
              "h-8 px-2 @[860px]:px-2.5 rounded-full text-[12.5px] font-medium ds-num whitespace-nowrap transition-colors",
              interval === i ? "bg-elevated-2 text-sel" : "text-txt-secondary hover:text-txt-primary"
            )}
          >
            {INTERVAL_LABEL[i]}
          </button>
        ))}
        <Dropdown
          title="All timeframes"
          trigger={(open) => (
            <span className={cn("h-8 w-7 rounded-lg flex items-center justify-center transition-colors", open ? "bg-elevated-2 text-txt-primary" : "text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]")}>
              <CaretDown size={14} />
            </span>
          )}
        >
          {(close) => (
            <div className="w-[176px] py-1.5">
              {INTERVAL_GROUPS.map((g) => (
                <div key={g.label} className="px-1.5 pb-1">
                  <div className="px-1.5 pt-1 pb-1 text-[11px] uppercase tracking-wide text-txt-dim">{g.label}</div>
                  <div className="grid grid-cols-3 gap-1">
                    {g.items.map((i) => (
                      <button
                        key={i}
                        onClick={() => { onInterval(i); close(); }}
                        className={cn("h-7 rounded-md text-[12px] ds-num font-medium transition-colors", interval === i ? "bg-elevated-2 text-sel" : "text-txt-secondary hover:bg-white/[0.05] hover:text-txt-primary")}
                      >
                        {INTERVAL_LABEL[i]}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Dropdown>
      </div>
      <span className="w-px h-5 bg-border" />
      <Dropdown
        title="Chart type"
        trigger={(open) => (
          <span className={cn("h-8 w-8 rounded-lg flex items-center justify-center transition-colors", open ? "bg-elevated-2 text-txt-primary" : "text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]")}>
            <ChartTypeIcon t={chartType} size={20} />
          </span>
        )}
      >
        {(close) => (
          <div className="w-[190px] py-1.5">
            {CHART_TYPES.map((t) => (
              <button
                key={t.id}
                onClick={() => { onChartType(t.id); close(); }}
                className={cn("w-full h-8 px-3 flex items-center gap-2.5 text-left text-[12.5px] transition-colors hover:bg-white/[0.04]", chartType === t.id ? "text-txt-primary" : "text-txt-secondary")}
              >
                <ChartTypeIcon t={t.id} />
                <span className="flex-1">{t.label}</span>
                {chartType === t.id && <Check className="w-3.5 h-3.5 text-txt-primary" />}
              </button>
            ))}
          </div>
        )}
      </Dropdown>
      <span className="w-px h-5 bg-border" />
      <IndicatorsMenu indicators={indicators} setIndicators={setIndicators} studies={studies} setStudies={setStudies} settings={settings} interval={interval} coin={coin} />

      {/* Price scale — right side, like TradingView's bottom-right controls */}
      <div className="ml-auto flex items-center gap-0.5">
        <ScaleBtn on={scaleMode === "pct"} onClick={() => onScaleMode(scaleMode === "pct" ? "normal" : "pct")} title="Percentage scale">%</ScaleBtn>
        <ScaleBtn on={scaleMode === "log"} onClick={() => onScaleMode(scaleMode === "log" ? "normal" : "log")} title="Logarithmic scale">log</ScaleBtn>
        <ScaleBtn on={false} onClick={() => onView("fit")} title="Auto-fit the price axis">auto</ScaleBtn>
        <button
          onClick={() => onView("reset")}
          title="Reset chart view"
          className="h-8 w-8 rounded-lg flex items-center justify-center text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05] transition-colors"
        >
          <ArrowCounterClockwise size={18} />
        </button>
        <span className="w-px h-5 bg-border mx-1" />
        <ShareButton snapRef={snapRef} biasRef={biasRef} panelOpen={panelOpen} setSnapWide={setSnapWide} coin={coin} interval={interval} label={INTERVAL_LABEL[interval] ?? interval} />
        <button
          onClick={() => openSettings("chart")}
          title="Chart look: colours, grid, timezone"
          className="h-8 w-8 rounded-lg flex items-center justify-center text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05] transition-colors"
        >
          <GearSix size={18} />
        </button>
      </div>
    </div>
  );
}


function ScaleBtn({ on, onClick, title, children }: { on: boolean; onClick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={cn("h-8 px-2.5 rounded-lg text-[12.5px] font-medium ds-num transition-colors", on ? "bg-elevated-2 text-txt-primary" : "text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]")}
    >
      {children}
    </button>
  );
}

/** Small popover anchored under its trigger; closes on outside click / Escape. */
function Dropdown({ trigger, title, children }: { trigger: (open: boolean) => React.ReactNode; title: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen((v) => !v)} title={title} className="flex">{trigger(open)}</button>
      {open && (
        <div className="absolute left-0 top-9 z-50 rounded-lg border border-white/[0.12] bg-popover shadow-2xl">
          {children(() => setOpen(false))}
        </div>
      )}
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
      <div data-snap-row className="px-4 py-2.5 border-t border-border flex items-center gap-1.5 text-[11px] text-txt-muted"
        title="Order flow is read live from Hyperliquid from the moment this tab opens. HL has no public historical tape, so delta, prints and OI change build up over the session. Cohorts come from Hyperliquid's public leaderboard; past PnL doesn't guarantee future skill.">
        <Info size={13} />
        What the flow is doing, not a trade call.
      </div>
    </div>
  );
}

function EvidenceRow({ s, open, onToggle }: { s: Signal; open: boolean; onToggle: () => void }) {
  // Only flows with a factual sign get colour (who aggressed, which side size took).
  const signed = s.id === "delta" || s.id === "whales";
  const tone = signed && s.score >= 0.15 ? "text-positive" : signed && s.score <= -0.15 ? "text-negative" : "text-txt-secondary";
  return (
    <div data-snap-row className={cn("border-t border-border first-of-type:border-t-0", !s.available && "opacity-55")}>
      <button onClick={onToggle} className="w-full px-4 py-2 flex items-center gap-2 text-left ds-row-hover">
        <CaretRight size={11} className={cn("text-txt-muted shrink-0 transition-transform", open && "rotate-90")} />
        <span className="flex-1 min-w-0">
          <span className="block text-[12.5px] font-medium text-txt-primary truncate">{s.label}</span>
          <span className={cn("block ds-num text-[11.5px] leading-snug", tone)}>{s.available ? <Phrases text={s.value} /> : "—"}</span>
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

function IndicatorsMenu({ indicators, setIndicators, studies, setStudies, settings, interval, coin }: {
  indicators: Indicators; setIndicators: (f: (i: Indicators) => Indicators) => void;
  studies: Study[]; setStudies: (f: (s: Study[]) => Study[]) => void; settings: ChartSettings;
  interval: ChartInterval; coin: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    // preventScroll: focusing must not scroll the chart panel sideways.
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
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
  const firstMatch = groups[0]?.items.find((i) => indicators[i.id] !== "off" || !unsupportedReason(i.id, interval, coin, settings));
  return (
    <div ref={ref} data-tour="indicators" className="relative">
      <button
        onClick={() => { setQ(""); setOpen((v) => !v); }}
        title="Indicators"
        className={cn("h-8 px-2.5 rounded-lg text-[12.5px] font-medium flex items-center gap-2 transition-colors", open ? "bg-elevated-2 text-txt-primary" : "text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]")}
      >
        <ChartBar size={18} />
        <span className="hidden @[860px]:inline">Indicators</span>
        {active > 0 && <span className="ds-num text-[11px] text-txt-muted">{active}</span>}
      </button>
      {open && (
        <div onWheel={(e) => e.stopPropagation()} className="absolute right-0 top-9 z-50 w-[388px] rounded-xl border border-white/[0.12] bg-popover shadow-2xl flex flex-col max-h-[min(600px,calc(100vh-170px))]">
          <div className="p-2 border-b border-border">
            <div className="h-8 flex items-center gap-2 px-2.5 rounded-full bg-panel border border-border">
              <Search className="w-3.5 h-3.5 text-txt-muted shrink-0" />
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  if (firstMatch) toggle(firstMatch.id);
                  else if (techItems[0]) addStudy(techItems[0].type);
                }}
                placeholder="Search indicators"
                className="flex-1 min-w-0 bg-transparent outline-none text-[12.5px] text-txt-primary placeholder:text-txt-muted"
              />
            </div>
            <div className="mt-2 flex items-center gap-1 overflow-x-auto" style={{ scrollbarWidth: "none" }}>
              {[
                { key: "all", short: "All", n: active },
                ...INDICATOR_GROUPS.map((g) => ({ key: g.key, short: g.short, n: g.ids.filter((id) => byId.has(id) && indicators[id] !== "off").length })),
                { key: TECH_GROUP.key, short: TECH_GROUP.short, n: studies.length },
              ].map((g) => (
                <button
                  key={g.key}
                  onClick={() => setCat(g.key)}
                  className={cn(
                    "h-7 px-2 rounded-full text-[12px] font-medium whitespace-nowrap shrink-0 flex items-center gap-1 transition-colors",
                    cat === g.key ? "bg-elevated-2 text-sel" : "text-txt-muted hover:text-txt-primary hover:bg-elevated"
                  )}
                >
                  {g.short}
                  {g.n > 0 && <span className="ds-num text-[10.5px] text-txt-muted">{g.n}</span>}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-y-auto overscroll-contain py-1.5">
            {groups.map((g) => (
              <div key={g.label}>
                {g.items.map((i) => {
                  const isOn = indicators[i.id] !== "off";
                  const why = unsupportedReason(i.id, interval, coin, settings);
                  const locked = !!why && !isOn; // can always switch an indicator off
                  return (
                    <button
                      key={i.id}
                      disabled={locked}
                      onClick={() => toggle(i.id)}
                      title={why ?? i.desc}
                      className={cn("w-full flex items-start gap-3 px-3 py-1.5 text-left", locked ? "cursor-default" : "hover:bg-elevated")}
                    >
                      <span className={cn("mt-[3px] w-3.5 h-3.5 rounded-[3px] border flex items-center justify-center shrink-0", isOn ? "bg-accent border-accent" : "border-border-strong", locked && "opacity-40")}>
                        {isOn && <Check className="w-2.5 h-2.5 text-black" strokeWidth={3} />}
                      </span>
                      <span className="min-w-0">
                        <span className={cn("block text-[13px] font-medium", locked ? "text-txt-dim" : "text-txt-primary")}>{i.label}</span>
                        <span className="block text-[11.5px] leading-[1.4] text-txt-muted">{why ?? i.desc}</span>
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
                  key={d.type}
                  onClick={() => addStudy(d.type)}
                  title={n ? "Add another copy with its own settings" : d.desc}
                  className="group w-full flex items-start gap-3 px-3 py-1.5 text-left hover:bg-elevated"
                >
                  <span className={cn("mt-[3px] w-3.5 h-3.5 rounded-[3px] border flex items-center justify-center shrink-0", n ? "bg-accent border-accent" : "border-border-strong")}>
                    {n ? <span className="text-[9.5px] font-bold text-black ds-num leading-none">{n}</span> : <Plus className="w-2.5 h-2.5 text-txt-muted group-hover:text-txt-primary" strokeWidth={3} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium text-txt-primary">{d.label}</span>
                    <span className="block text-[11.5px] leading-[1.4] text-txt-muted">
                      {d.desc}{n ? ` · ${studies.filter((s) => s.type === d.type).map((s) => STUDY_BY_TYPE.get(s.type)!.title(s.v)).join(", ")} on chart` : ""}
                    </span>
                  </span>
                  <span className="mt-[2px] text-[11px] text-txt-muted opacity-0 group-hover:opacity-100 whitespace-nowrap">{n ? "+ Add another" : "+ Add"}</span>
                </button>
              );
            })}
            {!groups.length && !techItems.length && <div className="px-3 py-6 text-center text-[12.5px] text-txt-muted">No indicator matches “{q}”{cat !== "all" && " in this group"}</div>}
          </div>
        </div>
      )}
    </div>
  );
}


export function CoinPicker({ coin, onPick }: { coin: string; onPick: (c: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const rows = useMemo(() => {
    const all = data ?? [];
    const s = q.trim().toUpperCase();
    return (s ? all.filter((m) => m.symbol.includes(s)) : all).slice(0, 60);
  }, [data, q]);

  return (
    <div ref={boxRef} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 h-9 pl-1.5 pr-2.5 rounded-md hover:bg-elevated transition-colors"
      >
        <TokenIcon symbol={coin} size={22} />
        <span className="text-[15px] font-semibold text-txt-primary">{coin}</span>
        <span className="text-[11px] text-txt-muted">-PERP</span>
        <CaretDown size={14} className="text-txt-muted" />
      </button>
      {open && (
        <div className="absolute left-0 top-11 z-50 w-[300px] rounded-xl border border-white/[0.12] bg-popover shadow-2xl overflow-hidden">
          <div className="flex items-center gap-2 px-3 h-10 border-b border-border">
            <Search className="w-3.5 h-3.5 text-txt-muted" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search Hyperliquid perps"
              className="flex-1 bg-transparent outline-none text-[13px] placeholder:text-txt-muted"
            />
          </div>
          <div className="max-h-[360px] overflow-y-auto py-1">
            {!data && <div className="px-3 py-4 text-[12px] text-txt-muted">Loading markets…</div>}
            {data && rows.length === 0 && <div className="px-3 py-4 text-[12px] text-txt-muted">No match</div>}
            {rows.map((m) => (
              <button
                key={m.coin}
                onClick={() => {
                  onPick(m.coin);
                  setOpen(false);
                  setQ("");
                }}
                className={cn(
                  "w-full flex items-center gap-2.5 px-3 h-9 text-left ds-row-hover",
                  m.coin === coin && "bg-elevated"
                )}
              >
                <TokenIcon symbol={m.coin} size={18} />
                <span className="text-[13px] font-medium text-txt-primary flex-1">{m.coin}</span>
                <span className="ds-num text-[11.5px] text-txt-muted">{fmtUsd(m.volume24hUsd).replace("+", "")}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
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
  if (ratio == null) return { text: "Reading the tape", side: 0 };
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
  const d = deltaOf(bias);
  const ratio = d?.available && d.meta ? d.meta.ratio : null;
  const warm = Math.min(1, bias.tapeMinutes / warmupFor(bias));
  // Until this tab's tape covers the window, the live read covers only what's been seen.
  const winMin = { "5m": 5, "15m": 15, "1h": 60 }[active];
  const seen = bias.source === "recorder" ? winMin : Math.floor(Math.min(winMin, bias.tapeMinutes));
  const win = seen >= winMin ? active : `${Math.max(1, seen)}m (of ${active})`;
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
          <div className="ds-label mb-1" title="What the tape is doing right now. A description, not a trade call.">Flow · last {win}</div>
          <div className="text-[15px] font-semibold tracking-[-0.01em] leading-none text-txt-primary">
            {head.text}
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

      {oi?.available && <p className="mt-3 text-[12.5px] text-txt-secondary leading-[1.45]">{oi.read}</p>}

      {of.mtf && <MtfRow mtf={of.mtf} active={active} />}

      {of.restored && of.restored.minutes > 0 && (
        <p className="mt-3 text-[11.5px] text-txt-muted">
          Resumed {of.restored.minutes} min of saved tape
          {of.restored.gapSec > 90 ? ` · ${Math.round(of.restored.gapSec / 60)} min gap while away (not reconstructed)` : ""}.
        </p>
      )}
      {bias.warmingUp && (
        <div className="mt-4">
          <div className="flex justify-between ds-label mb-1.5">
            <span>Reading the tape — fills in after {warmupFor(bias)} min</span>
            <span className="ds-num">{Math.floor(warm * 100)}%</span>
          </div>
          <div className="h-1 rounded-full bg-elevated overflow-hidden">
            <div className="h-full bg-accent transition-[width] duration-1000" style={{ width: `${warm * 100}%` }} />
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

function MtfRow({ mtf, active }: { mtf: NonNullable<OrderflowState["mtf"]>; active: "5m" | "15m" | "1h" }) {
  const items = [mtf["5m"], mtf["15m"], mtf["1h"]];
  return (
    <div className="mt-4">
      <div className="grid grid-cols-3 gap-2">
        {items.map((b) => {
          const d = deltaOf(b);
          const r = d?.available && d.meta ? d.meta.ratio : null;
          const tone = r == null ? "text-txt-dim" : sideOf(r) > 0 ? "text-positive" : sideOf(r) < 0 ? "text-negative" : "text-txt-secondary";
          return (
            <div key={b.horizon} className={cn("rounded-[8px] border px-2.5 py-2", b.horizon === active ? "border-border-strong bg-elevated/40" : "border-border bg-void")}>
              <div className="flex items-baseline justify-between">
                <span className="ds-num text-[11px] text-txt-muted">{b.horizon}{b.source === "recorder"
                  ? <span className="ml-1 text-txt-dim" title="From the 24/7 recorder until this tab's tape warms up">rec</span>
                  : b.tapeMinutes < ({ "5m": 5, "15m": 15, "1h": 60 } as const)[b.horizon] && (
                    <span className="ml-1 text-txt-dim" title={`Only ${Math.floor(b.tapeMinutes)} min of tape so far`}>{Math.max(1, Math.floor(b.tapeMinutes))}m</span>
                  )}</span>
                <span className={cn("ds-num text-[12.5px] font-semibold", tone)}>
                  {r == null ? "…" : signedShare(r, deltaOf(b)?.meta?.capped)}
                </span>
              </div>
              <div className={cn("text-[11.5px] font-medium mt-0.5", r == null ? "text-txt-dim" : "text-txt-secondary")}>
                {r == null ? "Warming up" : sideOf(r) > 0 ? "Net buying" : sideOf(r) < 0 ? "Net selling" : "Balanced"}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
