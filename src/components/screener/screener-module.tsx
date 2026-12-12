"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePlan } from "@/lib/billing/use-plan";
import { ProBadge, ProLock } from "@/components/billing/pro-lock";
import { useQuery } from "@tanstack/react-query";
import { usePageReady } from "@/lib/boot";
import { ArrowDown, ArrowUp, Search, Star } from "lucide-react";
import { Rows, ChartScatter, Columns, Check, ArrowCounterClockwise } from "@phosphor-icons/react";
import { useAppStore } from "@/stores/app-store";
import { TokenIcon } from "@/components/scanner/token-icon";
import { PRESETS, sortRows, type PresetId, type ScreenerRow } from "@/lib/screener/build";
import type { MarketStance } from "@/lib/bias/scan";
import { cn } from "@/lib/utils";
import { UP, DN, UP_HEX, DN_HEX, usd, price, Dash, Pct, Lean, signed, fundingText, type FundUnit } from "./format";
import { PositioningMap } from "./positioning-map";

// ════════════════════════════════════════════════════════════════
// Screener — Orion-scale table: 14px values, 44px rows, wide columns,
// horizontal scroll with the Market column pinned. Two views:
//   Market      price path, price & OI change across timeframes,
//               volume, volatility, funding
//   Positioning sharps vs donors, vs-market, nearest liquidations
// Columns can be dragged to reorder and hidden; favourites, column
// order and funding unit persist in localStorage.
// ════════════════════════════════════════════════════════════════

interface Resp {
  rows: ScreenerRow[];
  historyMinutes: number;
  market: MarketStance;
  fetchedAt: number;
}

type View = "market" | "positioning";
type Layout = "table" | "map";
type Align = "left" | "right";
type Preset = PresetId | "favs";

interface Ctx { fund: FundUnit }
interface Col {
  id: string;
  label: string;
  title?: string;
  view: View | "both";
  align: Align;
  w: string; // min width
  sort?: keyof ScreenerRow;
  optional?: boolean;
  cell: (r: ScreenerRow, ctx: Ctx) => React.ReactNode;
}

function Spark({ pts }: { pts: number[] }) {
  if (pts.length < 3) return <span className="text-txt-dim text-[12px]">building…</span>;
  const W = 104, H = 30, pad = 2;
  const lo = Math.min(...pts), hi = Math.max(...pts);
  const span = hi - lo || hi * 0.001 || 1;
  const x = (i: number) => (i / (pts.length - 1)) * W;
  const y = (v: number) => pad + (1 - (v - lo) / span) * (H - pad * 2);
  const line = pts.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const up = pts[pts.length - 1] >= pts[0];
  const c = up ? UP_HEX : DN_HEX;
  const id = `g${up ? "u" : "d"}`;
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="inline-block align-middle">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={c} stopOpacity="0.22" />
          <stop offset="100%" stopColor={c} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line}L${W},${H}L0,${H}Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={c} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

