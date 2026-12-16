"use client";
import { useState } from "react";
import { Panel } from "@/components/analytics/charts";
import { niceScale, useSize } from "@/components/analytics/mini-chart";
import { fmtPx } from "@/components/bias/vol-cone";
import { fmtUsd } from "@/lib/bias/engine";
import { cn } from "@/lib/utils";
import { WALL_SCOPES, type WallScope } from "@/lib/vol/options";
import { fmtExpiry, fmtPct, levelsView, pctFrom, type LevelsView } from "@/lib/vol/levels";
import type { VolState } from "@/lib/vol/use-vol";

// ════════════════════════════════════════════════════════════════
// Options levels card (Volatility page, Pro). Same numbers as the Terminal
// chart's "Options levels" indicator (lib/vol/levels.ts):
//   ladder = price, nested ±1σ ranges (1D / 1W / 1M), call / put walls, max pain;
//   below it, each level with its price and distance.
// Track record: walls are recorded hourly from 16 Dec 2026; the hit rate is
// shown only once there are enough tests to mean something.
// ════════════════════════════════════════════════════════════════

const CALL_C = "#2BD4D9";
const PUT_C = "#F0643C";
const MOVE_C = "178,107,255";
const PAIN_C = "#9B9BA0";
const usd = (x: number) => fmtUsd(x).replace("+", "");

export function OptionsLevelsCard({ vol, spot }: { vol: VolState; spot: number | null }) {
  const [scope, setScope] = useState<WallScope>("30d");
  const v = levelsView(vol, spot, scope);
  if (!v || (!v.moves.length && !v.ranges.length)) return null;
  const coin = vol.coin;
  const showWalls = !v.wallsWhy;
  return (
    <Panel className="xl:col-span-6" title={`${coin} Options Levels`} height={showWalls ? 222 : 204}
      action={showWalls ? <ScopeToggle scope={scope} setScope={setScope} /> : undefined}
      read={levelsRead(v, coin)}
      legend={[
        ...(showWalls ? [{ label: "Call wall", color: CALL_C }, { label: "Put wall", color: PUT_C }] : []),
        { label: v.source === "iv" ? "±1σ priced by options" : "±1σ at 30d realised vol", color: `rgb(${MOVE_C})` },
        ...(v.pain ? [{ label: "Max pain", color: PAIN_C }] : []),
      ]}
      note={showWalls ? `Walls = strike with the most call / put gamma · ${WALL_SCOPES.find((o) => o.v === scope)!.label.toLowerCase()} · recording since 16 Dec` : v.wallsWhy ?? undefined}>
      <div className="h-full flex flex-col">
        <Ladder v={v} showWalls={showWalls} />
        <LevelRows v={v} showWalls={showWalls} />
      </div>
    </Panel>
  );
}

function ScopeToggle({ scope, setScope }: { scope: WallScope; setScope: (s: WallScope) => void }) {
  const order: WallScope[] = ["near", "30d", "all"];
  const short: Record<WallScope, string> = { near: "Next expiry", "30d": "30 days", all: "All" };
  return (
    <div className="flex items-center h-7 rounded-lg border border-border-strong p-0.5">
      {order.map((m) => (
        <button key={m} onClick={() => setScope(m)} title={WALL_SCOPES.find((o) => o.v === m)!.sub}
          className={cn("h-full px-2.5 rounded-md text-[12px] font-medium", scope === m ? "bg-elevated-2 text-sel" : "text-txt-muted hover:text-txt-primary")}>
          {short[m]}
        </button>
      ))}
    </div>
  );
}

/** Horizontal price ladder: nested ±1σ ranges (30 days, this week, today), walls, max pain, price.
 *  Fitted to the ranges and walls; a level beyond them (often max pain) gets an arrow at the edge. */
