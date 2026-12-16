"use client";
import { fmtUsd } from "@/lib/bias/engine";
import type { VolState } from "@/lib/vol/use-vol";
import { cn } from "@/lib/utils";
import { Panel, TimeChart, type SeriesSpec } from "@/components/analytics/charts";
import { useState } from "react";
import { niceScale, useSize, XYChart } from "@/components/analytics/mini-chart";
import { Surface3D, SurfaceHeatmap, SurfaceToggle, surfaceRead } from "@/components/bias/vol-surface";
import { ExpectedCone, coneSigma, fmtPx, type ConeNode } from "@/components/bias/vol-cone";
import { OptionsLevelsCard } from "@/components/bias/vol-levels";
import { CenterBar, DistanceTrack, RangeMeter, ShareBar, SplitBar, WindowBars } from "@/components/bias/vol-tile-viz";

// ════════════════════════════════════════════════════════════════
// Volatility tab — implied vs realised vol, skew, term structure and what
// the options market's Greeks add up to (dealer gamma, flip, max pain).
// Every number gets one plain-English line: interpretation, not a chain.
// ════════════════════════════════════════════════════════════════

const usd = (x: number) => fmtUsd(x).replace("+", "");
const pts = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(1)}`;
/** Strikes without trailing zeros (78, 1.35, 64,000). */
const fmtStrike = (k: number) => (k >= 1000 ? k.toLocaleString("en-US", { maximumFractionDigits: 0 }) : String(+k.toPrecision(6)));
/** Short strike label: 45.5k above 10k; full below (1,450 / 78 / 1.35) so neighbours never round to the same label. */
const shortK = (k: number) => (k >= 10000 ? `${+(k / 1000).toFixed(1)}k` : fmtStrike(k));
const fmtExp = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Value colour only where it has a side: skew (orange = puts bid, cyan = calls bid). */
type Tone = "puts" | "calls" | undefined;
/** "+1.2% from price", or "at price" when it would round to ±0.0%. */
const fromPrice = (d: number) => (Math.abs(d) < 0.05 ? "at price" : `${d > 0 ? "+" : ""}${d.toFixed(1)}% from price`);

export function VolPanel({ vol, px }: { vol: VolState; px: number | null }) {
  const s = vol.surface;
  const spot = px ?? s?.spot ?? null;
  const iv = vol.dvolNow ?? s?.atm30 ?? null;
  const ivLabel = vol.dvolNow != null ? "DVOL" : "ATM IV · 30d";
  const rv30 = vol.rv?.d30 ?? null;
  // Two views (Dec 2026, the page had grown to ~3 screens): how much movement is priced
  // (Volatility) vs where the options sit (Positioning). Coins without options: Volatility only.
  const hasPos = vol.coverage !== "none";
  const [viewPick, setViewPick] = useState<"vol" | "pos">(() => {
    try { return localStorage.getItem("mako:vol:view") === "pos" ? "pos" : "vol"; } catch { return "vol"; }
  });
  const view = hasPos ? viewPick : "vol";
  const setView = (v: "vol" | "pos") => { setViewPick(v); try { localStorage.setItem("mako:vol:view", v); } catch { /* ignore */ } };

  if (vol.loading && !s && !vol.rv) {
    return <div className="p-4 grid grid-cols-4 gap-2">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-[72px] skeleton" />)}</div>;
  }

  const tiles: { label: string; value: string; sub?: string; read: string; tone?: Tone; viz?: React.ReactNode; pos?: boolean }[] = [];

  // Implied
  if (iv != null) {
    // Past-year context (BTC/ETH). Percentile, not rank: one spike stretches the range and makes rank look "mid".
    const r = vol.dvolNow != null ? vol.ivRank : null;
    // "High/low for the year" — deliberately not "expensive/cheap", which the IV − RV tile uses for implied vs realised.
    const pctRead = !r ? "" : r.pct >= 80 ? ` Higher than ${Math.round(r.pct)}% of days this year: the market is braced for movement.`
      : r.pct <= 20 ? ` Lower than ${Math.round(100 - r.pct)}% of days this year: no big move priced.`
        : ` Mid-range for the year.`;
    tiles.push({
      label: ivLabel,
      value: iv.toFixed(1),
      sub: r ? `${ordinal(Math.round(r.pct))} percentile · 1y` : vol.dvolNow != null ? "Deribit 30-day implied vol index" : "Interpolated from the chain",
      viz: r ? <RangeMeter at={r.rank} lo={r.lo.toFixed(0)} hi={r.hi.toFixed(0)} /> : undefined,
      read: `Options price a ~${(iv / Math.sqrt(365)).toFixed(1)}% daily move (1σ).${pctRead}`,
    });
  }
  // Realised
  if (vol.rv) {
    tiles.push({
      label: "Realised vol",
      value: rv30 != null ? rv30.toFixed(1) : "—",
      sub: "30d, annualised",
      viz: <WindowBars items={[{ label: "24h", v: vol.rv.d1 ?? null }, { label: "7d", v: vol.rv.d7 ?? null }, { label: "30d", v: rv30 }]} mark={iv != null ? { label: ivLabel, v: iv } : null} />,
      read: realisedRead(vol.rv.d1, vol.rv.d7, rv30) ?? (
          "Hyperliquid 1h candles, annualised."),
    });
  }
  // IV − RV
  if (iv != null && rv30 != null) {
    const sp = iv - rv30;
    tiles.push({
      label: "IV − RV",
      value: pts(sp),
      sub: `${ivLabel} vs 30d realised`,
      viz: <CenterBar v={sp} span={30} neg="#4C8DFF" pos="#B26BFF" negLabel="realised" posLabel="implied" />,
      read: sp > 5 ? "Options are pricing in more movement than price is delivering." : sp < -5 ? "Price is moving more than options are pricing in." : "Options are pricing roughly what price is delivering.",
    });
  }
  if (s) {
    if (s.skew25 != null) {
      tiles.push({
        label: "25Δ skew · 30d",
        value: pts(s.skew25),
        sub: "Call IV − put IV, vol points",
        viz: <CenterBar v={s.skew25} span={20} neg="#F0643C" pos="#2BD4D9" negLabel="puts bid" posLabel="calls bid" />,
        tone: s.skew25 < -3 ? "puts" : s.skew25 > 3 ? "calls" : undefined,
        read: s.skew25 < -3 ? "Puts bid over calls — the market is paying for downside protection." : s.skew25 > 3 ? "Calls bid over puts — demand for upside." : "Balanced — no strong hedging lean either way.",
      });
    }
    if (s.putCallOi != null) {
      tiles.push({
        label: "Put / call OI",
        value: s.putCallOi.toFixed(2),
        sub: `${usd(s.totalOi * (spot ?? s.spot))} open interest`,
        viz: <SplitBar puts={s.putCallOi} calls={1} />,
        pos: true,
        read: s.putCallOi > 1.1 ? "More puts than calls open — positioned defensively." : s.putCallOi < 0.7 ? "Call-heavy — positioned for upside." : "Roughly balanced positioning.",
      });
    }
    // Open interest settling at the next Friday (weekly) expiry.
    if (s.weeklyPain && spot) {
      const e = s.term.find((p) => p.expiry === s.weeklyPain!.expiry);
      if (e && s.totalOi > 0) {
        const share = (e.oi / s.totalOi) * 100;
        tiles.push({
          label: `Expiring · ${fmtExp(e.expiry)}`,
          value: usd(e.oi * spot),
          sub: `${share.toFixed(0)}% of all open interest`,
          viz: <ShareBar share={share} label={fmtExp(e.expiry)} />,
          read: share >= 15 ? "A big expiry: hedges roll off at 08:00 UTC, so moves can loosen after it." : "A routine expiry: most open interest sits further out.",
          pos: true,
        });
      }
    }
    // Dealer long/short gamma is NOT shown: tested Nov 2026, the usual "customers buy puts,
    // sell calls" assumption was ~50/50 on Deribit and backwards on near-dated flow. Only the
    // unsigned concentration (straight from open interest) is shown until tape-based
    // positioning exists.
    if (spot) {
      const near = s.gex.filter((g) => Math.abs(g.strike - spot) / spot <= 0.1).sort((a, b) => b.abs - a.abs);
      const top = near[0];
      if (top) {
        const dist = ((top.strike - spot) / spot) * 100;
        tiles.push({
          label: "Gamma concentration",
          value: fmtStrike(top.strike),
          sub: `${usd(top.abs)} per 1% · ${fromPrice(dist)}`,
          viz: <DistanceTrack pct={dist} color="#2BD4D9" />,
          read: "Strike with the most option gamma near price — where hedging flows are heaviest.",
          pos: true,
        });
      }
    }
    // Next Friday (weekly) expiry, same as the Options levels card and chart; the nearest daily's max pain was noise.
    const pain = s.weeklyPain ?? s.maxPain;
    if (pain && spot) {
      const dist = ((pain.strike - spot) / spot) * 100;
      tiles.push({
        label: `Max pain · ${fmtExp(pain.expiry)}`,
        value: fmtStrike(pain.strike),
        sub: fromPrice(dist),
        viz: <DistanceTrack pct={dist} />,
        read: "Strike where most options expire worthless. Pull matters most in the final day.",
        pos: true,
      });
    }
  }

  return (
    <div className="px-3 pt-3">
      <div className="flex items-center gap-3">
        <CoverageLine vol={vol} />
        {hasPos && <ViewToggle view={view} setView={setView} />}
      </div>
      {/* Compact stat strip — value + one read line, no stretched boxes. */}
      <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {tiles.filter((t) => (view === "pos") === !!t.pos).map((t, i) => (
          <div key={t.label} className="rounded-lg border border-border bg-tile px-4 py-3 flex flex-col mako-rise" style={{ animationDelay: `${i * 50}ms` }}>
            <div className="text-[12px] text-txt-muted truncate">{t.label}</div>
            <div className="mt-0.5 flex items-baseline gap-2 min-w-0">
              <span className={cn("ds-num text-[16px] font-semibold whitespace-nowrap", t.tone === "puts" ? "text-[#F0643C]" : t.tone === "calls" ? "text-[#2BD4D9]" : "text-txt-primary")}>
                {t.value}
              </span>
              {t.sub && <span className="ds-num text-[12px] text-txt-muted truncate">{t.sub}</span>}
            </div>
            {t.viz && <div className="mt-2.5 min-h-[26px] flex flex-col justify-center">{t.viz}</div>}
            <p className="text-[12.5px] text-[#C2C2C8] leading-[1.45] mt-1.5">{t.read}</p>
          </div>
        ))}
      </div>
      <VolCharts vol={vol} spot={spot} view={view} />
      <p className="px-1 pt-4 pb-6 text-[11.5px] text-txt-muted max-w-[900px] leading-[1.55]">
        Implied vol and the chain come from Deribit; realised vol from Hyperliquid 1h candles, annualised. Gamma is from open interest,
        calls and puts combined — which side dealers hold isn&rsquo;t public, so no direction is shown. Descriptive, not a trade call.
      </p>
    </div>
  );
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

/** Realised read leads with the last week vs 30d (24h alone hid a half-pace week). */
function realisedRead(d1: number | null | undefined, d7: number | null | undefined, rv30: number | null): string | null {
  if (d7 == null || rv30 == null || rv30 <= 0) return null;
  const r = d7 / rv30;
  let t = r < 0.75
    ? `Last week moved at ${r < 0.6 ? "about half" : "well under"} its 30-day pace — compressed.`
    : r > 1.25 ? "Last week ran hot versus its 30-day pace — expansion." : "Moving at its usual 30-day pace.";
  if (d1 != null) {
    const r1 = d1 / rv30;
    if (r < 0.75 && r1 >= 0.9) t += " The last 24h is waking up.";
    else if (r > 1.25 && r1 <= 0.75) t += " The last 24h has calmed.";
  }
  return t;
}

// ─── Charts (Analytics) ─────────────────────────────────────────

const IV_C = "#B26BFF", RV_C = "#4C8DFF", CALL_C = "#2BD4D9", PUT_C = "#F0643C";

function VolCharts({ vol, spot, view }: { vol: VolState; spot: number | null; view: "vol" | "pos" }) {
  const s = vol.surface;
  const ivSeries = vol.dvol && vol.dvol.length > 2 ? vol.dvol.filter((p) => p.t >= vol.dvol![vol.dvol!.length - 1].t - 30 * 86_400_000) : null;
  const rvSeries = vol.rvSeries && vol.rvSeries.length > 2 ? vol.rvSeries : null;
  const ivrv: SeriesSpec[] = [];
  // Values ride in the legend; axis tags sat on top of the tick labels.
  if (ivSeries) ivrv.push({ kind: "line", color: IV_C, data: ivSeries, lastValue: false });
  if (rvSeries) ivrv.push({ kind: "line", color: RV_C, data: rvSeries, lastValue: false });
  const ivLast = ivSeries?.[ivSeries.length - 1]?.v ?? null, ivFirst = ivSeries?.[0]?.v ?? null;
  const rvLast = rvSeries?.[rvSeries.length - 1]?.v ?? null;
  const rvFirst = rvSeries?.[0]?.v ?? null;
  const ivrvRead = ivRvRead(ivLast, ivFirst, rvLast, vol.dvolNow != null ? "DVOL" : "Implied")
    ?? (rvLast != null ? `Realised ${rvLast.toFixed(0)}${rvFirst != null && Math.abs(rvLast - rvFirst) >= 5 ? `, ${rvLast > rvFirst ? "up" : "down"} ${Math.abs(rvLast - rvFirst).toFixed(0)} pts in 30 days` : ""}. No implied vol index for ${vol.coin}, so there's nothing to compare it with.` : null);
  // Sub-2-day expiries are dropped: their ATM IV is noisy and squashed the curve.
  const term = s?.term.filter((p) => p.days >= 2 && p.days <= 200) ?? [];
  const grid = s?.grid.filter((r) => r.days <= 400) ?? [];
  const [pick, setPick] = useState<number | null>(null);
  const [peek, setPeek] = useState<number | null>(null); // hover preview; click pins (pick)
  const [mode, setMode] = useState<"heat" | "3d">("heat");
  // Top Smile panel always shows the ~30d expiry; the surface tile has its own smile that follows clicks.
  const smile = s?.smile;
  const defaultRow = grid.find((r) => r.expiry === smile?.expiry) ?? null; // expiry nearest 30d
  const pinned = grid.find((r) => r.expiry === pick) ?? defaultRow;
  const isCustom = pinned != null && defaultRow != null && pinned.expiry !== defaultRow.expiry;
  // Clicking the pinned expiry again unpins it (back to the default).
  const togglePick = (e: number) => setPick((p) => (p === e ? null : e));
  const sel = grid.find((r) => r.expiry === peek) ?? pinned;
  // Skew by expiry: 25Δ call IV − 25Δ put IV per expiry (≥2d, same window as Term Structure).
  const skewRows = grid.filter((r) => r.days >= 2 && r.days <= 200 && r.iv[1] != null && r.iv[5] != null);
  const skewPts = skewRows.map((r) => ({ x: r.days, y: r.iv[5]! - r.iv[1]! }));
  const skewMean = skewPts.length ? skewPts.reduce((a, p) => a + p.y, 0) / skewPts.length : 0;
  const fmtK = shortK;
  const coin = vol.coin;
  const cards: React.ReactNode[] = [];

  // Expected range cone: options-implied where there's a chain, else 30d realised (every coin).
  // "Now" = when the chain was fetched (the grid's days are measured from it), else the latest candle.
  const now = vol.updatedAt ?? vol.price?.[vol.price.length - 1]?.t ?? 0;
  let cone: { nodes: ConeNode[]; source: "options" | "realised" } | null = null;
  {
    const opt = grid.filter((r) => r.days >= 0.5 && r.iv[3] != null);
    const within = opt.filter((r) => r.days <= 110);
    const use = within.length >= 2 ? within : opt.slice(0, Math.min(opt.length, 4));
    if (use.length >= 2) cone = { source: "options", nodes: use.map((r) => ({ days: r.days, expiry: r.expiry, sigma: r.iv[3]! / 100, label: fmtExp(r.expiry) })) };
    else if (vol.rv?.d30) cone = { source: "realised", nodes: [[1, "1d"], [7, "1w"], [30, "30d"], [90, "90d"]].map(([d, l]) => ({ days: d as number, expiry: now + (d as number) * 86_400_000, sigma: vol.rv!.d30! / 100, label: l as string })) };
  }
  if (cone && spot && vol.price && vol.price.length > 10) {
    const n30 = cone.nodes.reduce((b, n) => (Math.abs(n.days - 30) < Math.abs(b.days - 30) ? n : b), cone.nodes[0]);
    const last = cone.nodes[cone.nodes.length - 1];
    const rng = (n: ConeNode) => { const s2 = coneSigma(cone!.nodes, n.days); return { lo: fmtPx(spot * Math.exp(-s2)), hi: fmtPx(spot * Math.exp(s2)), pct: (s2 * 100).toFixed(1) }; };
    const a = rng(n30), b = rng(last);
    const read = cone.source === "options"
      ? `Options price ${coin} between ${a.lo} and ${a.hi} by ${n30.label} (±${a.pct}%)${last !== n30 ? `, and ${b.lo}–${b.hi} by ${last.label}` : ""}. That's 1σ: about a 68% chance of finishing inside.`
      : `At its 30-day realised pace, 1σ by 30 days is ±${a.pct}% (${a.lo}–${a.hi}). ${coin} has no options, so this is past movement, not a market price.`;
    cards.push(
      <Panel key="cone" className="xl:col-span-6" title={`${coin} Expected Range`} height={300} read={read}
        legend={[{ label: "Price", color: "#E4E4E7" }, { label: cone.source === "options" ? "±1σ priced by options" : "±1σ at 30d realised vol", color: "#B26BFF" }]}
        note={cone.source === "options" ? "Last 30 days · then each expiry's ATM IV" : "Last 30 days · then realised vol projected"}>
        <ExpectedCone price={vol.price} spot={spot} nodes={cone.nodes} now={now} source={cone.source} />
      </Panel>,
    );
  }
  // Options levels: walls, max pain, ±1σ ranges — same numbers as the Terminal chart indicator.
  if (spot && vol.coverage !== "none") cards.push(<OptionsLevelsCard key="levels" vol={vol} spot={spot} />);
  if (ivrv.length > 0) cards.push(
    <Panel key="ivrv" className={term.length >= 3 || skewPts.length >= 3 ? "xl:col-span-2" : "xl:col-span-6"} title={ivSeries ? `${coin} Implied vs Realised Vol` : `${coin} Realised Vol`}
      legend={[...(ivSeries ? [{ label: `${vol.dvolNow != null ? "DVOL (implied)" : "Implied"}${ivLast != null ? ` ${ivLast.toFixed(1)}` : ""}`, color: IV_C }] : []), { label: `Realised 30d${rvLast != null ? ` ${rvLast.toFixed(1)}` : ""}`, color: RV_C }]}
      note="Last 30 days · annualised %" read={ivrvRead}>
      <TimeChart series={ivrv} format={(v) => v.toFixed(0)} />
    </Panel>,
  );
  if (term.length >= 3) cards.push(
    <Panel key="term" className="xl:col-span-2" title={`${coin} Term Structure`} legend={[{ label: "ATM implied vol", color: IV_C }]} note="By expiry · expiries ≥2d" read={termRead(term)}>
      <XYChart
        series={[{ label: "ATM IV", color: IV_C, area: true, pts: term.map((p) => ({ x: p.days, y: p.atmIv })) }]}
        xFormat={(d) => expAt(term, d)} yFormat={(v) => v.toFixed(0)} xLabel="Expiry"
        xScale="sqrt" xTicks={term.map((p) => ({ x: p.days, label: fmtExp(p.expiry) }))} minYSpan={8}
      />
    </Panel>,
  );
  if (skewPts.length >= 3) cards.push(
    <Panel key="skew" className="xl:col-span-2" title={`${coin} Skew by Expiry`} legend={[{ label: "25Δ call IV − put IV", color: skewMean < 0 ? PUT_C : CALL_C }]} note="Below 0 = puts bid · above 0 = calls bid" read={skewRead(skewRows)}>
      <XYChart
        series={[{ label: "Skew", color: skewMean < 0 ? PUT_C : CALL_C, area: true, pts: skewPts }]}
        xFormat={(d) => expAt(skewRows, d)} yFormat={(v) => (v === 0 ? "0" : `${v > 0 ? "+" : "−"}${Math.abs(v).toFixed(0)}`)} xLabel="Expiry"
        xScale="sqrt" xTicks={skewRows.map((r) => ({ x: r.days, label: fmtExp(r.expiry) }))} minYSpan={8}
        // Zero line only when skew actually crosses or nears it; forcing it squashed the curve.
        hlines={skewPts.some((p) => Math.abs(p.y) < 3) || (skewPts.some((p) => p.y > 0) && skewPts.some((p) => p.y < 0)) ? [{ y: 0 }] : []}
      />
    </Panel>,
  );
  if (s && spot) cards.push(
    <Panel key="gex" className="xl:col-span-3" title={`${coin} Gamma by Strike`} legend={[{ label: "Calls", color: CALL_C }, { label: "Puts", color: PUT_C }]} note="±10% of price · $ per 1% move · from open interest" read={gexRead(s.gex, spot)}>
      <GexBars vol={vol} spot={spot} />
    </Panel>,
  );
  if (grid.length >= 3) cards.push(
    <Panel key="surface" title={`${coin} Volatility Surface`} height={440} className="xl:col-span-6"
      action={<SurfaceToggle mode={mode} setMode={setMode} />}
      note={`IV % by expiry × delta · ${surfaceRead(grid) ?? ""} · hover to preview its smile, click to pin`}>
      <div className="flex h-full gap-4">
        <div className="flex-1 min-w-0">
          {mode === "heat"
            ? <SurfaceHeatmap grid={grid} selected={pinned?.expiry ?? null} onSelect={togglePick} onPeek={setPeek} />
            : <Surface3D grid={grid} selected={pinned?.expiry ?? null} onSelect={togglePick} onPeek={setPeek} />}
        </div>
        {sel && sel.smile.length >= 4 && (
          <div className="hidden lg:flex w-[30%] min-w-[260px] flex-col border-l border-border pl-3">
            <div className="flex items-center gap-2 px-1 pt-0.5 min-h-[24px]">
              <span className="text-[12.5px] font-semibold text-txt-primary whitespace-nowrap">Smile · {fmtExp(sel.expiry)}{peek != null && peek !== pinned?.expiry && <span className="ml-1.5 font-normal text-txt-muted">preview</span>}</span>
              {isCustom && defaultRow && (
                <button onClick={() => setPick(null)} title={`Back to ${fmtExp(defaultRow.expiry)} (nearest 30 days)`} aria-label="Reset smile to the default expiry"
                  className="h-6 w-6 grid place-items-center rounded-md bg-elevated-2 border border-white/25 text-[15px] leading-none text-txt-primary hover:bg-white/15 hover:border-white/40">
                  ↺
                </button>
              )}
              <span className="ml-auto ds-num text-[11.5px] text-txt-muted whitespace-nowrap">{sel.days < 1 ? `${Math.round(sel.days * 24)}h` : `${Math.round(sel.days)}d`}{sel.move != null ? ` · ±${sel.move.toFixed(1)}%` : ""}</span>
            </div>
            <div className="flex-1 min-h-0">
              <XYChart
                series={[
                  { label: "Put IV", color: PUT_C, area: true, pts: sel.smile.filter((p) => p.put != null && p.strike <= sel.fwd).map((p) => ({ x: p.strike, y: p.put! })) },
                  { label: "Call IV", color: CALL_C, area: true, pts: sel.smile.filter((p) => p.call != null && p.strike >= sel.fwd).map((p) => ({ x: p.strike, y: p.call! })) },
                ]}
                xFormat={fmtK} yFormat={(v) => (Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1))} vlines={[{ x: sel.fwd, label: "price" }]} xLabel="Strike"
              />
            </div>
            <div className="flex justify-center gap-4 pb-1 text-[11.5px] text-txt-secondary">
              <span className="flex items-center gap-1.5"><span className="w-3 h-[2px] rounded" style={{ background: PUT_C }} />OTM puts</span>
              <span className="flex items-center gap-1.5"><span className="w-3 h-[2px] rounded" style={{ background: CALL_C }} />OTM calls</span>
            </div>
          </div>
        )}
      </div>
    </Panel>,
  );
  if (!cards.length) return null;
  if (s && spot && s.expiries.length >= 3) cards.push(
    <Panel key="oiexp" className="xl:col-span-3" title={`${coin} Open Interest by Expiry`} legend={[{ label: "Calls", color: CALL_C }, { label: "Puts", color: PUT_C }]}
      note="USD at today's price · next Friday highlighted" read={oiExpRead(s.expiries, s.weeklyPain?.expiry ?? null, spot)}>
      <OiExpiryBars rows={s.expiries} spot={spot} hl={s.weeklyPain?.expiry ?? null} />
    </Panel>,
  );
  const POS = new Set(["levels", "gex", "oiexp"]);
  const shown = cards.filter((c) => POS.has(String((c as React.ReactElement).key)) === (view === "pos"));
  if (!shown.length) return null;
  return <div className="mt-3 grid gap-3 grid-cols-1 xl:grid-cols-6">{shown}</div>;
}

