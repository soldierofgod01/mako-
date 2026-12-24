"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTilt } from "@/lib/hooks/use-tilt";
import { useTour } from "@/lib/tour";
import { useQuery } from "@tanstack/react-query";
import { usePageReady } from "@/lib/boot";
import { useCommands } from "@/lib/commands";
import { usePlan } from "@/lib/billing/use-plan";
import { ProBadge, ProLock } from "@/components/billing/pro-lock";
import { useAppStore } from "@/stores/app-store";
import { CoinPicker, fmtPrice } from "@/components/bias/bias-module";
import { BarChart, Panel, Stat, TimeChart, type SeriesSpec } from "./charts";
import { PulsePanel } from "@/components/bias/pulse-panel";
import { CostBasisPanel } from "./cost-basis-panel";
import { VolPanel } from "@/components/bias/vol-panel";
import { KeyLevelsPanel } from "./key-levels-panel";
import { useVol } from "@/lib/vol/use-vol";
import type { CohortsResponse } from "@/lib/hooks/use-orderflow";
import { Button } from "@/components/ui/button";
import { Glide } from "@/components/ui/glide";
import { Segmented } from "@/components/ui/segmented";

// ════════════════════════════════════════════════════════════════
// Analytics — Velo-style per-coin dashboard, Hyperliquid data only.
// One idea per panel. Panels that depend on Mako's own history (OI,
// sharps vs donors) say how much history exists instead of faking it.
// ════════════════════════════════════════════════════════════════

interface Resp {
  coin: string;
  hourly: { t: number; c: number; v: number }[];
  funding: { t: number; apr: number }[];
  oi: { t: number; oiUsd: number }[];
  cohort: { t: number; divergence: number; relative: number | null }[];
  byHour: { hour: number; avg: number; n: number }[];
  byWeekday: { label: string; avg: number; n: number }[];
  sessions: Record<"asia" | "eu" | "us", { t: number; v: number }[]>;
  hours: { candles1h: number; days: number; oiSpanH: number };
}
interface Ctx {
  ctx: { markPx: number; oiUsd: number; fundingHourly: number; volume24hUsd: number; change24hPct: number; maxLeverage: number };
}

const RANGES = { "1W": 7, "1M": 30 } as const;

type ViewId = "overview" | "levels" | "pulse" | "vol" | "opt" | "basis";
export const VIEWS: { id: ViewId; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "levels", label: "Key levels" },
  { id: "pulse", label: "Market pulse" },
  { id: "vol", label: "Volatility" },
  { id: "opt", label: "Options" },
  { id: "basis", label: "Cost basis" },
];
type Range = keyof typeof RANGES;