const COLS: Col[] = [
  // 24h chart sits right after the coin so it fills the space before Price.
  {
    id: "spark", label: "24h chart", title: "Price over the last 24h (30-min steps)", view: "market", align: "left", w: "min-w-[136px]", optional: true,
    cell: (r) => <Spark pts={r.spark} />,
  },
  { id: "price", label: "Price", view: "both", align: "right", w: "min-w-[120px]", sort: "price", cell: (r) => <span className="text-txt-primary">{price(r.price)}</span> },
  { id: "chg15m", label: "15m", view: "market", align: "right", w: "min-w-[84px]", sort: "chg15m", optional: true, cell: (r) => <Pct v={r.chg15m} /> },
  { id: "chg1h", label: "1h", view: "market", align: "right", w: "min-w-[84px]", sort: "chg1h", optional: true, cell: (r) => <Pct v={r.chg1h} /> },
  { id: "chg4h", label: "4h", view: "market", align: "right", w: "min-w-[84px]", sort: "chg4h", optional: true, cell: (r) => <Pct v={r.chg4h} /> },
  { id: "chg24h", label: "24h", view: "both", align: "right", w: "min-w-[88px]", sort: "chg24h", cell: (r) => <Pct v={r.chg24h} /> },
  { id: "vol", label: "Volume 24h", view: "market", align: "right", w: "min-w-[130px]", sort: "volume24h", optional: true, cell: (r) => <span className="text-txt-primary">{usd(r.volume24h)}</span> },
  {
    id: "relvol", label: "Rel. vol", title: "24h volume ÷ its average over Mako's history", view: "market", align: "right", w: "min-w-[104px]", sort: "relVol", optional: true,
    cell: (r) => r.relVol == null ? <Dash /> : <span className={r.relVol >= 2 ? "text-warning" : "text-txt-secondary"}>{r.relVol.toFixed(2)}×</span>,
  },
  {
    id: "vol1h", label: "Volatility 1h", title: "Realised volatility: stdev of 5-min returns over the last hour, scaled to 1h", view: "market", align: "right", w: "min-w-[130px]", sort: "vol1h", optional: true,
    cell: (r) => r.vol1h == null ? <Dash /> : <span className="text-txt-primary">{r.vol1h.toFixed(2)}%</span>,
  },
  { id: "oi", label: "Open interest", view: "market", align: "right", w: "min-w-[136px]", sort: "oiUsd", optional: true, cell: (r) => <span className="text-txt-primary">{usd(r.oiUsd)}</span> },
  { id: "oi1h", label: "OI 1h", title: "Change in contracts (positions), not USD", view: "market", align: "right", w: "min-w-[84px]", sort: "oiChg1h", optional: true, cell: (r) => <Pct v={r.oiChg1h} /> },
  { id: "oi4h", label: "OI 4h", title: "Change in contracts (positions), not USD", view: "market", align: "right", w: "min-w-[84px]", sort: "oiChg4h", optional: true, cell: (r) => <Pct v={r.oiChg4h} /> },
  { id: "oi24h", label: "OI 24h", title: "Change in contracts (positions), not USD", view: "market", align: "right", w: "min-w-[88px]", sort: "oiChg24h", optional: true, cell: (r) => <Pct v={r.oiChg24h} /> },
  {
    id: "oivol", label: "OI / Vol", title: "Open interest ÷ 24h volume. High = positions held (sticky, squeeze fuel). Low = mostly churn.", view: "market", align: "right", w: "min-w-[104px]", sort: "oiVolRatio", optional: true,
    cell: (r) => r.oiVolRatio == null ? <Dash /> : <span className="text-txt-secondary">{r.oiVolRatio.toFixed(2)}</span>,
  },
  {
    id: "funding", label: "Funding", view: "both", align: "right", w: "min-w-[124px]", sort: "funding8h",
    cell: (r, { fund }) => (
      <span className={r.funding8h > 0.03 ? "text-warning" : r.funding8h < -0.01 ? "text-[#60A5FA]" : "text-txt-secondary"}>{fundingText(r, fund)}</span>
    ),
  },
  { id: "sharps", label: "Sharps", title: "Top profitable active HL wallets · net lean · wallet count", view: "positioning", align: "right", w: "min-w-[130px]", sort: "sharpsNet", cell: (r) => <Lean net={r.sharpsNet} n={r.sharpsN} /> },
  { id: "donors", label: "Donors", title: "Biggest active losers · net lean · wallet count", view: "positioning", align: "right", w: "min-w-[130px]", sort: "donorsNet", cell: (r) => <Lean net={r.donorsNet} n={r.donorsN} /> },
  { id: "div", label: "Divergence", title: "Sharps vs donors, −100…+100", view: "positioning", align: "right", w: "min-w-[120px]", sort: "divergence", cell: (r) => signed(r.divergence) },
  { id: "rel", label: "vs mkt", title: "Divergence minus the sharps' market-wide average", view: "positioning", align: "right", w: "min-w-[100px]", sort: "relative", cell: (r) => signed(r.relative) },
  {
    id: "liq", label: "Nearest liqs", title: "Closest tracked-wallet liquidation cluster within 25%", view: "positioning", align: "right", w: "min-w-[160px]", sort: "liqDistPct",
    cell: (r) => r.liqDistPct == null ? <Dash /> : (
      <span className="inline-flex items-baseline gap-2">
        <span className={r.liqSide === "long" ? "text-warning" : "text-[#60A5FA]"}>{r.liqDistPct > 0 ? "+" : ""}{r.liqDistPct.toFixed(1)}%</span>
        <span className="text-txt-muted text-[12px]">{usd(r.liqUsd ?? 0)}</span>
      </span>
    ),
  },
  {
    id: "pos", label: "Positioning", title: "Sharps vs donors + funding crowding, −100…+100", view: "positioning", align: "right", w: "min-w-[130px]", sort: "positioning",
    cell: (r) => <span className={cn("font-semibold", r.positioning >= 20 ? UP : r.positioning <= -20 ? DN : "text-txt-secondary")}>{r.positioning > 0 ? "+" : ""}{r.positioning}</span>,
  },
];
const DEFAULT_ORDER = COLS.map((c) => c.id);