// ─── Chart read lines ───────────────────────────────────────────

/** Expiry date for a days value (hover label on expiry axes). */
function expAt(rows: { days: number; expiry: number }[], d: number): string {
  const r = rows.reduce<{ days: number; expiry: number } | null>((b, p) => (!b || Math.abs(p.days - d) < Math.abs(b.days - d) ? p : b), null);
  return r ? `${fmtExp(r.expiry)} · ${Math.round(r.days)}d` : `${Math.round(d)}d`;
}

function ivRvRead(iv: number | null, ivStart: number | null, rv: number | null, label: string): string | null {
  if (iv == null || rv == null) return null;
  const d = iv - rv;
  const vs = d < -5 ? "options are pricing less movement than price is delivering." : d > 5 ? "options are pricing more movement than price is delivering." : "implied and realised roughly agree.";
  const tr = ivStart != null && Math.abs(iv - ivStart) >= 5 ? `, ${iv > ivStart ? "up" : "down"} ${Math.abs(iv - ivStart).toFixed(0)} pts in 30 days` : "";
  return `${label} ${iv.toFixed(0)}${tr}; realised ${rv.toFixed(0)}: ${vs}`;
}

function termRead(term: { days: number; expiry: number; atmIv: number }[]): string | null {
  if (term.length < 3) return null;
  const front = term[0], back = term[term.length - 1];
  const diff = front.atmIv - back.atmIv;
  const peak = term.slice(1, -1).reduce((b, p) => (p.atmIv > b.atmIv ? p : b), term[1]);
  if (peak.atmIv > Math.max(front.atmIv, back.atmIv) + 1) {
    return `Humped: vol peaks at ${fmtExp(peak.expiry)} (${peak.atmIv.toFixed(1)}), ${(peak.atmIv - Math.max(front.atmIv, back.atmIv)).toFixed(1)} pts above both ends. Likely an event priced around that date.`;
  }
  if (diff > 2) return `Inverted: near-term vol ${diff.toFixed(1)} pts above ${fmtExp(back.expiry)}, so the market is paying up for the next few days.`;
  if (diff < -2) return `Upward sloping: near term ${Math.abs(diff).toFixed(1)} pts below ${fmtExp(back.expiry)}, a calm front.`;
  return "Flat: no near-term premium.";
}

