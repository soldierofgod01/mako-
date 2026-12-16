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
  if (!v || !v.moves.length) return null;
  const coin = vol.coin;
  const showWalls = !v.wallsWhy;
  return (
    <Panel className="xl:col-span-2" title={`${coin} Options Levels`} height={showWalls ? 236 : 196}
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

/** Horizontal price ladder: nested ±1σ ranges, walls, max pain, price. */
function Ladder({ v, showWalls }: { v: LevelsView; showWalls: boolean }) {
  const [ref, W] = useSize<HTMLDivElement>();
  const H = 96;
  const pts = [v.spot, ...v.moves.flatMap((m) => [m.lo, m.hi])];
  if (showWalls && v.call) pts.push(v.call.strike);
  if (showWalls && v.put) pts.push(v.put.strike);
  if (v.pain) pts.push(v.pain.strike);
  const sc = niceScale(Math.min(...pts), Math.max(...pts), 6);
  const padL = 16, padR = 16;
  const x = (p: number) => padL + ((p - sc.lo) / (sc.hi - sc.lo)) * (W - padL - padR);
  const trackY = 46;
  // Widest range first so the narrower ones sit on top.
  const moves = [...v.moves].sort((a, b) => b.days - a.days);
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
  return (
    <div ref={ref} className="w-full" style={{ height: H }}>
      {W > 0 && (
        <svg width={W} height={H} className="block overflow-visible">
          {/* axis */}
          <line x1={padL} x2={W - padR} y1={trackY} y2={trackY} stroke="rgba(255,255,255,0.08)" />
          {sc.ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={trackY + 13} y2={trackY + 16} stroke="rgba(255,255,255,0.18)" />
              <text x={x(t)} y={H - 2} textAnchor="middle" fontSize={10.5} className="ds-num" fill="#77777E">{fmtPx(t)}</text>
            </g>
          ))}
          {/* nested ranges */}
          {moves.map((m, i) => (
            <rect key={m.key} x={x(m.lo)} y={trackY - thick[m.key] / 2} width={Math.max(1, x(m.hi) - x(m.lo))} height={thick[m.key]} rx={thick[m.key] / 2}
              fill={`rgba(${MOVE_C},${alpha[m.key]})`} className="mako-grow-x" style={{ transformOrigin: `${x(v.spot)}px 50%`, animationDelay: `${i * 80}ms` }} />
          ))}
          {v.pain && (
            <g className="mako-fade" style={{ animationDelay: "420ms" }}>
              <line x1={x(v.pain.strike)} x2={x(v.pain.strike)} y1={trackY - 14} y2={trackY + 14} stroke={PAIN_C} strokeWidth={1.5} strokeDasharray="2 3" />
            </g>
          )}
          {showWalls && v.put && wall(v.put.strike, PUT_C, "Put wall", 0)}
          {showWalls && v.call && wall(v.call.strike, CALL_C, "Call wall", 1)}
          {/* price */}
          <g>
            <circle cx={x(v.spot)} cy={trackY} r={4.5} fill="#EDEDEF" stroke="#08080A" strokeWidth={2} />
            {!(showWalls && (v.call || v.put)) && <text x={x(v.spot)} y={trackY - 18} textAnchor="middle" fontSize={11} className="ds-num" fill="#EDEDEF">{fmtPx(v.spot)}</text>}
          </g>
        </svg>
      )}
    </div>
  );
}

function LevelRows({ v, showWalls }: { v: LevelsView; showWalls: boolean }) {
  const cell = "rounded-md bg-white/[0.025] px-3 py-2 min-w-0";
  return (
    <div className={cn("mt-3 grid gap-2", showWalls ? "grid-cols-1 md:grid-cols-3" : "grid-cols-1 md:grid-cols-2")}>
      {showWalls && (
        <div className={cell}>
          <Row dot={CALL_C} name="Call wall" px={v.call?.strike} spot={v.spot} sub={v.call ? `${usd(v.call.oiUsd)} OI · ${v.call.share.toFixed(0)}% of call gamma` : "none above price"} />
          <Row dot={PUT_C} name="Put wall" px={v.put?.strike} spot={v.spot} sub={v.put ? `${usd(v.put.oiUsd)} OI · ${v.put.share.toFixed(0)}% of put gamma` : "none below price"} />
        </div>
      )}
      <div className={cn(cell, "md:col-span-1")}>
        {v.moves.map((m) => (
          <div key={m.key} className="flex items-baseline gap-2 py-[3px] text-[12.5px]">
            <span className="w-[54px] shrink-0 text-txt-secondary">{m.label}</span>
            <span className="ds-num text-txt-primary whitespace-nowrap">{fmtPx(m.lo)} – {fmtPx(m.hi)}</span>
            <span className="ml-auto ds-num text-txt-muted whitespace-nowrap">±{m.pct.toFixed(1)}%</span>
          </div>
        ))}
      </div>
      <div className={cell}>
        {v.pain
          ? <Row dot={PAIN_C} name={`Max pain · ${fmtExpiry(v.pain.expiry)}`} px={v.pain.strike} spot={v.spot} sub="Strike where option buyers collect least at that expiry" />
          : <p className="text-[12px] leading-[1.45] text-txt-muted py-[3px]">{v.source === "rv"
            ? "No listed options, so the range is 30-day realised vol projected forward: past movement, not a market price."
            : "Ranges come from at-the-money IV across the chain."}</p>}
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

/** One plain-English line: where price sits between the walls, and which range reaches them. */
export function levelsRead(v: LevelsView, coin: string): string {
  const d = v.moves.find((m) => m.key === "1d"), w = v.moves.find((m) => m.key === "1w"), mo = v.moves.find((m) => m.key === "1m");
  const reach = (p: number) => {
    const inside = (m?: { lo: number; hi: number }) => !!m && p >= m.lo && p <= m.hi;
    return inside(d) ? "inside today's range" : inside(w) ? "inside the 1-week range" : inside(mo) ? "inside the 1-month range" : "outside even the 1-month range";
  };
  if (!v.wallsWhy && (v.call || v.put)) {
    const parts: string[] = [];
    if (v.put) parts.push(`put wall ${fmtPx(v.put.strike)} (${fmtPct(pctFrom(v.put.strike, v.spot))}, ${reach(v.put.strike)})`);
    if (v.call) parts.push(`call wall ${fmtPx(v.call.strike)} (${fmtPct(pctFrom(v.call.strike, v.spot))}, ${reach(v.call.strike)})`);
    return `${coin} sits between the ${parts.join(" and the ")}. Walls show where open interest is concentrated, not which way dealers hedge.`;
  }
  if (!d) return "";
  return v.source === "iv"
    ? `Options price ±${d.pct.toFixed(1)}% for ${coin} today (${fmtPx(d.lo)}–${fmtPx(d.hi)}) and ±${w?.pct.toFixed(1) ?? "—"}% over a week. 1σ: about a 68% chance of staying inside.`
    : `At its 30-day realised pace, ${coin}'s 1σ is ±${d.pct.toFixed(1)}% a day and ±${w?.pct.toFixed(1) ?? "—"}% a week.`;
}
