"use client";
// Small visuals for the Volatility stat tiles: one per tile, ~24px tall, same muted
// labels everywhere. Colours follow the page: violet = implied vol, blue = realised,
// orange = puts, cyan = calls.

const MONO = "ds-num text-[11px] text-txt-muted";
const IV_C = "#B26BFF", RV_C = "#4C8DFF", PUT_C = "#F0643C", CALL_C = "#2BD4D9";
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** Where a value sits between a low and a high (DVOL's past year). */
export function RangeMeter({ at, lo, hi }: { at: number; lo: string; hi: string }) {
  return (
    <div className={`flex items-center gap-2 ${MONO}`}>
      <span>{lo}</span>
      <span className="relative flex-1 h-[4px] rounded-full bg-white/[0.08]">
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${at}%`, background: `linear-gradient(90deg, ${IV_C}40, ${IV_C}cc)` }} />
        <span className="absolute top-1/2 h-[10px] w-[10px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#E8DAFF] shadow-[0_0_8px_rgba(178,107,255,0.8)]" style={{ left: `${at}%` }} />
      </span>
      <span>{hi}</span>
    </div>
  );
}

/** Realised vol over three windows, plus implied as a marker for comparison. */
export function WindowBars({ items, mark }: { items: { label: string; v: number | null }[]; mark?: { label: string; v: number } | null }) {
  const max = Math.max(1, ...items.map((i) => i.v ?? 0), mark?.v ?? 0) * 1.1;
  return (
    <div className="grid grid-cols-3 gap-3">
      {items.map((i) => (
        <div key={i.label} className="min-w-0">
          <div className={`flex justify-between ${MONO}`}><span>{i.label}</span><span className="text-txt-secondary">{i.v != null ? i.v.toFixed(0) : "—"}</span></div>
          <div className="relative mt-1 h-[4px] rounded-full bg-white/[0.08]">
            <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${clamp01((i.v ?? 0) / max) * 100}%`, background: RV_C }} />
            {mark && <div className="absolute -top-[3px] h-[10px] w-[2px] rounded-full" style={{ left: `${clamp01(mark.v / max) * 100}%`, background: IV_C }} title={`${mark.label} ${mark.v.toFixed(1)}`} />}
          </div>
        </div>
      ))}
    </div>
  );
}

/** A signed value on a track centred at zero (IV − RV, skew). */
export function CenterBar({ v, span, neg, pos, negLabel, posLabel }: { v: number; span: number; neg: string; pos: string; negLabel: string; posLabel: string }) {
  const f = clamp01(Math.abs(v) / span) * 50;
  const c = v < 0 ? neg : pos;
  return (
    <div className={`flex items-center gap-2 ${MONO}`}>
      <span className="whitespace-nowrap">{negLabel}</span>
      <span className="relative flex-1 h-[4px] rounded-full bg-white/[0.08]">
        <span className="absolute top-[-3px] left-1/2 h-[10px] w-px bg-white/30" />
        <span className="absolute inset-y-0 rounded-full" style={{ background: c, left: v < 0 ? `${50 - f}%` : "50%", width: `${f}%`, boxShadow: `0 0 8px ${c}80` }} />
      </span>
      <span className="whitespace-nowrap">{posLabel}</span>
    </div>
  );
}

/** Puts vs calls share of open interest. */
export function SplitBar({ puts, calls }: { puts: number; calls: number }) {
  const p = puts / (puts + calls || 1);
  return (
    <div>
      <div className="flex h-[6px] rounded-full overflow-hidden gap-[2px]">
        <div style={{ width: `${p * 100}%`, background: PUT_C }} className="rounded-l-full" />
        <div style={{ width: `${(1 - p) * 100}%`, background: CALL_C }} className="rounded-r-full" />
      </div>
      <div className={`mt-1 flex justify-between ${MONO}`}><span style={{ color: PUT_C }}>Puts {Math.round(p * 100)}%</span><span style={{ color: CALL_C }}>Calls {Math.round((1 - p) * 100)}%</span></div>
    </div>
  );
}

/** The term structure as a tiny curve (√time spacing), front and back dots. */
export function TermSpark({ pts }: { pts: { days: number; iv: number }[] }) {
  if (pts.length < 2) return null;
  const W = 200, H = 26;
  const x0 = Math.sqrt(pts[0].days), x1 = Math.sqrt(pts[pts.length - 1].days);
  const lo = Math.min(...pts.map((p) => p.iv)), hi = Math.max(...pts.map((p) => p.iv));
  const span = Math.max(hi - lo, 4), mid = (hi + lo) / 2;
  const X = (d: number) => ((Math.sqrt(d) - x0) / (x1 - x0 || 1)) * (W - 8) + 4;
  const Y = (v: number) => H / 2 - ((v - mid) / span) * (H - 8);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${X(p.days).toFixed(1)},${Y(p.iv).toFixed(1)}`).join("");
  const a = pts[0], b = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-[26px] overflow-visible" preserveAspectRatio="none">
      <path d={`${d}L${X(b.days)},${H}L${X(a.days)},${H}Z`} fill={`${IV_C}22`} />
      <path d={d} fill="none" stroke={IV_C} strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
      <circle cx={X(a.days)} cy={Y(a.iv)} r={2.6} fill={IV_C} />
      <circle cx={X(b.days)} cy={Y(b.iv)} r={2.6} fill={IV_C} />
    </svg>
  );
}

/** A strike's distance from price on a ±range track (gamma, max pain). */
export function DistanceTrack({ pct, range = 10, color = "#E4E4E7" }: { pct: number; range?: number; color?: string }) {
  const f = clamp01((pct + range) / (2 * range)) * 100;
  return (
    <div className={`flex items-center gap-2 ${MONO}`}>
      <span>−{range}%</span>
      <span className="relative flex-1 h-[4px] rounded-full bg-white/[0.08]">
        <span className="absolute top-[-4px] left-1/2 -translate-x-1/2 h-[12px] w-[2px] rounded-full bg-white/45" title="price" />
        <span className="absolute inset-y-0 rounded-full bg-white/20" style={{ left: `${Math.min(50, f)}%`, width: `${Math.abs(f - 50)}%` }} />
        <span className="absolute top-1/2 h-[10px] w-[10px] -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ left: `${f}%`, background: color, boxShadow: `0 0 8px ${color}99` }} />
      </span>
      <span>+{range}%</span>
    </div>
  );
}

/** One expiry's share of all open interest: filled part = this expiry, rest = later expiries. */
export function ShareBar({ share, label }: { share: number; label: string }) {
  const p = Math.max(0, Math.min(100, share));
  return (
    <div>
      <div className="flex h-[6px] rounded-full overflow-hidden gap-[2px] bg-white/[0.06]">
        <div style={{ width: `${Math.max(p, 1.5)}%`, background: "#E4E4E7" }} className="rounded-full" />
      </div>
      <div className={`mt-1 flex justify-between ${MONO}`}><span className="text-txt-secondary">{label} {Math.round(p)}%</span><span>Later expiries {Math.round(100 - p)}%</span></div>
    </div>
  );
}