function skewRead(rows: { expiry: number; iv: (number | null)[] }[]): string | null {
  const sk = rows.map((r) => ({ e: r.expiry, v: r.iv[5]! - r.iv[1]! }));
  if (sk.length < 3) return null;
  // Within ±1 vol pt counts as neutral, so noise doesn't read as a lean or a flip.
  const side = (v: number) => (v < -1 ? -1 : v > 1 ? 1 : 0);
  const neg = sk.filter((p) => side(p.v) < 0).length, pos = sk.filter((p) => side(p.v) > 0).length;
  const most = sk.reduce((b, p) => (Math.abs(p.v) > Math.abs(b.v) ? p : b), sk[0]);
  if (neg === sk.length) return `Puts bid at every expiry; downside protection is priciest at ${fmtExp(most.e)} (${pts(most.v)}).`;
  if (pos === sk.length) return `Calls bid at every expiry; upside demand is strongest at ${fmtExp(most.e)} (${pts(most.v)}).`;
  if (neg + pos <= sk.length / 2) return "Mostly balanced: no strong lean to puts or calls.";
  const leaning = sk.filter((p) => side(p.v) !== 0);
  const flip = leaning.findIndex((p, i) => i > 0 && side(p.v) !== side(leaning[i - 1].v));
  if (flip > 0) return `${side(leaning[0].v) < 0 ? "Puts" : "Calls"} bid near term, ${side(leaning[flip].v) < 0 ? "puts" : "calls"} from ${fmtExp(leaning[flip].e)} out.`;
  return `${neg > pos ? "Puts" : "Calls"} bid at most expiries; strongest at ${fmtExp(most.e)} (${pts(most.v)}).`;
}

