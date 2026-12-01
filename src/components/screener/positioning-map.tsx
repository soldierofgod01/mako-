"use client";
import { useMemo, useState } from "react";
import { Star } from "@phosphor-icons/react";
import { useSize } from "@/components/analytics/mini-chart";
import { TokenIcon } from "@/components/scanner/token-icon";
import type { ScreenerRow } from "@/lib/screener/build";
import { cn } from "@/lib/utils";
import { UP_HEX, DN_HEX, usd, price, Pct, Lean, signed, fundingText, type FundUnit } from "./format";

// ════════════════════════════════════════════════════════════════
// Positioning map — the Positioning screen as a scatter.
//   Y  Positioning score, −100 (crowded short) … +100 (crowded long),
//      in five shaded bands that match the table's colour thresholds.
//   X  Open interest, log scale, biggest markets on the left.
//   Size  24h volume.
// Follows the active screen tab + search. Labels only the extremes,
// starred coins and the biggest markets so the cloud stays readable;
// hover any dot for its row, click to open it in the Terminal.
// ════════════════════════════════════════════════════════════════

const BANDS = [
  { lo: 60, hi: 100, label: "Strong long", fill: UP_HEX, a: 0.075 },
  { lo: 20, hi: 60, label: "Leaning long", fill: UP_HEX, a: 0.035 },
  { lo: -20, hi: 20, label: "Neutral", fill: "#FFFFFF", a: 0 },
  { lo: -60, hi: -20, label: "Leaning short", fill: DN_HEX, a: 0.035 },
  { lo: -100, hi: -60, label: "Strong short", fill: DN_HEX, a: 0.075 },
];
const NEUTRAL = "#8A8A92";

const dotColor = (p: number) => (p >= 20 ? UP_HEX : p <= -20 ? DN_HEX : NEUTRAL);
const dotAlpha = (p: number) => (Math.abs(p) >= 60 ? 1 : Math.abs(p) >= 20 ? 0.72 : 0.55);

const M = { l: 52, r: 116, t: 18, b: 40 }; // plot margins
const FONT = 12; // label px
const labelW = (s: string, fav: boolean) => s.length * 7.3 + (fav ? 14 : 0) + 4;

function xTicks(lo: number, hi: number) {
  // lo/hi in log10 $. Decades, plus 3× steps when the range is narrow.
  const out: number[] = [];
  const narrow = hi - lo < 3.6;
  for (let d = Math.floor(lo); d <= Math.ceil(hi); d++) {
    for (const m of narrow ? [1, 3] : [1]) {
      const v = d + Math.log10(m);
      if (v >= lo && v <= hi) out.push(v);
    }
  }
  return out;
}
const tickUsd = (lg: number) => {
  const v = Math.pow(10, lg);
  if (v >= 1e9) return `$${+(v / 1e9).toPrecision(2)}B`;
  if (v >= 1e6) return `$${+(v / 1e6).toPrecision(2)}M`;
  return `$${+(v / 1e3).toPrecision(2)}K`;
};

interface Dot { r: ScreenerRow; x: number; y: number; rad: number; noWallets: boolean }