const usd = (x: number) => {
  const a = Math.abs(x);
  const s = x < 0 ? "-" : "";
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(2)}b`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(a >= 1e8 ? 0 : 1)}m`;
  if (a >= 1e3) return `${s}$${(a / 1e3).toFixed(0)}k`;
  return `${s}$${a.toFixed(0)}`;
};
const pct = (d: number) => (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(d)}%`;
const fmtPct2 = pct(2);
const fmtPct1 = pct(1);
const fmtSigned = (v: number) => `${v > 0 ? "+" : ""}${Math.round(v)}`;

const C = { mint: "#33FFA3", blue: "#4C8DFF", violet: "#B26BFF", amber: "#F5B83D", cyan: "#2BD4D9", orange: "#F0643C", silver: "#E4E4E7", pos: "#1FB880", neg: "#EF4444" };

// Views already visited this page load: their draw-in animations play once, not on every tab switch.
// A view is marked when you leave it, so the first visit always animates in full.
const seenViews = new Set<string>();

export function AnalyticsModule() {
  const { biasCoin, setBiasCoin } = useAppStore();
  const [range, setRange] = useState<Range>("1W");
  const [savedView, setView] = useState<ViewId>("overview");
  // During the walkthrough Analytics shows Overview (the free view), whatever was last open.
  const touring = useTour((t) => t.open);
  const view: ViewId = touring ? "overview" : savedView;
  // Only Overview is free; the other views are Pro.
  const { pro } = usePlan();
  const viewLocked = !pro && view !== "overview";
  useEffect(() => {
    try {
      const v = localStorage.getItem("mako:analytics:view") as ViewId | null;
      if (v && VIEWS.some((x) => x.id === v)) setView(v);
    } catch { /* ignore */ }
  }, []);
  const pickView = (v: ViewId) => { setView(v); try { localStorage.setItem("mako:analytics:view", v); } catch { /* ignore */ } };
  useEffect(() => {
    try {
      const saved = localStorage.getItem("mako:bias:coin");
      if (saved && saved !== biasCoin) setBiasCoin(saved);
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sent from the search window ("btc options").
  useCommands("analytics", (c) => { if (VIEWS.some((v) => v.id === c.view)) pickView(c.view as ViewId); });

  const { data, isLoading, isError } = useQuery({
    queryKey: ["analytics", biasCoin],
    queryFn: async (): Promise<Resp> => {
      const r = await fetch(`/api/analytics?coin=${encodeURIComponent(biasCoin)}`);
      if (!r.ok) throw new Error("analytics");
      return r.json();
    },
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  usePageReady(!isLoading);
  const { data: ctxData } = useQuery({
    queryKey: ["analytics-ctx", biasCoin],
    queryFn: async (): Promise<Ctx> => {
      const r = await fetch(`/api/bias?coin=${encodeURIComponent(biasCoin)}`);
      if (!r.ok) throw new Error("ctx");
      return r.json();
    },
    refetchInterval: 30_000,
    refetchOnWindowFocus: false,
  });

  // "Now" section: same queries (and cache keys) the Terminal uses.
  const px = ctxData?.ctx.markPx ?? null;
  const vol = useVol(biasCoin, px, 3_600_000);
  const { data: cohorts } = useQuery({
    queryKey: ["bias-cohorts", biasCoin],
    queryFn: async (): Promise<CohortsResponse> => {
      const r = await fetch(`/api/cohorts?coin=${encodeURIComponent(biasCoin)}`);
      if (!r.ok) throw new Error("cohorts failed");
      return r.json();
    },
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });

  const S = useMemo(() => {
    if (!data) return null;
    const cut = sinceCut(data, range);
    // One colour system: price silver (as in Volatility's cone), volume blue, OI violet,
    // funding / divergence split green-red at zero, sessions three distinct hues.
    const price: SeriesSpec[] = [{ kind: "area", color: C.silver, fill: ["30", "02"], data: cut(data.hourly).map((x) => ({ t: x.t, v: x.c })) }];
    const volume: SeriesSpec[] = [{ kind: "histogram", color: C.blue, data: cut(data.hourly).map((x) => ({ t: x.t, v: x.v })) }];
    const funding: SeriesSpec[] = [{ kind: "baseline", color: C.pos, negColor: C.neg, data: cut(data.funding).map((x) => ({ t: x.t, v: x.apr })) }];
    const oi: SeriesSpec[] = [{ kind: "area", color: C.violet, data: cut(data.oi).map((x) => ({ t: x.t, v: x.oiUsd })) }];
    const cohort: SeriesSpec[] = [
      { kind: "baseline", color: C.pos, negColor: C.neg, data: cut(data.cohort).map((x) => ({ t: x.t, v: x.divergence })) },
      { kind: "line", color: C.violet, data: cut(data.cohort).filter((x) => x.relative != null).map((x) => ({ t: x.t, v: x.relative as number })) },
    ];
    const sessions: SeriesSpec[] = [
      { kind: "line", color: C.blue, data: data.sessions.us.map((x) => ({ t: x.t, v: x.v })) },
      { kind: "line", color: C.violet, data: data.sessions.eu.map((x) => ({ t: x.t, v: x.v })) },
      { kind: "line", color: C.amber, data: data.sessions.asia.map((x) => ({ t: x.t, v: x.v })) },
    ];
    return { price, volume, funding, oi, cohort, sessions };
  }, [data, range]);
  // Separate from the charts: the lines use the header's live funding and 24h volume (refreshed
  // every 30s), and the charts shouldn't rebuild for that.
  const liveApr = ctxData ? ctxData.ctx.fundingHourly * 24 * 365 * 100 : null;
  const liveVol24h = ctxData?.ctx.volume24hUsd ?? null;
  const reads = useMemo(
    () => (data ? overviewReads(data, sinceCut(data, range), biasCoin, range, liveApr, liveVol24h) : null),
    [data, range, biasCoin, liveApr, liveVol24h],
  );

  const ctx = ctxData?.ctx;
  const nowHour = new Date().getUTCHours();
  const today = (new Date().getUTCDay() + 6) % 7;
  useEffect(() => () => { seenViews.add(view); }, [view]);
  const oiSpan = data?.hours.oiSpanH ?? 0;
  const cohortN = data?.cohort.length ?? 0;

  const still = seenViews.has(view);
  const page = useRef<HTMLDivElement>(null);
  useTilt(page);
  return (
    <div ref={page} className="flex-1 overflow-y-auto bg-bg-base" data-mako-still={still ? "" : undefined}>
      {/* Header */}
      <div className="sticky top-0 z-20 bg-bg-base/95 backdrop-blur border-b border-border">
        <div className="h-14 px-4 flex items-center gap-4">
          <CoinPicker coin={biasCoin} onPick={setBiasCoin} />
          <div data-tour="analytics-views" className="relative isolate flex items-center gap-1">
            <Glide on={view} className="rounded-full bg-elevated-2" />
            {VIEWS.map((v) => (
              <Button key={v.id} glide={v.id} pill size="sm" on={view === v.id} onClick={() => pickView(v.id)} className="px-3! text-[13px]!">
                {v.label}
                {!pro && v.id !== "overview" && <ProBadge />}
              </Button>
            ))}
          </div>
          {view === "overview" && <Segmented size="sm" label="Chart range" value={range} onChange={setRange} options={(Object.keys(RANGES) as Range[]).map((r) => ({ v: r, label: r }))} />}
          <div className="ml-auto hidden xl:flex items-center gap-6">
            <Stat id={biasCoin} label="Price" value={ctx ? fmtPrice(ctx.markPx) : "—"} />
            <Stat id={biasCoin} label="24h" value={ctx ? fmtPct2(ctx.change24hPct) : "—"} tone={ctx ? (ctx.change24hPct >= 0 ? "pos" : "neg") : undefined} />
            <Stat id={biasCoin} label="Open interest" value={ctx ? usd(ctx.oiUsd) : "—"} />
            <Stat id={biasCoin} label="Funding APR" value={ctx ? fmtPct1(ctx.fundingHourly * 24 * 365 * 100) : "—"} />
            <Stat id={biasCoin} label="24h volume" value={ctx ? usd(ctx.volume24hUsd) : "—"} />
          </div>
        </div>
      </div>

      {view === "overview" && (
        <>
      <div className="px-3 pt-3">
        {isError ? (
          <div className="py-24 text-center text-[13px] text-txt-muted">Couldn&rsquo;t load analytics for {biasCoin}. Retrying…</div>
        ) : isLoading || !data || !S ? (
          <div className="grid gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-[300px] rounded-lg border border-border skeleton" />)}
          </div>
        ) : (
          <div className="grid gap-3 grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
            <Panel rise={0} title={`${biasCoin} Price`} read={reads?.price}>
              <TimeChart series={S.price} format={(v) => fmtPrice(v)} />
            </Panel>
            <Panel rise={1} read={reads?.oi} title={`${biasCoin} Open Interest`} note={oiSpan < RANGES[range] * 24 ? `Mako has tracked OI for ${oiSpan < 1 ? `${Math.round(oiSpan * 60)} min` : `${oiSpan.toFixed(1)} h`} (builds to 7 days)` : undefined}>
              <TimeChart series={S.oi} format={usd} empty="OI history is building — Hyperliquid has no OI history, so Mako records its own every 5 minutes." />
            </Panel>
            <Panel rise={2} title={`${biasCoin} Funding Rate (APR)`} read={reads?.funding} legend={[{ label: "Longs pay", color: C.pos }, { label: "Shorts pay", color: C.neg }]}>
              <TimeChart series={S.funding} format={fmtPct1} zeroLine />
            </Panel>
            <Panel rise={3} title={`${biasCoin} Volume`} note="Hourly, Hyperliquid" read={reads?.volume}>
              <TimeChart series={S.volume} format={usd} />
            </Panel>
            <Panel
              rise={4}
              title={`${biasCoin} Sharps vs Donors`}
              read={reads?.cohort}
              legend={[{ label: "Sharps longer", color: C.pos }, { label: "Sharps shorter", color: C.neg }, { label: "vs market", color: C.violet }]}
              note={cohortN < 20 ? `${cohortN} reads logged so far` : undefined}
            >
              <TimeChart series={S.cohort} format={fmtSigned} zeroLine empty="Logged every 15 minutes when tracked wallets hold this coin. Check back soon." />
            </Panel>
            <Panel rise={5} read={reads?.sessions} title={`${biasCoin} Cumulative Return by Session`} legend={[{ label: "US", color: C.blue }, { label: "Europe", color: C.violet }, { label: "Asia", color: C.amber }]} note="30d · UTC hours: Asia 0–8, EU 8–14, US 14–24">
              <TimeChart series={S.sessions} format={fmtPct1} zeroLine />
            </Panel>
            <Panel rise={6} className="xl:col-span-2" title={`${biasCoin} Average Return by Hour (UTC)`} note={`1h candles, last 30 days · current hour highlighted`} read={reads?.hour}>
              <BarChart data={data.byHour.map((h) => ({ label: String(h.hour).padStart(2, "0"), value: h.avg }))} format={fmtPct2} highlight={nowHour} xEvery={2} />
            </Panel>
            <Panel rise={7} title={`${biasCoin} Average Return by Day (UTC)`} note={`Daily candles, last ${data.hours.days} days · today highlighted`} read={reads?.day}>
              <BarChart data={data.byWeekday.map((d) => ({ label: d.label, value: d.avg }))} format={fmtPct1} highlight={today} />
            </Panel>
          </div>
        )}
      </div>
          <div className="px-3">
        <p className="px-1 pt-4 pb-6 text-[12px] text-txt-muted max-w-[900px] leading-[1.55]">
          Hyperliquid data only — no cross-exchange aggregation. Price, volume, funding and returns come straight from Hyperliquid. Open
          interest and sharps-vs-donors come from Mako&rsquo;s own recordings, so they start short and grow. Average returns are historical
          tendencies over a small sample, not forecasts.
        </p>
          </div>
        </>
      )}
      {view === "pulse" && <MaybeLocked locked={viewLocked} view={view}><PulsePanel vol={vol} coin={biasCoin} oiUsd={ctxData?.ctx.oiUsd ?? null} /></MaybeLocked>}
      {view === "vol" && <MaybeLocked locked={viewLocked} view={view}><VolPanel vol={vol} px={px} view="vol" /></MaybeLocked>}
      {view === "opt" && <MaybeLocked locked={viewLocked} view={view}><VolPanel vol={vol} px={px} view="pos" /></MaybeLocked>}
      {view !== "overview" && view !== "pulse" && view !== "vol" && view !== "opt" && (
        // Fill the space under the header so the views have no dead area at the bottom.
        <MaybeLocked locked={viewLocked} view={view} className="h-[calc(100%-57px)] min-h-[640px]">
          <div className="h-[calc(100%-57px)] min-h-[640px]">
            {view === "levels" && <KeyLevelsPanel coin={biasCoin} px={px} vol={vol} cohorts={cohorts && cohorts.coin === biasCoin ? cohorts : null} />}
            {view === "basis" && <CostBasisPanel coin={biasCoin} px={px} cohorts={cohorts && cohorts.coin === biasCoin ? cohorts : null} />}
          </div>
        </MaybeLocked>
      )}
    </div>
  );
}



// Pro views on a free account: the real view behind frosted glass.
const LOCK_LINES: Record<string, string> = {
  levels: "Gamma strikes, cost-basis and liquidation clusters and swings merged into one ranked list.",
  pulse: "Leverage, funding and positioning pressure for the market, with history.",
  vol: "Expected range, implied vs realised, term structure, skew and the full volatility surface, each with a plain read.",
  opt: "Call and put walls, today's priced range, gamma by strike and open interest by expiry, each with a plain read.",
  basis: "Where tracked traders entered, who's underwater and where clusters sit.",
};

function MaybeLocked({ locked, view, className, children }: { locked: boolean; view: ViewId; className?: string; children: React.ReactNode }) {
  if (!locked) return <>{children}</>;
  return (
    <ProLock sticky className={className} title={VIEWS.find((x) => x.id === view)?.label ?? "Analytics"} line={LOCK_LINES[view]}>
      {children}
    </ProLock>
  );
}

// ─── Overview read lines ────────────────────────────────────────

type OvData = {
  hourly: { t: number; c: number; v: number }[]; funding: { t: number; apr: number }[]; oi: { t: number; oiUsd: number }[];
  cohort: { t: number; divergence: number; relative: number | null }[];
  sessions: { us: { t: number; v: number }[]; eu: { t: number; v: number }[]; asia: { t: number; v: number }[] };
  byHour: { hour: number; avg: number }[]; byWeekday: { label: string; avg: number }[]; hours: { days: number };
};
const sgnPct = (v: number, d = 1) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}%`;
const shortPx = (v: number) => (v >= 10000 ? `${+(v / 1000).toFixed(1)}k` : fmtPrice(v));