// ─── localStorage helpers ───
function load<T>(k: string, fallback: T): T {
  try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}
function save(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } }

export function ScreenerModule() {
  const { setBiasCoin, setActiveModule } = useAppStore();
  const [view, setView] = useState<View>("market");
  const [preset, setPreset] = useState<Preset>("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: keyof ScreenerRow; dir: 1 | -1 }>({ key: "volume24h", dir: -1 });
  const [hidden, setHidden] = useState<string[]>([]);
  const [order, setOrder] = useState<string[]>(DEFAULT_ORDER);
  const [favs, setFavs] = useState<string[]>([]);
  const [fund, setFund] = useState<FundUnit>("8h");
  const [layout, setLayout] = useState<Layout>("table");
  const [drag, setDrag] = useState<{ from: string; over: string | null } | null>(null);

  useEffect(() => {
    setHidden(load<string[]>("mako:screener:hidden", []));
    const v = load<string>("mako:screener:view", "market");
    if (v === "market" || v === "positioning") setView(v);
    // v2 (12 Dec): the 24h chart moved before Price. Older saved orders keep their
    // arrangement, with the chart moved to the front once.
    let saved = load<string[] | null>("mako:screener:order:v2", null);
    if (!saved) {
      const v1 = load<string[] | null>("mako:screener:order", null);
      saved = v1 ? ["spark", ...v1.filter((id) => id !== "spark")] : DEFAULT_ORDER;
      save("mako:screener:order:v2", saved);
    }
    const o = saved.filter((id) => DEFAULT_ORDER.includes(id));
    setOrder([...o, ...DEFAULT_ORDER.filter((id) => !o.includes(id))]);
    setFavs(load<string[]>("mako:screener:favs", []));
    const f = load<string>("mako:screener:fund", "8h");
    if (f === "1h" || f === "8h" || f === "apr") setFund(f);
    const l = load<string>("mako:screener:layout", "table");
    if (l === "table" || l === "map") setLayout(l);
  }, []);

  const setHiddenSaved = (h: string[]) => { setHidden(h); save("mako:screener:hidden", h); };
  const setViewSaved = (v: View) => {
    setView(v);
    setSort(v === "positioning" ? { key: "positioning", dir: -1 } : { key: "volume24h", dir: -1 });
    save("mako:screener:view", v);
  };
  const setLayoutSaved = (l: Layout) => { setLayout(l); save("mako:screener:layout", l); };
  const showMap = view === "positioning" && layout === "map";
  // Positioning map is Pro (its trails API refuses free accounts too).
  const { pro } = usePlan();
  const mapLocked = showMap && !pro;
  const setFundSaved = (f: FundUnit) => { setFund(f); save("mako:screener:fund", f); };
  const toggleFav = (coin: string) => {
    setFavs((cur) => {
      const next = cur.includes(coin) ? cur.filter((c) => c !== coin) : [...cur, coin];
      save("mako:screener:favs", next);
      return next;
    });
  };
  const moveCol = (from: string, to: string) => {
    if (from === to) return;
    setOrder((cur) => {
      const next = cur.filter((id) => id !== from);
      next.splice(next.indexOf(to), 0, from);
      save("mako:screener:order:v2", next);
      return next;
    });
  };
  const resetCols = () => { setOrder(DEFAULT_ORDER); setHiddenSaved([]); save("mako:screener:order:v2", DEFAULT_ORDER); };

  const { data, isLoading, isError } = useQuery({
    queryKey: ["screener-v3"],
    queryFn: async (): Promise<Resp> => {
      const r = await fetch("/api/screener");
      if (r.ok) return r.json();
      // Server couldn't reach Hyperliquid (usually HL rate-limiting Vercel's
      // shared IPs). Fetch the market list from this browser and let the
      // server build the rest from it.
      const hl = await fetch("https://api.hyperliquid.xyz/info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "metaAndAssetCtxs" }),
      });
      if (!hl.ok) throw new Error("screener");
      const r2 = await fetch("/api/screener", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: await hl.text(),
      });
      if (!r2.ok) throw new Error("screener");
      return r2.json();
    },
    // A round without history (hist 0) refetches in 5s instead of 30s.
    refetchInterval: (q) => ((q.state.data as Resp | undefined)?.historyMinutes === 0 ? 5_000 : 30_000),
    refetchOnWindowFocus: false,
  });
  usePageReady(!isLoading);

  const byId = useMemo(() => new Map(COLS.map((c) => [c.id, c])), []);
  const cols = order.map((id) => byId.get(id)!).filter((c) => c && (c.view === "both" || c.view === view) && !hidden.includes(c.id));
  const total = data?.rows.length ?? 0;
  const rows = useMemo(() => {
    const s = q.trim().toUpperCase();
    const match = preset === "favs" ? (r: ScreenerRow) => favs.includes(r.coin) : (PRESETS.find((x) => x.id === preset) ?? PRESETS[0]).match;
    const filtered = (data?.rows ?? []).filter((r) => match(r) && (!s || r.symbol.includes(s) || r.coin.includes(s)));
    return sortRows(filtered, sort.key, sort.dir);
  }, [data, preset, q, sort, favs]);

  const choosePreset = (id: Preset) => {
    setPreset(id);
    const p = PRESETS.find((x) => x.id === id);
    // Presets without their own sort (All, Favourites) go back to the view's
    // default — otherwise e.g. Gainers' 24h-change sort sticks after you leave it.
    setSort(p?.sort ?? (view === "positioning" ? { key: "positioning", dir: -1 } : { key: "volume24h", dir: -1 }));
  };
  const clickSort = (key: keyof ScreenerRow | undefined, align: Align) => {
    if (!key) return;
    setSort((s) => (s.key === key ? { key, dir: (s.dir * -1) as 1 | -1 } : { key, dir: align === "left" ? 1 : -1 }));
  };
  const open = (coin: string) => { setBiasCoin(coin); setActiveModule("terminal"); };

  const hist = data?.historyMinutes ?? 0;
  // hist === 0 means the history call failed this round (it fills on the next
  // refresh), not that nothing is collected — so only explain a genuine build-up.
  const histNote = hist > 0 && hist < 24 * 60
    ? `Timeframe, OI-change and 24h-chart columns fill as Mako's own history builds · ${hist < 60 ? `${hist}m` : `${Math.floor(hist / 60)}h ${hist % 60}m`} of 24h collected`
    : null;
  const sortIcon = (k?: keyof ScreenerRow) =>
    k && sort.key === k ? (sort.dir === -1 ? <ArrowDown className="w-3.5 h-3.5 text-txt-primary" /> : <ArrowUp className="w-3.5 h-3.5 text-txt-primary" />) : null;

  return (
    <div className="flex-1 flex flex-col gap-2 overflow-hidden">
      {/* Header card: toolbar + presets (+ notes) */}
      <div className="ds-card-panel shrink-0 overflow-hidden">
      {/* Toolbar — title, views, search, funding unit, columns */}
      <div className="h-16 shrink-0 flex items-center gap-4 xl:gap-6 px-4 xl:px-6 border-b border-border">
        <span className="hidden lg:block text-[20px] font-semibold tracking-[-0.02em] text-txt-primary">Screener</span>
        <div className="flex items-center h-full gap-5">
          {(["market", "positioning"] as View[]).map((v) => (
            <button
              key={v}
              onClick={() => setViewSaved(v)}
              className={cn(
                "h-full text-[15px] font-medium capitalize border-b-2 -mb-px transition-colors",
                view === v ? "text-txt-primary border-txt-primary" : "text-txt-muted border-transparent hover:text-txt-primary"
              )}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2 xl:gap-3 min-w-0">
          <div className="flex items-center gap-2.5 h-10 px-3.5 rounded-lg border border-border-strong bg-panel w-[180px] xl:w-[280px] min-w-0 focus-within:border-txt-muted">
            <Search className="w-4 h-4 text-txt-muted shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search markets" className="flex-1 min-w-0 bg-transparent outline-none text-[14px] text-txt-primary placeholder:text-txt-muted" />
            <span className="ds-num text-[12.5px] text-txt-muted shrink-0">{rows.length}/{total}</span>
          </div>
          {/* The map has its own 1h/4h/24h window; two timeframe-looking toggles side by side confused. */}
          {!showMap && (
          <div className="flex items-center h-10 shrink-0 rounded-lg border border-border-strong p-1" title="Funding rate unit">
            {(["1h", "8h", "apr"] as FundUnit[]).map((u) => (
              <button
                key={u}
                onClick={() => setFundSaved(u)}
                className={cn("h-full px-3 rounded-md text-[13px] font-medium", fund === u ? "bg-elevated-2 text-sel" : "text-txt-muted hover:text-txt-primary")}
              >
                {u === "apr" ? "APR" : u}
              </button>
            ))}
          </div>
          )}
          {view === "positioning" && (
            <div className="flex items-center h-10 shrink-0 rounded-lg border border-border-strong p-1" title="Show as table or map">
              {([["table", "Table", Rows], ["map", "Map", ChartScatter]] as const).map(([l, label, Icon]) => (
                <button
                  key={l}
                  onClick={() => setLayoutSaved(l)}
                  className={cn("h-full px-3 rounded-md text-[13px] font-medium inline-flex items-center gap-1.5", layout === l ? "bg-elevated-2 text-sel" : "text-txt-muted hover:text-txt-primary")}
                >
                  <Icon size={15} />
                  {label}
                  {l === "map" && !pro && <ProBadge className="ml-0.5" />}
                </button>
              ))}
            </div>
          )}
          {!showMap && <ColumnPicker view={view} hidden={hidden} setHidden={setHiddenSaved} reset={resetCols} />}
        </div>
      </div>

      {/* Preset pills */}
      <div className={cn("h-14 shrink-0 flex items-center gap-2 px-6 overflow-x-auto", (histNote || (view === "positioning" && data?.market?.baseline != null)) && "border-b border-border")}>
        <PresetPill active={preset === "favs"} onClick={() => choosePreset("favs")} hint="Markets you've starred">
          <Star className={cn("w-3.5 h-3.5", preset === "favs" ? "fill-warning text-warning" : "")} />
          Favourites{favs.length ? <span className="text-txt-muted ds-num">{favs.length}</span> : null}
        </PresetPill>
        <span className="w-px h-5 bg-border mx-1 shrink-0" />
        {PRESETS.map((p) => (
          <PresetPill key={p.id} active={preset === p.id} onClick={() => choosePreset(p.id)} hint={p.hint}>{p.label}</PresetPill>
        ))}
      </div>

      {/* Map mode: the baseline (divergence scale) sat next to the map's avg positioning
          (positioning scale) and read as a contradiction — the map shows sharps share itself. */}
      {(histNote || (view === "positioning" && !showMap && data?.market?.baseline != null)) && (
        <div className="shrink-0 px-6 h-10 flex items-center gap-6 text-[13px] text-txt-muted">
          {view === "positioning" && !showMap && data?.market?.baseline != null && (
            <span>
              Market baseline <span className={cn("ds-num font-semibold", data.market.baseline <= -20 ? DN : data.market.baseline >= 20 ? UP : "text-txt-primary")}>{data.market.baseline > 0 ? "+" : ""}{data.market.baseline}</span>
              {" "}· sharps net short on {Math.round(data.market.sharpsShortShare * 100)}% of coins — read <span className="text-txt-secondary">vs mkt</span> for the coin-specific signal
            </span>
          )}
          {histNote && view === "market" && <span>{histNote}</span>}
        </div>
      )}
      </div>

      {mapLocked ? (
        <ProLock className="flex-1 flex flex-col rounded-xl" title="Positioning map" line="See every coin's price move against crowd positioning, with trails and Notable setups.">
          <PositioningMap
            locked
            rows={rows}
            favs={favs}
            fund={fund}
            loading={isLoading}
            error={isError}
            sharpsShortShare={data?.market?.sharpsShortShare ?? null}
            emptyText=""
            onOpen={() => {}}
          />
        </ProLock>
      ) : showMap ? (
        <PositioningMap
          rows={rows}
          favs={favs}
          fund={fund}
          loading={isLoading}
          error={isError}
          sharpsShortShare={data?.market?.sharpsShortShare ?? null}
          emptyText={preset === "favs" ? "No favourites yet — star a market to pin it here." : "Nothing matches this screen right now."}
          onOpen={open}
        />
      ) : (
      /* Table card */
      <div className="flex-1 overflow-auto ds-card-panel">
        <table className="min-w-full border-separate border-spacing-0 ds-num text-[14px]">
          <thead className="sticky top-0 z-20">
            <tr className="h-11">
              <th
                onClick={() => clickSort("coin", "left")}
                className="sticky left-0 z-30 bg-bg-base border-b border-border min-w-[172px] pl-6 pr-4 text-left text-[12px] font-semibold uppercase tracking-[0.05em] text-txt-muted select-none cursor-pointer hover:text-txt-primary"
              >
                <span className="inline-flex items-center gap-1.5">Market {sortIcon("coin")}</span>
              </th>
              {cols.map((c) => (
                <th
                  key={c.id}
                  draggable
                  onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setDrag({ from: c.id, over: null }); }}
                  onDragOver={(e) => { if (!drag) return; e.preventDefault(); if (drag.over !== c.id) setDrag({ ...drag, over: c.id }); }}
                  onDrop={(e) => { e.preventDefault(); if (drag) moveCol(drag.from, c.id); setDrag(null); }}
                  onDragEnd={() => setDrag(null)}
                  onClick={() => clickSort(c.sort, c.align)}
                  title={c.title ? `${c.title} · drag to reorder` : "Drag to reorder"}
                  className={cn(
                    "bg-bg-base border-b border-border px-4 text-[12px] font-semibold uppercase tracking-[0.05em] text-txt-muted select-none whitespace-nowrap",
                    c.w,
                    c.align === "right" ? "text-right" : "text-left",
                    c.sort ? "cursor-pointer hover:text-txt-primary" : "cursor-grab",
                    drag?.from === c.id && "opacity-40",
                    drag?.over === c.id && drag.from !== c.id && "shadow-[inset_2px_0_0_0_var(--color-accent)]"
                  )}
                >
                  <span className={cn("inline-flex items-center gap-1.5", c.align === "right" && "flex-row-reverse")}>
                    {c.id === "funding" ? `Funding ${fund === "apr" ? "APR" : fund}` : c.label}
                    {sortIcon(c.sort)}
                  </span>
                </th>
              ))}
              <th className="bg-bg-base border-b border-border w-full" />
            </tr>
          </thead>
          <tbody>
            {isError ? (
              <tr><td colSpan={cols.length + 2} className="py-20 text-center text-txt-muted">Couldn&rsquo;t load markets. Retrying…</td></tr>
            ) : isLoading ? (
              Array.from({ length: 14 }).map((_, i) => (
                <tr key={i} className="h-11"><td colSpan={cols.length + 2} className="px-6 border-b border-border"><div className="h-3.5 w-full skeleton" /></td></tr>
              ))
            ) : rows.length === 0 ? (
              <tr><td colSpan={cols.length + 2} className="py-20 text-center text-txt-muted">
                {preset === "favs" ? "No favourites yet — star a market to pin it here." : "Nothing matches this screen right now."}
              </td></tr>
            ) : (
              rows.map((r) => {
                const fav = favs.includes(r.coin);
                return (
                  <tr key={r.coin} onClick={() => open(r.coin)} className="group h-11 cursor-pointer">
                    <td className="sticky left-0 z-10 bg-bg-base group-hover:bg-panel border-b border-border pl-3 pr-4 whitespace-nowrap">
                      <span className="flex items-center gap-2.5">
                        <button
                          onClick={(e) => { e.stopPropagation(); toggleFav(r.coin); }}
                          title={fav ? "Remove from favourites" : "Add to favourites"}
                          className="w-7 h-7 -mr-0.5 flex items-center justify-center rounded hover:bg-elevated"
                        >
                          <Star className={cn("w-4 h-4", fav ? "fill-warning text-warning" : "text-txt-dim group-hover:text-txt-muted")} />
                        </button>
                        <TokenIcon symbol={r.coin} size={22} />
                        <span className="text-[14.5px] font-semibold text-txt-primary">{r.coin}</span>
                      </span>
                    </td>
                    {cols.map((c) => (
                      <td key={c.id} className={cn("px-4 border-b border-border whitespace-nowrap group-hover:bg-panel", c.align === "right" ? "text-right" : "text-left")}>
                        {c.cell(r, { fund })}
                      </td>
                    ))}
                    <td className="border-b border-border group-hover:bg-panel" />
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        <p className="px-6 py-5 text-[13px] text-txt-muted max-w-[960px] leading-[1.6]">
          Hyperliquid perps with $500K+ daily volume. OI change is measured in contracts (positions), not USD, so price moves don&rsquo;t distort it.
          Positioning uses tracked wallets, not the whole market. Drag column headers to reorder. Click any market to open it in the Terminal.
        </p>
      </div>
      )}
    </div>
  );
}

function PresetPill({ active, onClick, hint, children }: { active: boolean; onClick: () => void; hint: string; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={hint}
      className={cn(
        "h-9 px-4 rounded-full text-[13.5px] font-medium whitespace-nowrap inline-flex items-center gap-1.5 border transition-colors shrink-0",
        active ? "bg-elevated-2 border-border-strong text-sel" : "border-transparent text-txt-muted hover:text-txt-primary hover:bg-panel"
      )}
    >
      {children}
    </button>
  );
}

function ColumnPicker({ view, hidden, setHidden, reset }: { view: View; hidden: string[]; setHidden: (h: string[]) => void; reset: () => void }) {
  // Rendered in a portal, pinned under the button: the header card clips its
  // overflow, which cut the menu off and let the table header show over it.
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const open = at !== null;
  const toggle = () => {
    if (open) { setAt(null); return; }
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setAt({ top: r.bottom + 8, right: window.innerWidth - r.right });
  };
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setAt(null);
    };
    const shut = () => setAt(null);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAt(null); };
    document.addEventListener("mousedown", close);
    window.addEventListener("resize", shut);
    window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); window.removeEventListener("resize", shut); window.removeEventListener("keydown", esc); };
  }, [open]);
  const optional = COLS.filter((c) => c.optional && (c.view === view || c.view === "both"));
  return (
    <div className="relative">
      <button ref={btnRef} onClick={toggle} title="Columns" className={cn("h-10 w-10 rounded-lg border border-border-strong flex items-center justify-center", open ? "bg-elevated text-txt-primary" : "text-txt-muted hover:text-txt-primary")}>
        <Columns size={18} />
      </button>
      {at && createPortal(
        <div ref={menuRef} style={{ top: at.top, right: at.right }} className="fixed z-[100] w-[248px] max-h-[calc(100vh-24px)] overflow-y-auto rounded-[14px] border border-white/[0.12] bg-popover shadow-2xl p-2">
          <div className="px-2.5 pt-1.5 pb-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-[#8E8E96]">Columns</div>
          {optional.length === 0 && <p className="px-2.5 py-2 text-[13.5px] text-[#8E8E96]">No optional columns in this view.</p>}
          {optional.map((c) => {
            const isOn = !hidden.includes(c.id);
            return (
              <button
                key={c.id}
                onClick={() => setHidden(isOn ? [...hidden, c.id] : hidden.filter((h) => h !== c.id))}
                className="group w-full h-9 px-2.5 rounded-lg flex items-center gap-3 text-left text-[14px] text-[#D4D4D8] hover:text-white hover:bg-[#131318] transition-colors"
              >
                <span className={cn("w-[18px] h-[18px] rounded-[5px] border flex items-center justify-center transition-colors", isOn ? "bg-white border-white" : "border-white/[0.18] group-hover:border-white/[0.3]")}>
                  {isOn && <Check size={12} weight="bold" className="text-[#0B0B0E]" />}
                </span>
                {c.label}
              </button>
            );
          })}
          <div className="border-t border-white/[0.06] mt-1.5 pt-1.5">
            <button onClick={reset} className="group w-full h-9 px-2.5 rounded-lg flex items-center gap-3 text-left text-[14px] text-[#D4D4D8] hover:text-white hover:bg-[#131318] transition-colors">
              <span className="w-[18px] flex justify-center text-[#8E8E96] group-hover:text-[#D4D4D8]"><ArrowCounterClockwise size={16} /></span>
              Reset order and columns
            </button>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
