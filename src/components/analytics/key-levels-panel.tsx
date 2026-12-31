"use client";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { buildKeyLevels, SOURCE_LABEL, type KeyLevel, type LevelSource } from "@/lib/levels/key-levels";
import type { VolState } from "@/lib/vol/use-vol";
import type { CohortsResponse } from "@/lib/hooks/use-orderflow";
import { fmtPrice } from "@/components/bias/bias-module";
import { CARD_HEAD, CARD_READ, CARD_TITLE, CARD_VALUE, TimeChart, type SeriesSpec } from "./charts";
import { cn } from "@/lib/utils";

// ════════════════════════════════════════════════════════════════
// Key levels view (Analytics). Same building blocks as the other views:
// summary cards on top (like Market pulse), the Overview chart style with
// levels drawn as price lines, and level tiles in the Market pulse style.
// ════════════════════════════════════════════════════════════════

// Price is the subject (steel blue); levels are quiet grey context behind it. Blue on purpose: it is the only
// colour on this page, and in silver the whole tab went grey (tried 1 Jan 2027, Sid wanted the colour back).
const PRICE_C = "#7C9CD6";
const LEVEL_LINE: Record<"Strong" | "Medium", string> = { Strong: "rgba(237,237,239,0.62)", Medium: "rgba(237,237,239,0.36)" };
const CARD = "mako-card border bg-tile";

type Candle = { t: number; h: number; l: number; c: number };