function Ladder({ v, showWalls }: { v: LevelsView; showWalls: boolean }) {
  const [ref, W] = useSize<HTMLDivElement>();
  const H = 96;
  const m30 = v.moves.find((m) => m.key === "1m");
  const bands = [
    ...(m30 ? [{ key: "1m", lo: m30.lo, hi: m30.hi }] : []),
    ...[...v.ranges].sort((a, b) => b.pct - a.pct).map((r) => ({ key: r.key, lo: r.lo, hi: r.hi })),
  ];
  const pts = [v.spot, ...bands.flatMap((b) => [b.lo, b.hi])];
  if (showWalls && v.call) pts.push(v.call.strike);
  if (showWalls && v.put) pts.push(v.put.strike);
  const sc = niceScale(Math.min(...pts), Math.max(...pts), 6);
  const padL = 22, padR = 22;
  const x = (p: number) => padL + ((p - sc.lo) / (sc.hi - sc.lo)) * (W - padL - padR);
  const trackY = 46;
  const alpha: Record<string, number> = { "1m": 0.16, "1w": 0.3, "1d": 0.55 };
  const thick: Record<string, number> = { "1m": 22, "1w": 14, "1d": 7 };
  const wall = (p: number, color: string, label: string, i: number) => {
    const X = x(p);
    const anchor = X < 70 ? "start" : X > W - 70 ? "end" : "middle";
    return (
      <g key={label} className="mako-fade" style={{ animationDelay: `${250 + i * 90}ms` }}>
        <line x1={X} x2={X} y1={trackY - 20} y2={trackY + 20} stroke={color} strokeWidth={2} strokeLinecap="round" />
        <text x={X} y={trackY + 34} textAnchor={anchor} fontSize={11.5} fontWeight={600} fill={color}>{label}</text>
        <text x={X} y={trackY - 26} textAnchor={anchor} fontSize={11} className="ds-num" fill="#C2C2C8">{fmtPx(p)} · {fmtPct(pctFrom(p, v.spot))}</text>
      </g>
    );
  };
  const pain = v.pain;
  const painIn = pain && pain.strike >= sc.lo && pain.strike <= sc.hi;
  return (
    <div ref={ref} className="w-full" style={{ height: H }}>
      {W > 0 && (
        <svg width={W} height={H} className="block overflow-visible">
          <line x1={padL} x2={W - padR} y1={trackY} y2={trackY} stroke="rgba(255,255,255,0.08)" />
          {sc.ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={trackY + 13} y2={trackY + 16} stroke="rgba(255,255,255,0.18)" />
              <text x={x(t)} y={H - 2} textAnchor="middle" fontSize={10.5} className="ds-num" fill="#77777E">{fmtPx(t)}</text>
            </g>
          ))}
          {bands.map((b, i) => (
            <rect key={b.key} x={x(b.lo)} y={trackY - thick[b.key] / 2} width={Math.max(1, x(b.hi) - x(b.lo))} height={thick[b.key]} rx={thick[b.key] / 2}
              fill={`rgba(${MOVE_C},${alpha[b.key]})`} className="mako-grow-x" style={{ transformOrigin: `${x(v.spot)}px 50%`, animationDelay: `${i * 80}ms` }} />
          ))}
          {pain && painIn && (
            <g className="mako-fade" style={{ animationDelay: "420ms" }}>
              <line x1={x(pain.strike)} x2={x(pain.strike)} y1={trackY - 14} y2={trackY + 14} stroke={PAIN_C} strokeWidth={1.5} strokeDasharray="2 3" />
            </g>
          )}
          {pain && !painIn && (() => {
            const right = pain.strike > sc.hi;
            const X = right ? W - 2 : 2;
            return (
              <g className="mako-fade" style={{ animationDelay: "420ms" }}>
                <text x={X} y={trackY + 4} textAnchor={right ? "end" : "start"} fontSize={11} className="ds-num" fill={PAIN_C}>
                  {right ? "" : "← "}max pain {fmtPx(pain.strike)}{right ? " →" : ""}
                </text>
              </g>
            );
          })()}
          {showWalls && v.put && wall(v.put.strike, PUT_C, "Put wall", 0)}
          {showWalls && v.call && wall(v.call.strike, CALL_C, "Call wall", 1)}
          <circle cx={x(v.spot)} cy={trackY} r={4.5} fill="#EDEDEF" stroke="#08080A" strokeWidth={2} />
          {!(showWalls && (v.call || v.put)) && <text x={x(v.spot)} y={trackY - 18} textAnchor="middle" fontSize={11} className="ds-num" fill="#EDEDEF">{fmtPx(v.spot)}</text>}
        </svg>
      )}
    </div>
  );
}