function gexRead(gex: { strike: number; abs: number }[], spot: number): string | null {
  const near = gex.filter((g) => Math.abs(g.strike - spot) / spot <= 0.1 && g.abs > 0).sort((a, b) => b.abs - a.abs);
  if (!near.length) return null;
  const at = (k: number) => { const d = ((k - spot) / spot) * 100; return Math.abs(d) < 0.05 ? "at price" : `${pts(d)}%`; };
  const a = near[0], b = near[1];
  return `Most gamma at ${fmtStrike(a.strike)} (${at(a.strike)})${b ? `, then ${fmtStrike(b.strike)} (${at(b.strike)})` : ""}: hedging flows are heaviest there.`;
}

function ViewToggle({ view, setView }: { view: "vol" | "pos"; setView: (v: "vol" | "pos") => void }) {
  return (
    <div className="ml-auto flex items-center h-8 rounded-lg border border-border-strong p-0.5">
      {([["vol", "Volatility"], ["pos", "Positioning"]] as const).map(([v, label]) => (
        <button key={v} onClick={() => setView(v)}
          className={cn("h-full px-3 rounded-md text-[12.5px] font-medium", view === v ? "bg-elevated-2 text-sel" : "text-txt-muted hover:text-txt-primary")}>
          {label}
        </button>
      ))}
    </div>
  );
}