export function use1hCandles(coin: string) {
  return useQuery({
    queryKey: ["hl-1h-14d", coin],
    queryFn: async (): Promise<Candle[]> => {
      const now = Date.now();
      const r = await fetch("https://api.hyperliquid.xyz/info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "candleSnapshot", req: { coin, interval: "1h", startTime: now - 15 * 86_400_000, endTime: now } }),
      });
      if (!r.ok) throw new Error("candles failed");
      const raw = (await r.json()) as { t: number; h: string; l: string; c: string }[];
      return raw.map((k) => ({ t: k.t, h: +k.h, l: +k.l, c: +k.c }));
    },
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}

/** 49.8k in a sentence; small prices exactly as the tiles show them (0.0480, not 0.048). */
const fmtPx = (v: number) => (v >= 10000 ? `${+(v / 1000).toFixed(1)}k` : fmtPrice(v));
const pct = (d: number) => `${d > 0 ? "+" : ""}${d.toFixed(2)}%`;

export function KeyLevelsPanel({ coin, px, vol, cohorts }: {
  coin: string;
  px: number | null;
  vol: VolState;
  cohorts: CohortsResponse | null;
}) {
  const { data: candles } = use1hCandles(coin);

  const levels = useMemo(
    () => (px ? buildKeyLevels({
      px,
      gex: vol.surface?.gex ?? null,
      entries: cohorts?.entries ?? cohorts?.data?.entries ?? null,
      liqs: cohorts?.data?.liqLevels ?? null,
      candles: candles ?? null,
    }) : []),
    [px, vol.surface, cohorts, candles],
  );

  const above = levels.filter((l) => l.distPct > 0).sort((a, b) => a.distPct - b.distPct);
  const below = levels.filter((l) => l.distPct <= 0).sort((a, b) => b.distPct - a.distPct);
  const strongest = levels[0] ?? null;
  const counts = { Strong: 0, Medium: 0, Weak: 0 };
  levels.forEach((l) => counts[l.strength]++);

  // Chart: 7 days of 1h closes + Strong (solid) and Medium (dashed) levels.
  const series = useMemo<SeriesSpec[]>(() => {
    if (!candles?.length) return [];
    return [{
      kind: "area",
      color: PRICE_C,
      lineWidth: 2,
      fill: ["26", "00"],
      data: candles.slice(-24 * 7).map((k) => ({ t: k.t, v: k.c })),
      priceLines: levels
        .filter((l) => l.strength !== "Weak")
        .map((l) => ({
          price: l.px,
          color: LEVEL_LINE[l.strength as "Strong" | "Medium"],
          width: 1,
          dashed: l.strength !== "Strong",
          title: l.strength,
          labelBg: l.strength === "Strong" ? "#33333A" : "#222227",
          labelText: l.strength === "Strong" ? "#F2F2F4" : "#C8C8CE",
        })),
    }];
  }, [candles, levels]);

  const missing = [
    !vol.surface?.gex?.length && "gamma (no listed options)",
    !cohorts?.data && "wallet data",
  ].filter(Boolean) as string[];
  const loading = !px || !candles;

  return (
    <div className="p-3 h-full flex flex-col gap-3">
      {/* Summary — same card style as Market pulse */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 shrink-0">
        <SummaryCard label="Nearest Resistance" level={above[0]} loading={loading} rise={0} />
        <SummaryCard label="Nearest Support" level={below[0]} loading={loading} rise={1} />
        <SummaryCard label="Strongest Level" level={strongest} loading={loading} rise={2} />
        <div className={cn(CARD, "px-4 py-3 mako-rise")} style={{ animationDelay: "180ms" }}>
          <h3 className={CARD_TITLE}>Levels Within 15%</h3>
          <div className="mt-0.5 flex items-baseline gap-2 min-w-0">
            <span className={cn(CARD_VALUE, "text-txt-primary")}>{loading ? "—" : `${counts.Strong} strong`}</span>
            {!loading && <span className="text-[12px] text-txt-muted truncate">{counts.Medium} medium · {counts.Weak} weak</span>}
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-3 gap-3">
        {/* Chart — Overview style */}
        <section className={cn(CARD, "xl:col-span-2 flex flex-col min-w-0 min-h-[360px] mako-rise")} style={{ animationDelay: "240ms" }}>
          <div className="px-4 pt-4">
            <h3 className={CARD_TITLE}>{coin} Price and Key Levels</h3>
            {!loading && levels.length > 0 && (
              <>
                <p className={CARD_HEAD}>{headFor(coin, above, below)}</p>
                {strongest && <p className={cn("mt-1.5", CARD_READ)}>Strongest level is {fmtPx(strongest.px)}, {Math.abs(strongest.distPct).toFixed(1)}% {strongest.distPct > 0 ? "above" : "below"} price, backed by {strongest.sources.length === 1 ? "one source" : `${strongest.sources.length} sources`}.</p>}
              </>
            )}
          </div>
          <div className="flex-1 min-h-0 px-2 pt-2">
            {loading ? <div className="h-full skeleton rounded" /> : <TimeChart series={series} format={fmtPrice} />}
          </div>
          <div className="min-h-[34px] px-4 pb-2.5 pt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="flex items-center gap-1.5 text-[12px] text-txt-secondary"><span className="w-4 border-t border-[rgba(237,237,239,0.62)]" />Strong</span>
            <span className="flex items-center gap-1.5 text-[12px] text-txt-secondary"><span className="w-4 border-t border-dashed border-[rgba(237,237,239,0.36)]" />Medium</span>
            <span className="text-[11px] text-txt-muted">Last 7 days, 1h · weak levels listed only</span>
          </div>
        </section>

        {/* Ladder of level tiles — Market pulse tile style */}
        <section className="flex flex-col min-h-0 min-w-0">
          <div className="flex items-baseline justify-between px-1 pb-2 shrink-0">
            <h3 className={CARD_TITLE}>Levels by Price</h3>
            <span className="text-[12px] text-txt-muted">nearest to price in the middle</span>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-2">
            {loading ? (
              Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-[64px] skeleton rounded-lg" />)
            ) : levels.length === 0 ? (
              <div className="text-[13px] text-txt-secondary text-center pt-6">No levels within 15% of price.</div>
            ) : (
              <>
                {/* Tiles rise in outward from price: nearest first. */}
                {[...above].reverse().map((l, i, arr) => <LevelTile key={l.px} l={l} rise={arr.length - 1 - i} />)}
                <div className="flex items-center gap-2 py-1">
                  <span className="flex-1 border-t border-dashed border-border" />
                  <span className="ds-num text-[13px] text-txt-primary">Price {fmtPrice(px!)}</span>
                  <span className="flex-1 border-t border-dashed border-border" />
                </div>
                {below.map((l, i) => <LevelTile key={l.px} l={l} rise={i} />)}
              </>
            )}
          </div>
        </section>
      </div>

      <p className="shrink-0 text-[12px] text-txt-muted leading-[1.5]">
        Combines gamma strikes (Deribit), cost-basis and liquidation clusters (tracked Hyperliquid wallets) and 4h swing highs and lows (last 14 days), within 15% of price.
        Nearby levels merge; the more independent sources agree, the stronger the level. A map of where things pile up, not a forecast.
        {missing.length > 0 && ` Missing for ${coin}: ${missing.join(", ")}.`}
      </p>
    </div>
  );
}

/** The drawn (Strong or Medium) levels either side of price; the full list, weak ones included, is on the right. */
function headFor(coin: string, above: KeyLevel[], below: KeyLevel[]): string {
  const up = above.find((l) => l.strength !== "Weak"), dn = below.find((l) => l.strength !== "Weak");
  if (up && dn) return `${coin} sits between ${fmtPx(dn.px)} and ${fmtPx(up.px)}`;
  if (up) return `${coin} is under ${fmtPx(up.px)}, only weak levels below`;
  if (dn) return `${coin} is above ${fmtPx(dn.px)}, only weak levels above`;
  return `Only weak levels near ${coin}`;
}

type Strength = KeyLevel["strength"];

/** Mako pill (same as the view switcher / Screener presets) with a tone dot. */
const TAG: Record<Strength, { pill: string; dot: string }> = {
  Strong: { pill: "bg-elevated-2 border-border-strong text-txt-primary", dot: "bg-[#EDEDEF]" },
  Medium: { pill: "bg-elevated border-border text-txt-secondary", dot: "bg-white/50" },
  Weak: { pill: "border-transparent text-txt-muted", dot: "bg-white/20" },
};

function StrengthTag({ s }: { s: Strength }) {
  const t = TAG[s];
  return (
    <span className={cn("inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full border text-[12px] font-medium whitespace-nowrap shrink-0", t.pill)}>
      <span className={cn("w-1.5 h-1.5 rounded-full", t.dot)} />
      {s}
    </span>
  );
}

function SummaryCard({ label, level, loading, rise }: { label: string; level: KeyLevel | null | undefined; loading: boolean; rise?: number }) {
  return (
    <div className={cn(CARD, "px-4 py-3", rise != null && "mako-rise")} style={rise != null ? { animationDelay: `${rise * 60}ms` } : undefined}>
      <h3 className={CARD_TITLE}>{label}</h3>
      <div className="mt-0.5 flex items-center gap-2 min-w-0">
        <span className={cn(CARD_VALUE, "text-txt-primary")}>{loading || !level ? "—" : fmtPrice(level.px)}</span>
        {!loading && level && <span className="ds-num text-[12px] text-txt-muted">{pct(level.distPct)}</span>}
        {!loading && level && <span className="ml-auto"><StrengthTag s={level.strength} /></span>}
      </div>
    </div>
  );
}

/** One row per level: price block | sources | strength — no dead middle. */
function LevelTile({ l, rise }: { l: KeyLevel; rise?: number }) {
  const side = l.distPct > 0 ? "Resistance" : "Support";
  const weak = l.strength === "Weak";
  return (
    <div className={cn(CARD, "px-3.5 py-2.5 shrink-0 flex items-start gap-2.5", rise != null && "mako-rise")} style={rise != null ? { animationDelay: `${300 + Math.min(rise, 10) * 55}ms` } : undefined}>
      <div className="w-[128px] shrink-0">
        <div className={cn("ds-num text-[15px] font-semibold leading-[1.35]", weak ? "text-txt-secondary" : "text-txt-primary")}>{fmtPrice(l.px)}</div>
        <div className="text-[12px] text-txt-muted mt-0.5">{side} <span className="ds-num">{pct(l.distPct)}</span></div>
      </div>
      <div className="flex-1 min-w-0 flex flex-col gap-0.5 pt-[2px]">
        {pieces(l).map((p) => (
          <span key={p.label + p.px} className={cn("text-[13px] leading-[1.45] truncate", weak ? "text-txt-secondary" : "text-txt-primary")}>
            <span className="text-txt-muted">{SOURCE_LABEL[p.source as LevelSource]} · </span>{p.label.replace(/^Gamma strike · /, "")}
          </span>
        ))}
      </div>
      <StrengthTag s={l.strength} />
    </div>
  );
}

/** The biggest piece of each source, so tiles stay short. */
function pieces(l: KeyLevel) {
  return l.sources.map((s) => l.parts.filter((p) => p.source === s).sort((a, b) => b.weight - a.weight)[0]);
}