export function PositioningMap({
  rows, favs, fund, loading, error, emptyText, onOpen,
}: {
  rows: ScreenerRow[]; favs: string[]; fund: FundUnit; loading: boolean; error: boolean; emptyText: string; onOpen: (coin: string) => void;
}) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);

  const pw = Math.max(0, w - M.l - M.r);
  const ph = Math.max(0, h - M.t - M.b);

  const { dots, ticks, xOf } = useMemo(() => {
    const live = rows.filter((r) => r.oiUsd > 0);
    if (!live.length || pw <= 0 || ph <= 0) return { dots: [] as Dot[], ticks: [] as number[], xOf: () => 0 };
    const lgs = live.map((r) => Math.log10(r.oiUsd));
    let lo = Math.min(...lgs), hi = Math.max(...lgs);
    if (hi - lo < 1) { const c = (hi + lo) / 2; lo = c - 0.5; hi = c + 0.5; }
    const pad = (hi - lo) * 0.05;
    lo -= pad; hi += pad;
    // Biggest markets on the left, like a market-cap map.
    const xOf = (lg: number) => M.l + ((hi - lg) / (hi - lo)) * pw;
    const yOf = (p: number) => M.t + ((100 - Math.max(-100, Math.min(100, p))) / 200) * ph;
    // Volume spans 4+ decades (BTC vs a $1M alt), so size on a log scale.
    const lv = live.map((r) => Math.log10(Math.max(r.volume24h, 1)));
    const vlo = Math.min(...lv), vspan = Math.max(Math.max(...lv) - vlo, 0.5);
    const dots: Dot[] = live.map((r) => ({
      r,
      x: xOf(Math.log10(r.oiUsd)),
      y: yOf(r.positioning),
      rad: 4 + 9 * ((Math.log10(Math.max(r.volume24h, 1)) - vlo) / vspan),
      noWallets: r.sharpsN + r.donorsN === 0,
    }));
    // Draw small dots last so they stay clickable on top of big ones.
    dots.sort((a, b) => b.rad - a.rad);
    return { dots, ticks: xTicks(lo, hi), xOf };
  }, [rows, pw, ph]);

  // Greedy label placement: priority order, first free slot around the dot.
  const labels = useMemo(() => {
    if (!dots.length) return [];
    const bigOi = new Set([...dots].sort((a, b) => b.r.oiUsd - a.r.oiUsd).slice(0, 6).map((d) => d.r.coin));
    const prio = (d: Dot) =>
      (favs.includes(d.r.coin) ? 1000 : 0) + (bigOi.has(d.r.coin) ? 300 : 0) + Math.abs(d.r.positioning) * (d.noWallets ? 0.5 : 1);
    const cands = dots
      .filter((d) => favs.includes(d.r.coin) || bigOi.has(d.r.coin) || Math.abs(d.r.positioning) >= 30)
      .sort((a, b) => prio(b) - prio(a))
      .slice(0, 45);
    const boxes: { x: number; y: number; w: number; h: number }[] = [];
    const onDot = (b: { x: number; y: number; w: number; h: number }, self: Dot) =>
      dots.some((o) => o !== self && o.x + o.rad > b.x && o.x - o.rad < b.x + b.w && o.y + o.rad > b.y && o.y - o.rad < b.y + b.h);
    const hit = (b: { x: number; y: number; w: number; h: number }, self: Dot) =>
      b.x < M.l || b.x + b.w > M.l + pw || b.y < M.t || b.y + b.h > M.t + ph ||
      boxes.some((o) => b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y) ||
      onDot(b, self);
    const out: { coin: string; x: number; y: number; fav: boolean; anchor: "start" | "middle" | "end" }[] = [];
    for (const d of cands) {
      const fav = favs.includes(d.r.coin);
      const lw = labelW(d.r.coin, fav), lh = FONT + 3;
      const slots = [
        { x: d.x - lw / 2, y: d.y - d.rad - lh - 2, a: "middle" as const },
        { x: d.x - lw / 2, y: d.y + d.rad + 2, a: "middle" as const },
        { x: d.x + d.rad + 4, y: d.y - lh / 2, a: "start" as const },
        { x: d.x - d.rad - 4 - lw, y: d.y - lh / 2, a: "end" as const },
      ];
      for (const s of slots) {
        const b = { x: s.x, y: s.y, w: lw, h: lh };
        if (hit(b, d)) continue;
        boxes.push(b);
        out.push({
          coin: d.r.coin, fav, anchor: s.a,
          x: s.a === "middle" ? s.x + lw / 2 : s.a === "start" ? s.x : s.x + lw,
          y: s.y + lh - 4,
        });
        break;
      }
    }
    return out;
  }, [dots, favs, pw, ph]);

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - box.left, my = e.clientY - box.top;
    let best: Dot | null = null, bd = Infinity;
    for (const d of dots) {
      const dist = Math.hypot(d.x - mx, d.y - my) - d.rad;
      if (dist < bd) { bd = dist; best = d; }
    }
    const next = best && bd <= 10 ? best.r.coin : null;
    if (next !== hover) setHover(next);
  };

  const hv = hover ? dots.find((d) => d.r.coin === hover) ?? null : null;
  const yOf = (p: number) => M.t + ((100 - p) / 200) * ph;
  const withWallets = dots.filter((d) => !d.noWallets).length;

  return (
    <div className="flex-1 min-h-[520px] flex flex-col ds-card-panel overflow-hidden">
      {/* Key */}
      <div className="h-12 shrink-0 flex items-center gap-6 px-6 border-b border-border text-[13px] text-txt-muted overflow-x-auto whitespace-nowrap">
        <span><span className="text-txt-secondary">Up</span> · Positioning −100…+100</span>
        <span><span className="text-txt-secondary">Across</span> · Open interest, biggest on the left</span>
        <span className="inline-flex items-center gap-2">
          <svg width="26" height="12"><circle cx="4" cy="6" r="2.5" fill={NEUTRAL} /><circle cx="17" cy="6" r="5.5" fill={NEUTRAL} /></svg>
          24h volume
        </span>
        <span className="inline-flex items-center gap-2">
          <svg width="12" height="12"><circle cx="6" cy="6" r="4.5" fill="none" stroke={NEUTRAL} strokeWidth="1.3" /></svg>
          No tracked wallets · funding only
        </span>
        <span className="ml-auto ds-num">{dots.length} markets · {withWallets} with wallet reads</span>
      </div>

      <div ref={ref} className="relative flex-1 min-h-0">
        {error ? (
          <p className="absolute inset-0 flex items-center justify-center text-txt-muted">Couldn&rsquo;t load markets. Retrying…</p>
        ) : loading ? (
          <div className="absolute inset-6 skeleton rounded-lg opacity-40" />
        ) : !dots.length ? (
          <p className="absolute inset-0 flex items-center justify-center text-txt-muted">{emptyText}</p>
        ) : null}

        {w > 0 && h > 0 && dots.length > 0 && (
          <svg
            width={w} height={h}
            className={cn("block select-none", hover ? "cursor-pointer" : "cursor-default")}
            onPointerMove={onMove}
            onPointerLeave={() => setHover(null)}
            onClick={() => hover && onOpen(hover)}
          >
            <defs>
              {[UP_HEX, DN_HEX].map((c) => (
                <radialGradient key={c} id={`halo${c.slice(1)}`}>
                  <stop offset="0%" stopColor={c} stopOpacity="0.32" />
                  <stop offset="100%" stopColor={c} stopOpacity="0" />
                </radialGradient>
              ))}
            </defs>

            {/* Bands */}
            {BANDS.map((b) => (
              <g key={b.label}>
                {b.a > 0 && <rect x={M.l} y={yOf(b.hi)} width={pw} height={yOf(b.lo) - yOf(b.hi)} fill={b.fill} fillOpacity={b.a} />}
                <text
                  x={M.l + pw + 14} y={(yOf(b.hi) + yOf(b.lo)) / 2 + 4}
                  fontSize="12.5" fontWeight={500}
                  fill={b.a > 0 ? b.fill : "#9B9BA0"} fillOpacity={b.a > 0 ? (b.a > 0.05 ? 0.9 : 0.62) : 0.8}
                >
                  {b.label}
                </text>
              </g>
            ))}

            {/* Grid */}
            {[100, 60, 20, 0, -20, -60, -100].map((v) => (
              <g key={v}>
                <line
                  x1={M.l} x2={M.l + pw} y1={yOf(v)} y2={yOf(v)}
                  stroke="#FFFFFF" strokeOpacity={v === 0 ? 0.14 : 0.06}
                  strokeDasharray={v === 0 || Math.abs(v) === 100 ? undefined : "3 4"}
                />
                <text x={M.l - 10} y={yOf(v) + 4} textAnchor="end" fontSize="12" fill="#6B6B72" className="ds-num">
                  {v > 0 ? `+${v}` : v}
                </text>
              </g>
            ))}
            {ticks.map((t) => (
              <g key={t}>
                <line x1={xOf(t)} x2={xOf(t)} y1={M.t} y2={M.t + ph} stroke="#FFFFFF" strokeOpacity="0.045" strokeDasharray="2 5" />
                <text x={xOf(t)} y={M.t + ph + 22} textAnchor="middle" fontSize="12" fill="#6B6B72" className="ds-num">{tickUsd(t)}</text>
              </g>
            ))}

            {/* Halos behind strong reads */}
            {dots.filter((d) => Math.abs(d.r.positioning) >= 60 && !d.noWallets).map((d) => (
              <circle key={`h${d.r.coin}`} cx={d.x} cy={d.y} r={d.rad * 2.6} fill={`url(#halo${dotColor(d.r.positioning).slice(1)})`} />
            ))}

            {/* Dots */}
            {dots.map((d) => {
              const c = dotColor(d.r.positioning);
              const on = hover === d.r.coin;
              const dim = hover && !on;
              return d.noWallets ? (
                <circle
                  key={d.r.coin} cx={d.x} cy={d.y} r={d.rad}
                  fill="#070709" stroke={c} strokeOpacity={dim ? 0.25 : 0.6} strokeWidth="1.3"
                />
              ) : (
                <circle
                  key={d.r.coin} cx={d.x} cy={d.y} r={d.rad}
                  fill={c} fillOpacity={dotAlpha(d.r.positioning) * (dim ? 0.45 : 1)}
                  stroke="#070709" strokeWidth="1.5"
                />
              );
            })}

            {/* Labels */}
            {labels.map((l) => (
              <text
                key={`l${l.coin}`} x={l.x} y={l.y} textAnchor={l.anchor}
                fontSize={FONT} fontWeight={600} fill="#EDEDEF"
                fillOpacity={hover && hover !== l.coin ? 0.35 : 0.92}
                style={{ paintOrder: "stroke", stroke: "#070709", strokeWidth: 3, strokeLinejoin: "round" }}
              >
                {l.fav && <tspan fill="#F5B83D">★ </tspan>}
                {l.coin}
              </text>
            ))}

            {/* Hover ring */}
            {hv && <circle cx={hv.x} cy={hv.y} r={hv.rad + 3} fill="none" stroke="#EDEDEF" strokeWidth="1.5" pointerEvents="none" />}
          </svg>
        )}

        {hv && <HoverCard d={hv} w={w} h={h} fav={favs.includes(hv.r.coin)} fund={fund} />}
      </div>
    </div>
  );
}