function CoverageLine({ vol }: { vol: VolState }) {
  const txt = vol.error ? "Couldn't reach Deribit from this network"
    : vol.coverage === "full" ? `${vol.coin} options · full chain`
      : vol.coverage === "thin" ? `${vol.coin} options · thin market, IV and gamma are noisier`
        : `${vol.coin} has no listed options — realised vol only`;
  return <div className="px-1 text-[12px] text-txt-muted">{txt}</div>;
}

/**
 * Option gamma by strike near price as stacked bars — puts (orange) under calls (cyan),
 * same axis style as Smile / Term structure. Split comes straight from open interest
 * (abs = calls + puts, gex = calls − puts); no dealer direction is assumed.
 */
/** Bar with rounded top corners only (square at the base). */
function topRounded(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0 || w <= 0) return "";
  const k = Math.max(0, Math.min(r, w / 2, h));
  return `M${x},${y + h}V${y + k}Q${x},${y} ${x + k},${y}H${x + w - k}Q${x + w},${y} ${x + w},${y + k}V${y + h}Z`;
}

function GexBars({ vol, spot }: { vol: VolState; spot: number }) {
  const s = vol.surface!;
  const [ref, w, h] = useSize<HTMLDivElement>();
  const [hi, setHi] = useState<number | null>(null);
  const rows = s.gex
    .filter((g) => Math.abs(g.strike - spot) / spot <= 0.1 && g.abs > 0)
    .map((g) => ({ strike: g.strike, calls: Math.max(0, (g.abs + g.gex) / 2), puts: Math.max(0, (g.abs - g.gex) / 2), total: g.abs }))
    .sort((a, b) => a.strike - b.strike);
  if (!rows.length) return <div className="h-full flex items-center justify-center text-[12px] text-txt-muted">No meaningful gamma near price.</div>;

  const L = 8, R = 52, T = 10, B = 22;
  const pw = Math.max(1, w - L - R), ph = Math.max(1, h - T - B);
  const ns = niceScale(0, Math.max(...rows.map((r) => r.total)));
  const max = ns.hi;
  const band = pw / rows.length, bw = Math.max(2, band * 0.68);
  const X = (i: number) => L + band * i + (band - bw) / 2;
  const Y = (v: number) => T + ph - (v / max) * ph;
  // Price line between the strikes around spot.
  const k = rows.findIndex((r) => r.strike >= spot);
  const pxX = k <= 0 ? L + (k === 0 ? 0 : pw)
    : L + band * (k - 1) + band / 2 + ((spot - rows[k - 1].strike) / (rows[k].strike - rows[k - 1].strike)) * band;
  const yTicks = ns.ticks.filter((v) => v >= 0);
  const every = Math.max(1, Math.ceil(rows.length / 7));
  const fmtK = shortK;
  const hov = hi != null ? rows[hi] : null;

  return (
    <div ref={ref} className="relative h-full" onMouseLeave={() => setHi(null)}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const i = Math.floor((e.clientX - r.left - L) / band);
        setHi(i >= 0 && i < rows.length ? i : null);
      }}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} className="block absolute inset-0">
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={L} x2={L + pw} y1={Y(v)} y2={Y(v)} stroke="rgba(255,255,255,0.05)" />
              <text x={L + pw + 6} y={Y(v) + 4} className="fill-[#8A8A91]" fontSize={11} fontFamily="var(--font-mono, ui-monospace)">{usd(v)}</text>
            </g>
          ))}
          {rows.map((r, i) => (
            <g key={r.strike} opacity={hi == null || hi === i ? 1 : 0.55}>
              <g className="mako-grow" style={{ transformOrigin: `0 ${T + ph}px`, transformBox: "view-box", animationDelay: `${i * 22}ms` }}>
                <path d={topRounded(X(i), Y(r.puts), bw, Math.max(0, T + ph - Y(r.puts)), r.calls > 0 ? 0 : 3)} fill={PUT_C} fillOpacity={0.82} />
                <path d={topRounded(X(i), Y(r.puts + r.calls), bw, Math.max(0, Y(r.puts) - Y(r.puts + r.calls) - (r.calls > 0 && r.puts > 0 ? 1.5 : 0)), 3)} fill={CALL_C} fillOpacity={0.82} />
              </g>
              {i % every === 0 && (
                <text x={X(i) + bw / 2} y={h - 6} textAnchor="middle" className="fill-[#8A8A91]" fontSize={11} fontFamily="var(--font-mono, ui-monospace)">{fmtK(r.strike)}</text>
              )}
            </g>
          ))}
          <line x1={pxX} x2={pxX} y1={T} y2={T + ph} stroke="rgba(255,255,255,0.35)" strokeDasharray="3 3" />
          <text x={pxX + 4} y={T + 10} className="fill-[#D4D4D8]" fontSize={11}>price</text>
        </svg>
      )}
      {hov && (
        <div className="pointer-events-none absolute top-1 left-3 ds-num text-[11.5px] bg-elevated-2 rounded px-2 py-1 leading-[1.5]">
          <div className="text-txt-secondary">Strike {fmtStrike(hov.strike)}</div>
          <div style={{ color: CALL_C }}>Calls {usd(hov.calls)}</div>
          <div style={{ color: PUT_C }}>Puts {usd(hov.puts)}</div>
          <div className="text-txt-primary">Total {usd(hov.total)}</div>
        </div>
      )}
    </div>
  );
}