function LevelRows({ v, showWalls }: { v: LevelsView; showWalls: boolean }) {
  const cell = "rounded-md bg-white/[0.025] px-3 py-2 min-w-0";
  const m30 = v.moves.find((m) => m.key === "1m");
  const sub: Record<string, string> = { "1d": "08:00 → 08:00 UTC", "1w": "Fri → Fri, 08:00 UTC" };
  const range = (key: string, label: string, lo: number, hi: number, pct: number, note: string) => {
    const outside = v.spot > hi ? "above" : v.spot < lo ? "below" : null;
    return (
      <div key={key} className="flex items-baseline gap-2 py-[3px] text-[12.5px]">
        <span className="w-[86px] shrink-0 text-txt-secondary truncate" title={note}>{label}</span>
        <span className="ds-num text-txt-primary whitespace-nowrap">{fmtPx(lo)} – {fmtPx(hi)}</span>
        <span className="ml-auto ds-num whitespace-nowrap text-txt-muted">
          {outside ? <span className="text-txt-primary">price {outside}</span> : `±${pct.toFixed(1)}%`}
        </span>
      </div>
    );
  };
  return (
    <div className={cn("mt-3 grid gap-2", showWalls ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1")}>
      {showWalls && (
        <div className={cell}>
          <Row dot={CALL_C} name="Call wall" px={v.call?.strike} spot={v.spot} sub={v.call ? `${usd(v.call.oiUsd)} OI · ${v.call.share.toFixed(0)}% of call gamma` : "none above price"} />
          <Row dot={PUT_C} name="Put wall" px={v.put?.strike} spot={v.spot} sub={v.put ? `${usd(v.put.oiUsd)} OI · ${v.put.share.toFixed(0)}% of put gamma` : "none below price"} />
        </div>
      )}
      <div className={cell}>
        {v.ranges.map((r) => range(r.key, r.label, r.lo, r.hi, r.pct, `${sub[r.key]}, from ${fmtPx(r.anchor)}`))}
        {m30 && range("1m", "Next 30 days", m30.lo, m30.hi, m30.pct, "From the current price")}
        <div className="pt-1 text-[11px] text-txt-muted">
          Today and this week start at Deribit&rsquo;s 08:00 UTC expiry and stay fixed, so a break shows.{v.pain ? ` Max pain ${fmtExpiry(v.pain.expiry)}: ${fmtPx(v.pain.strike)} (${fmtPct(pctFrom(v.pain.strike, v.spot))}).` : ""}
        </div>
      </div>
    </div>
  );
}

function Row({ dot, name, px, spot, sub }: { dot: string; name: string; px?: number; spot: number; sub: string }) {
  return (
    <div className="py-[3px]">
      <div className="flex items-baseline gap-2 text-[12.5px]">
        <span className="w-2 h-2 rounded-full shrink-0 translate-y-[-1px]" style={{ background: dot }} />
        <span className="text-txt-secondary truncate">{name}</span>
        {px != null && <span className="ml-auto ds-num text-txt-primary whitespace-nowrap">{fmtPx(px)}</span>}
        {px != null && <span className="ds-num text-txt-muted w-[52px] text-right whitespace-nowrap">{fmtPct(pctFrom(px, spot))}</span>}
      </div>
      <div className="pl-4 text-[11.5px] text-txt-muted truncate">{sub}</div>
    </div>
  );
}

/** One plain-English line: where price sits between the walls, which range reaches them, and any break. */
export function levelsRead(v: LevelsView, coin: string): string {
  const d = v.ranges.find((m) => m.key === "1d"), w = v.ranges.find((m) => m.key === "1w"), mo = v.moves.find((m) => m.key === "1m");
  const brk = d && v.spot > d.hi ? ` ${coin} is above today's +1σ: a bigger move up than options priced at 08:00.`
    : d && v.spot < d.lo ? ` ${coin} is below today's −1σ: a bigger move down than options priced at 08:00.` : "";
  const reach = (p: number) => {
    const inside = (m?: { lo: number; hi: number }) => !!m && p >= m.lo && p <= m.hi;
    return inside(d) ? "inside today's range" : inside(w) ? "inside this week's range" : inside(mo) ? "inside the 30-day range" : "outside even the 30-day range";
  };
  if (!v.wallsWhy && (v.call || v.put)) {
    const parts: string[] = [];
    if (v.put) parts.push(`put wall ${fmtPx(v.put.strike)} (${fmtPct(pctFrom(v.put.strike, v.spot))}, ${reach(v.put.strike)})`);
    if (v.call) parts.push(`call wall ${fmtPx(v.call.strike)} (${fmtPct(pctFrom(v.call.strike, v.spot))}, ${reach(v.call.strike)})`);
    return `${coin} sits between the ${parts.join(" and the ")}.${brk} Walls show where open interest is concentrated, not which way dealers hedge.`;
  }
  if (!d) return brk.trim();
  return `Options priced ±${d.pct.toFixed(1)}% for ${coin} today (${fmtPx(d.lo)}–${fmtPx(d.hi)})${w ? ` and ±${w.pct.toFixed(1)}% this week` : ""}. 1σ: about a 68% chance of staying inside.${brk}`;
}
