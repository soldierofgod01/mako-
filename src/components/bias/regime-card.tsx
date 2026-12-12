"use client";
import { RUN_HALF_4H, RUN_HALF_4H_BASE, STATE_COPY, type RegimeRead, type RegimeState as RState } from "@/lib/bias/regime";
import type { RegimeState } from "@/lib/bias/use-regime";
import { fmtPrice } from "@/lib/bias/format";
import { cn } from "@/lib/utils";
import { UpgradeCard } from "@/components/billing/pro-lock";

// ════════════════════════════════════════════════════════════════
// Range regime card — the Terminal's headline (bias v3).
// Headline = how big the next 4h range should be (a band, because that's
// how accurate it really is), plus how quiet/loud the range is for this coin.
// Not directional on purpose: compressed = white, expanded = ice blue,
// never green/red, so it can't be read as long/short.
// ════════════════════════════════════════════════════════════════

const TONE: Record<RState, { text: string; glow: string | null }> = {
  compressed: { text: "text-txt-primary", glow: "rgba(255,255,255," },
  normal: { text: "text-txt-secondary", glow: "rgba(150,150,160," },
  expanded: { text: "text-[#A9C7EC]", glow: "rgba(169,199,236," },
};

const pctTxt = (p: number) => `${Math.round(p * 100)}%`;
const rng = (x: number) => x.toFixed(x < 1 ? 2 : 1);
const band = (r: RegimeRead) => `${rng(r.bandLo)}–${rng(r.bandHi)}%`;
/** One headline number: the middle of the 25–75% band (geometric, since ranges are log-normal-ish). */
const mid = (r: RegimeRead) => `≈${rng(Math.sqrt(r.bandLo * r.bandHi))}%`;
const bandTip = (r: RegimeRead, w: string) => `Half the time the next ${w} high-to-low lands between ${band(r)} (graded on live data).`;

/** Has live price already traded through the range this read is about? */
function brokeLine(r: RegimeRead, px: number | null, label: string): string | null {
  if (px == null) return null;
  const pad = 0.1 * (r.rangeHi - r.rangeLo);
  if (px > r.rangeHi + pad) return `Price is already above the ${label} high: the upper edge has been taken out.`;
  if (px < r.rangeLo - pad) return `Price is already below the ${label} low: the lower edge has been taken out.`;
  return null;
}

function volWord(pct: number) {
  if (pct < 0.1) return "very quiet";
  if (pct < 0.3) return "quiet";
  if (pct < 0.7) return "normal";
  if (pct < 0.9) return "hot";
  return "very hot";
}

/** Free account on a Pro coin: the state name shows, the numbers don't. */
function LockedRegime({ state }: { state: RState | null }) {
  const t = state ? TONE[state] : TONE.normal;
  return (
    <div className="ds-panel ds-panel-signature p-4 relative overflow-hidden">
      <div className="ds-label mb-1">Next 4h · range</div>
      <div className={cn("text-[24px] font-semibold tracking-[-0.02em] leading-[1.05]", t.text)}>{state ? STATE_COPY[state].title : "Range read"}</div>
      <div aria-hidden className="mt-3 flex flex-col gap-2 blur-[5px] opacity-50 select-none">
        <div className="h-3 w-4/5 rounded bg-white/20" />
        <div className="h-3 w-3/5 rounded bg-white/15" />
        <div className="h-9 w-full rounded-lg bg-white/10" />
        <div className="h-3 w-2/3 rounded bg-white/15" />
      </div>
      <div className="mt-3 flex justify-center">
        <UpgradeCard compact title="Range reads on every coin" line="Expected range, edge odds and the 1h read. Free on BTC." />
      </div>
    </div>
  );
}