/** Keeps the points inside the range. Anchored on the newest data point, so charts only rebuild when data or range change. */
function sinceCut(data: Pick<OvData, "hourly" | "funding">, range: Range) {
  const newest = Math.max(data.hourly[data.hourly.length - 1]?.t ?? 0, data.funding[data.funding.length - 1]?.t ?? 0);
  const since = newest - RANGES[range] * 86_400_000;
  return <T extends { t: number }>(a: T[]) => a.filter((x) => x.t >= since);
}

function overviewReads(data: OvData, cut: <T extends { t: number }>(a: T[]) => T[], coin: string, range: string, liveApr: number | null, liveVol24h: number | null) {
  const span = range === "1W" ? "this week" : "this month";
  const px = cut(data.hourly);
  const r: Record<string, string | null> = {};
  let pxChg: number | null = null;
  if (px.length > 2) {
    const a = px[0].c, z = px[px.length - 1].c;
    const lo = Math.min(...px.map((x) => x.c)), hi = Math.max(...px.map((x) => x.c));
    pxChg = (z / a - 1) * 100;
    const pos = hi > lo ? (z - lo) / (hi - lo) : 0.5;
    const where = pos < 0.25 ? "near the bottom of it" : pos > 0.75 ? "near the top of it" : "mid-range";
    r.price = `${coin} ${sgnPct(pxChg)} ${span}. Range ${shortPx(lo)}–${shortPx(hi)}; price is ${where}.`;
  }
  const oi = cut(data.oi);
  if (oi.length > 2 && pxChg != null) {
    const oc = (oi[oi.length - 1].oiUsd / oi[0].oiUsd - 1) * 100;
    const who = Math.abs(oc) < 1 ? "positioning roughly unchanged"
      : oc > 0 ? (pxChg >= 0 ? "new longs behind the move" : "new shorts pressing it")
        : (pxChg >= 0 ? "shorts covering, not fresh buying" : "longs closing out, not new shorts");
    r.oi = `OI ${sgnPct(oc)} while price ${pxChg >= 0 ? "rose" : "fell"} ${Math.abs(pxChg).toFixed(1)}%: ${who}.`;
  }
  const f = cut(data.funding);
  if (f.length > 2) {
    const settled = sgnPct(f[f.length - 1].apr), avg = f.reduce((s, x) => s + x.apr, 0) / f.length;
    const posShare = Math.round((f.filter((x) => x.apr > 0).length / f.length) * 100);
    // The chart ends on the last settled hour; "now" is the live rate, same as the header.
    const now = liveApr == null ? null : sgnPct(liveApr);
    const lead = now == null ? `${settled} APR last hour` : now === settled ? `${now} APR now` : `${now} APR now (last hour ${settled})`;
    r.funding = `${lead}, ${sgnPct(avg)} on average ${span}. Longs paid shorts ${posShare}% of the time.`;
  }
  if (px.length > 48) {
    // Same 24h figure as the header. 24 hourly candles include the unfinished hour, so they fall short of 24h.
    const last24 = liveVol24h ?? px.slice(-24).reduce((s, x) => s + x.v, 0);
    const days = px.length / 24, perDay = px.reduce((s, x) => s + x.v, 0) / days;
    const x = last24 / perDay;
    r.volume = `Last 24h ${usd(last24)}, ${x.toFixed(1)}× the daily average ${span}${x > 1.5 ? ": busy" : x < 0.7 ? ": quiet" : ""}.`;
  }
  const co = cut(data.cohort);
  if (co.length) {
    const last = co[co.length - 1];
    const d = last.divergence;
    const lean = Math.abs(d) < 10 ? "sharps and donors are positioned alike" : d > 0 ? "sharps are longer than donors" : "sharps are shorter than donors";
    const sn = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)}`;
    r.cohort = `Divergence ${sn(d)}: ${lean}${last.relative != null && Math.abs(last.relative) >= 10 ? ` (${sn(last.relative)} vs the market average)` : ""}.`;
  }
  const ses = (["us", "eu", "asia"] as const).map((k) => ({ k, v: data.sessions[k][data.sessions[k].length - 1]?.v })).filter((x) => x.v != null) as { k: string; v: number }[];
  if (ses.length === 3) {
    const name = { us: "US", eu: "Europe", asia: "Asia" } as Record<string, string>;
    const sorted = [...ses].sort((a, b) => a.v - b.v);
    const total = ses.reduce((s, x) => s + x.v, 0);
    const lead = total < 0 ? `most of the drop came in ${name[sorted[0].k]} hours` : `most of the gain came in ${name[sorted[2].k]} hours`;
    r.sessions = `Over 30 days: ${ses.map((x) => `${name[x.k]} ${sgnPct(x.v)}`).join(", ")}. ${lead[0].toUpperCase()}${lead.slice(1)}.`;
  }
  if (data.byHour.length) {
    const b = data.byHour.reduce((m, x) => (x.avg > m.avg ? x : m)), w = data.byHour.reduce((m, x) => (x.avg < m.avg ? x : m));
    r.hour = `Strongest hour ${String(b.hour).padStart(2, "0")}:00 UTC (${sgnPct(b.avg, 2)}), weakest ${String(w.hour).padStart(2, "0")}:00 (${sgnPct(w.avg, 2)}). About 30 samples each: a tendency, not a rule.`;
  }
  if (data.byWeekday.length) {
    const b = data.byWeekday.reduce((m, x) => (x.avg > m.avg ? x : m)), w = data.byWeekday.reduce((m, x) => (x.avg < m.avg ? x : m));
    r.day = `Best ${b.label} (${sgnPct(b.avg)}), worst ${w.label} (${sgnPct(w.avg)}). Only ~${Math.round(data.hours.days / 7)} days each, so mostly noise.`;
  }
  return r;
}