/** Open interest per expiry as stacked bars (puts under calls), one bar per listed expiry. */
function OiExpiryBars({ rows: all, spot, hl }: { rows: { expiry: number; days: number; call: number; put: number }[]; spot: number; hl: number | null }) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const [hi, setHi] = useState<number | null>(null);
  const rows = all.filter((r) => r.days <= 400 && r.call + r.put > 0).map((r) => ({ ...r, c: r.call * spot, p: r.put * spot }));
  if (!rows.length) return null;
  const L = 8, R = 52, T = 10, B = 22;
  const pw = Math.max(1, w - L - R), ph = Math.max(1, h - T - B);
  const ns = niceScale(0, Math.max(...rows.map((r) => r.c + r.p)));
  const band = pw / rows.length, bw = Math.max(2, Math.min(band * 0.68, 44));
  const X = (i: number) => L + band * i + (band - bw) / 2;
  const Y = (v: number) => T + ph - (v / ns.hi) * ph;
  const every = Math.max(1, Math.ceil(rows.length / 8));
  const hov = hi != null ? rows[hi] : null;
  return (
    <div ref={ref} className="relative h-full" onMouseLeave={() => setHi(null)}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const i = Math.floor((e.clientX - r.left - L) / band);
        setHi(i >= 0 && i < rows.length ? i : null);
      }}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} className="block absolute inset-0">
          {ns.ticks.filter((v) => v >= 0).map((v) => (
            <g key={v}>
              <line x1={L} x2={L + pw} y1={Y(v)} y2={Y(v)} stroke="rgba(255,255,255,0.05)" />
              <text x={L + pw + 6} y={Y(v) + 4} className="fill-[#8A8A91]" fontSize={11} fontFamily="var(--font-mono, ui-monospace)">{usd(v)}</text>
            </g>
          ))}
          {rows.map((r, i) => {
            const on = hl === r.expiry;
            return (
              <g key={r.expiry} opacity={hi == null ? (hl == null || on ? 1 : 0.7) : hi === i ? 1 : 0.5}>
                <g className="mako-grow" style={{ transformOrigin: `0 ${T + ph}px`, transformBox: "view-box", animationDelay: `${i * 22}ms` }}>
                  <path d={topRounded(X(i), Y(r.p), bw, Math.max(0, T + ph - Y(r.p)), r.c > 0 ? 0 : 3)} fill={PUT_C} fillOpacity={0.82} />
                  <path d={topRounded(X(i), Y(r.p + r.c), bw, Math.max(0, Y(r.p) - Y(r.p + r.c) - (r.c > 0 && r.p > 0 ? 1.5 : 0)), 3)} fill={CALL_C} fillOpacity={0.82} />
                </g>
                {(i % every === 0 || on) && (
                  <text x={X(i) + bw / 2} y={h - 6} textAnchor="middle" fontSize={11} fontFamily="var(--font-mono, ui-monospace)" className={on ? "fill-[#EDEDEF]" : "fill-[#8A8A91]"}>{fmtExp(r.expiry)}</text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {hov && (
        <div className="pointer-events-none absolute top-1 left-3 ds-num text-[11.5px] bg-elevated-2 rounded px-2 py-1 leading-[1.5]">
          <div className="text-txt-secondary">{fmtExp(hov.expiry)} · {hov.days < 1 ? `${Math.round(hov.days * 24)}h` : `${Math.round(hov.days)}d`}</div>
          <div style={{ color: CALL_C }}>Calls {usd(hov.c)}</div>
          <div style={{ color: PUT_C }}>Puts {usd(hov.p)}</div>
          <div className="text-txt-primary">Total {usd(hov.c + hov.p)}</div>
        </div>
      )}
    </div>
  );
}

function oiExpRead(rows: { expiry: number; days: number; call: number; put: number }[], hl: number | null, spot: number): string | null {
  const tot = rows.reduce((a, r) => a + r.call + r.put, 0);
  if (!(tot > 0)) return null;
  const big = rows.reduce((b, r) => (r.call + r.put > b.call + b.put ? r : b), rows[0]);
  const near = hl != null ? rows.find((r) => r.expiry === hl) : null;
  const share = (r: { call: number; put: number }) => Math.round(((r.call + r.put) / tot) * 100);
  const nearTxt = near && near.expiry !== big.expiry ? ` ${fmtExp(near.expiry)} holds ${share(near)}%.` : "";
  return `Biggest expiry: ${fmtExp(big.expiry)} with ${usd((big.call + big.put) * spot)} (${share(big)}% of all open interest).${nearTxt}`;
}