export function RegimeCard({ regime, livePx }: { regime: RegimeState; livePx: number | null }) {
  if (regime.locked) return <LockedRegime state={regime.lockedState} />;
  const r = regime.h4;
  if (!r) {
    if (regime.error) {
      return (
        <div className="ds-panel ds-panel-signature p-4 text-[12.5px] text-txt-muted">
          Can&rsquo;t load candles from Hyperliquid for the range regime right now.
        </div>
      );
    }
    if (!regime.loading) {
      return (
        <div className="ds-panel ds-panel-signature p-4 text-[12.5px] text-txt-muted">
          Not enough history on this coin for a range regime yet (needs ~11 days of candles).
        </div>
      );
    }
    return <div className="ds-panel ds-panel-signature h-[230px] skeleton" />;
  }
  const t = TONE[r.state];
  const copy = STATE_COPY[r.state];
  // Normal gets a low grey glow so the card never looks unlit.
  const glow = t.glow ? `radial-gradient(120% 70% at 85% -10%, ${t.glow}${r.state === "normal" ? 0.07 : 0.12}), transparent 65%)` : undefined;
  const broke = brokeLine(r, livePx, "4h");

  return (
    <div className="ds-panel ds-panel-signature p-4 relative overflow-hidden">
      {glow && <div className="absolute inset-0 pointer-events-none" style={{ background: glow }} />}
      <div className="relative">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="ds-label mb-1">Next 4h · range</div>
            <div className={cn("text-[24px] font-semibold tracking-[-0.02em] leading-[1.05]", t.text)}>{copy.title}</div>
          </div>
          <div className="text-right shrink-0">
            <div className={cn("ds-num text-[24px] font-semibold leading-none", t.text)} title={bandTip(r, "4h")}>{mid(r)}</div>
            <div className="ds-label mt-1" title={bandTip(r, "4h")}>expected range</div>
            <div className="ds-micro mt-0.5">usual ≈ {rng(r.usualPct)}%</div>
          </div>
        </div>
        {r.state !== "normal" && (
          <div className="ds-num text-[12px] text-txt-secondary mt-1.5 whitespace-nowrap" title="Odds price runs at least half the range's width past an edge in the next 4h (graded on live data).">
            Runs ≥ ½ range past an edge: <span className={t.text}>{pctTxt(RUN_HALF_4H[r.state])}</span> · usual {pctTxt(RUN_HALF_4H_BASE)}
          </div>
        )}
        <p className="text-[13px] text-txt-primary mt-2 leading-[1.45]">{copy.line}</p>

        <RangeBar r={r} px={livePx} />
        {broke && <p className="mt-2 text-[12px] text-txt-primary">{broke}</p>}

        <div className="mt-4 grid grid-cols-2 gap-2">
          <Mini label="An edge taken out" value={`${pctTxt(r.pAny)} · usual ${pctTxt(r.base)}`} />
          <Mini label="Recent vol" value={`${volWord(r.pct)} · ${ordinal(Math.round(r.pct * 100))} pct`} />
        </div>

        {regime.h1 && <OneHourRow r={regime.h1} px={livePx} />}
      </div>
    </div>
  );
}

function RangeBar({ r, px }: { r: RegimeRead; px: number | null }) {
  const p = px ?? r.lastClose;
  const pos = r.rangeHi > r.rangeLo ? Math.max(0, Math.min(1, (p - r.rangeLo) / (r.rangeHi - r.rangeLo))) : 0.5;
  return (
    <div className="mt-5">
      <div className="flex justify-between ds-micro mb-1.5">
        <span title="Odds the next 4h trades through the low (mostly set by how close price is to it — not a trend call)">4h low · <span className="ds-num text-txt-secondary">{pctTxt(r.pDown)}</span> taken</span>
        <span title="Odds the next 4h trades through the high (mostly set by how close price is to it — not a trend call)"><span className="ds-num text-txt-secondary">{pctTxt(r.pUp)}</span> taken · 4h high</span>
      </div>
      <div className="relative h-2 rounded-full bg-elevated">
        <div className="absolute inset-y-0 left-0 w-[12%] rounded-l-full bg-white/[0.06]" />
        <div className="absolute inset-y-0 right-0 w-[12%] rounded-r-full bg-white/[0.06]" />
        <div
          className="absolute -top-[3px] w-[3px] h-[14px] rounded-full bg-txt-primary transition-[left] duration-700"
          style={{ left: `calc(${pos * 100}% - 1.5px)` }}
          title={`Price ${fmtPrice(p)}`}
        />
      </div>
      <div className="flex justify-between mt-1.5 ds-num text-[12px] text-txt-primary">
        <span>{fmtPrice(r.rangeLo)}</span>
        <span className="text-txt-muted">{(((r.rangeHi - r.rangeLo) / r.lastClose) * 100).toFixed(2)}% wide</span>
        <span>{fmtPrice(r.rangeHi)}</span>
      </div>
    </div>
  );
}

function OneHourRow({ r, px }: { r: RegimeRead; px: number | null }) {
  const t = TONE[r.state];
  const broke = brokeLine(r, px, "1h");
  return (
    <div className="mt-2 rounded-[8px] border border-border bg-void px-2.5 py-2">
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <div className="ds-label text-[11px]">Next 1h · range</div>
        <div className={cn("text-[12.5px] font-medium", t.text)}>{STATE_COPY[r.state].title}</div>
      </div>
      <div className="text-right ds-num text-[11.5px] text-txt-secondary leading-[1.4]">
        <div title={bandTip(r, "1h")}><span className={t.text}>{mid(r)}</span> expected</div>
        <div>{fmtPrice(r.rangeLo)} – {fmtPrice(r.rangeHi)}</div>
      </div>
    </div>
    {broke && <div className="mt-1 text-[11.5px] text-txt-primary">{broke}</div>}
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[8px] bg-void border border-border px-2.5 py-2">
      <div className="ds-label text-[11px] whitespace-nowrap truncate">{label}</div>
      <div className="ds-num text-[13px] text-txt-primary mt-0.5">{value}</div>
    </div>
  );
}

/** 1 → "1st", 2 → "2nd", 11 → "11th", 23 → "23rd". */
function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}