function HoverCard({ d, w, h, fav, fund }: { d: Dot; w: number; h: number; fav: boolean; fund: FundUnit }) {
  const CW = 264, CH = 262;
  const left = d.x + d.rad + 16 + CW > w - 8 ? d.x - d.rad - 16 - CW : d.x + d.rad + 16;
  const top = Math.max(8, Math.min(h - CH - 8, d.y - CH / 2));
  const r = d.r;
  const row = (k: string, v: React.ReactNode) => (
    <div className="flex items-baseline justify-between gap-4 h-[26px]">
      <span className="text-txt-muted">{k}</span>
      <span className="ds-num text-right">{v}</span>
    </div>
  );
  return (
    <div
      className="pointer-events-none absolute z-20 rounded-xl border border-border-strong bg-elevated shadow-2xl px-4 py-3 text-[13px]"
      style={{ left, top, width: CW }}
    >
      <div className="flex items-center gap-2.5 mb-2">
        <TokenIcon symbol={r.coin} size={22} />
        <span className="text-[14.5px] font-semibold text-txt-primary">{r.coin}</span>
        {fav && <Star weight="fill" className="w-3.5 h-3.5 text-warning" />}
        <span className="ml-auto ds-num text-txt-primary">{price(r.price)}</span>
        <span className="ds-num"><Pct v={r.chg24h} /></span>
      </div>
      <div className="h-px bg-border mb-1.5" />
      {row("Positioning", (
        <span className={cn("font-semibold", r.positioning >= 20 ? "text-[#0ECB81]" : r.positioning <= -20 ? "text-[#F6465D]" : "text-txt-secondary")}>
          {r.positioning > 0 ? "+" : ""}{r.positioning}
        </span>
      ))}
      {row("Sharps", <Lean net={r.sharpsNet} n={r.sharpsN} />)}
      {row("Donors", <Lean net={r.donorsNet} n={r.donorsN} />)}
      {row("vs mkt", signed(r.relative))}
      {row(`Funding ${fund === "apr" ? "APR" : fund}`, <span className="text-txt-secondary">{fundingText(r, fund)}</span>)}
      {row("Open interest", <span className="text-txt-primary">{usd(r.oiUsd)}</span>)}
      {row("Volume 24h", <span className="text-txt-primary">{usd(r.volume24h)}</span>)}
      <p className="mt-1.5 text-[12px] text-txt-muted">Click to open in the Terminal</p>
    </div>
  );
}
