"use client";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useSize } from "@/components/analytics/mini-chart";
import { SURFACE_COLS, type SurfaceRow } from "@/lib/vol/options";

// ════════════════════════════════════════════════════════════════
// Volatility surface — IV across every expiry (rows) and delta (columns).
// Heatmap is the readable default (values printed in each cell); 3D is a
// drag-to-rotate view of the same grid. Clicking a row picks the expiry
// the Smile panel shows. Same data as the rest of the tab (one Deribit
// book-summary call) — nothing new is fetched.
// ════════════════════════════════════════════════════════════════

const fmtExp = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const fmtDays = (d: number) => (d < 1 ? `${Math.round(d * 24)}h` : `${Math.round(d)}d`);
const MONO = "var(--font-mono, ui-monospace)";

/** Single-hue violet ramp (sequential): dark = low IV, bright = high IV. */
const STOPS: [number, [number, number, number]][] = [
  [0, [0x1d, 0x17, 0x2a]],
  [0.45, [0x5b, 0x37, 0x9c]],
  [0.8, [0xb2, 0x6b, 0xff]],
  [1, [0xe8, 0xda, 0xff]],
];
export function ivColor(t: number): string {
  const x = Math.max(0, Math.min(1, t));
  for (let i = 1; i < STOPS.length; i++) {
    const [t1, c1] = STOPS[i];
    const [t0, c0] = STOPS[i - 1];
    if (x <= t1) {
      const w = (x - t0) / (t1 - t0);
      return `rgb(${c0.map((v, k) => Math.round(v + (c1[k] - v) * w)).join(",")})`;
    }
  }
  return "rgb(232,218,255)";
}
const RAMP_CSS = `linear-gradient(90deg, ${STOPS.map(([t]) => `${ivColor(t)} ${t * 100}%`).join(", ")})`;

export function surfaceRange(grid: SurfaceRow[]): [number, number] {
  const all = grid.flatMap((r) => r.iv.filter((v): v is number => v != null));
  if (!all.length) return [0, 1];
  const lo = Math.min(...all), hi = Math.max(...all);
  return [lo, hi > lo ? hi : lo + 1];
}

/** One-line read: where the richest vol sits on the surface. */
export function surfaceRead(grid: SurfaceRow[]): string | null {
  let best: { v: number; r: SurfaceRow; c: number } | null = null;
  for (const r of grid) r.iv.forEach((v, c) => { if (v != null && (!best || v > best.v)) best = { v, r, c }; });
  if (!best) return null;
  const b = best as { v: number; r: SurfaceRow; c: number };
  return `Richest vol: ${SURFACE_COLS[b.c].label} · ${fmtExp(b.r.expiry)} (${b.v.toFixed(1)}%)`;
}

export function SurfaceToggle({ mode, setMode }: { mode: "heat" | "3d"; setMode: (m: "heat" | "3d") => void }) {
  return (
    <div className="flex items-center h-7 rounded-lg border border-border-strong p-0.5">
      {([["heat", "Heatmap"], ["3d", "3D"]] as const).map(([m, label]) => (
        <button key={m} onClick={() => setMode(m)}
          className={cn("h-full px-2.5 rounded-md text-[12px] font-medium", mode === m ? "bg-elevated-2 text-sel" : "text-txt-muted hover:text-txt-primary")}>
          {label}
        </button>
      ))}
    </div>
  );
}

// ─── Heatmap ────────────────────────────────────────────────────

export function SurfaceHeatmap({ grid, selected, onSelect }: { grid: SurfaceRow[]; selected: number | null; onSelect: (expiry: number) => void }) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const [hov, setHov] = useState<{ r: number; c: number } | null>(null);
  const [lo, hi] = surfaceRange(grid);
  const LW = 110, RW = 80, HEAD = 20, FOOT = 24;
  const pw = Math.max(1, w - LW - RW), ph = Math.max(1, h - HEAD - FOOT);
  const cw = pw / SURFACE_COLS.length, rh = ph / grid.length;
  const fs = Math.min(13, Math.max(9.5, rh * 0.45));
  const tip = hov ? { row: grid[hov.r], v: grid[hov.r].iv[hov.c], col: SURFACE_COLS[hov.c] } : null;

  return (
    <div ref={ref} className="relative h-full select-none" onMouseLeave={() => setHov(null)}>
      {w > 0 && h > 0 && (
        <svg width={w} height={h} className="block absolute inset-0">
          {SURFACE_COLS.map((c, i) => (
            <text key={c.label} x={LW + cw * i + cw / 2} y={13} textAnchor="middle" fontSize={11} fontFamily={MONO}
              className={c.type == null ? "fill-[#D4D4D8]" : "fill-[#8A8A91]"}>{c.label}</text>
          ))}
          <text x={LW + pw + RW - 4} y={13} textAnchor="end" fontSize={11} className="fill-[#8A8A91]">±1σ move</text>
          {grid.map((r, ri) => {
            const y = HEAD + rh * ri;
            const sel = r.expiry === selected;
            return (
              <g key={r.expiry} className="cursor-pointer" onClick={() => onSelect(r.expiry)}>
                <text x={4} y={y + rh / 2 + 4} fontSize={fs} fontFamily={MONO} className={sel ? "fill-[#F4F4F5]" : "fill-[#A1A1AA]"}>
                  {fmtExp(r.expiry)} <tspan className="fill-[#6B6B73]">{fmtDays(r.days)}</tspan>
                </text>
                {r.iv.map((v, ci) => {
                  const t = v == null ? 0 : (v - lo) / (hi - lo);
                  const dim = hov != null && hov.r !== ri && hov.c !== ci;
                  return (
                    <g key={ci} onMouseEnter={() => setHov({ r: ri, c: ci })}>
                      <rect x={LW + cw * ci + 1} y={y + 1} width={Math.max(0, cw - 2)} height={Math.max(0, rh - 2)} rx={3}
                        fill={v == null ? "rgba(255,255,255,0.03)" : ivColor(t)} opacity={dim ? 0.7 : 1} />
                      {v != null && rh >= 13 && cw >= 34 && (
                        <text x={LW + cw * ci + cw / 2} y={y + rh / 2 + fs * 0.36} textAnchor="middle" fontSize={fs} fontFamily={MONO}
                          fill={t > 0.62 ? "#121016" : "#E4E4E7"} pointerEvents="none">{v.toFixed(1)}</text>
                      )}
                    </g>
                  );
                })}
                <text x={LW + pw + RW - 4} y={y + rh / 2 + 4} textAnchor="end" fontSize={fs} fontFamily={MONO} className="fill-[#C2C2C8]">
                  {r.move != null ? `±${r.move.toFixed(1)}%` : "—"}
                </text>
                {sel && <rect x={LW} y={y + 0.5} width={pw} height={Math.max(0, rh - 1)} rx={3.5} fill="none" stroke="#F4F4F5" strokeOpacity={0.85} strokeWidth={1.25} pointerEvents="none" />}
              </g>
            );
          })}
        </svg>
      )}
      {/* Scale */}
      <div className="absolute bottom-0.5 flex items-center gap-2 ds-num text-[11px] text-txt-muted" style={{ left: LW, width: pw }}>
        <span>{lo.toFixed(0)}%</span>
        <span className="flex-1 h-[6px] rounded-full" style={{ background: RAMP_CSS }} />
        <span>{hi.toFixed(0)}%</span>
      </div>
      {tip && (
        <div className="pointer-events-none absolute top-6 right-3 ds-num text-[11.5px] bg-elevated-2 rounded px-2 py-1 leading-[1.5] shadow-lg">
          <div className="text-txt-secondary">{fmtExp(tip.row.expiry)} · {fmtDays(tip.row.days)} · {tip.col.label}</div>
          <div className="text-txt-primary">IV {tip.v != null ? `${tip.v.toFixed(1)}%` : "no quote"}</div>
          {tip.row.move != null && <div className="text-txt-muted">±{tip.row.move.toFixed(1)}% priced to expiry</div>}
        </div>
      )}
    </div>
  );
}

// ─── 3D ─────────────────────────────────────────────────────────

export function Surface3D({ grid }: { grid: SurfaceRow[] }) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const cv = useRef<HTMLCanvasElement>(null);
  const [rot, setRot] = useState({ yaw: -0.65, pitch: 0.6 });
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

  useEffect(() => {
    const c = cv.current;
    if (!c || w <= 0 || h <= 0 || grid.length < 2) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = w * dpr; c.height = h * dpr;
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const [lo, hi] = surfaceRange(grid);
    const nC = SURFACE_COLS.length;
    const sd0 = Math.sqrt(grid[0].days), sd1 = Math.sqrt(grid[grid.length - 1].days);
    const X = (ci: number) => (ci / (nC - 1)) * 2 - 1;
    const Y = (ri: number) => (sd1 > sd0 ? ((Math.sqrt(grid[ri].days) - sd0) / (sd1 - sd0)) * 2 - 1 : 0);
    const Z = (v: number) => ((v - lo) / (hi - lo)) * 1.1;
    const cy = Math.cos(rot.yaw), sy = Math.sin(rot.yaw), cp = Math.cos(rot.pitch), sp = Math.sin(rot.pitch);
    const s = Math.min(w * 0.34, h * 0.42);
    const ox = w / 2, oy = h * 0.58;
    const P = (x: number, y: number, z: number) => {
      const xr = x * cy - y * sy, yr = x * sy + y * cy;
      return { sx: ox + xr * s, sy: oy - (z - 0.55) * cp * s - yr * sp * s, d: yr * cp - (z - 0.55) * sp };
    };

    // Floor outline
    g.setLineDash([3, 3]);
    g.strokeStyle = "rgba(255,255,255,0.14)";
    g.beginPath();
    [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].forEach(([x, y], i) => { const p = P(x, y, 0); if (i) g.lineTo(p.sx, p.sy); else g.moveTo(p.sx, p.sy); });
    g.stroke();
    g.setLineDash([]);

    // Quads, painter's order (far first)
    const quads: { pts: ReturnType<typeof P>[]; v: number; d: number }[] = [];
    for (let ri = 0; ri < grid.length - 1; ri++) {
      for (let ci = 0; ci < nC - 1; ci++) {
        const vs = [grid[ri].iv[ci], grid[ri].iv[ci + 1], grid[ri + 1].iv[ci + 1], grid[ri + 1].iv[ci]];
        if (vs.some((v) => v == null)) continue;
        const [a, b, cc, d] = vs as number[];
        const pts = [P(X(ci), Y(ri), Z(a)), P(X(ci + 1), Y(ri), Z(b)), P(X(ci + 1), Y(ri + 1), Z(cc)), P(X(ci), Y(ri + 1), Z(d))];
        quads.push({ pts, v: (a + b + cc + d) / 4, d: pts.reduce((m, p) => m + p.d, 0) / 4 });
      }
    }
    quads.sort((a, b) => b.d - a.d);
    for (const q of quads) {
      g.beginPath();
      q.pts.forEach((p, i) => (i ? g.lineTo(p.sx, p.sy) : g.moveTo(p.sx, p.sy)));
      g.closePath();
      g.fillStyle = ivColor((q.v - lo) / (hi - lo));
      g.fill();
      g.strokeStyle = "rgba(8,8,10,0.55)";
      g.lineWidth = 1;
      g.stroke();
    }

    // Axis labels: deltas along the nearest expiry, expiries along the put wing.
    g.font = `11px ${getComputedStyle(c).getPropertyValue("--font-mono") || "ui-monospace"}`;
    g.fillStyle = "#8A8A91";
    g.textAlign = "center";
    SURFACE_COLS.forEach((col, ci) => { const p = P(X(ci), -1.18, 0); g.fillText(col.label, p.sx, p.sy + 4); });
    g.textAlign = "right";
    const every = Math.max(1, Math.ceil(grid.length / 5));
    grid.forEach((r, ri) => {
      if (ri % every && ri !== grid.length - 1) return;
      const p = P(-1.12, Y(ri), 0);
      g.fillText(`${fmtExp(r.expiry)}`, p.sx, p.sy + 4);
    });
  }, [grid, w, h, rot]);

  return (
    <div ref={ref} className="relative h-full cursor-grab active:cursor-grabbing select-none touch-none"
      onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, ...rot }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        setRot({ yaw: d.yaw + (e.clientX - d.x) * 0.008, pitch: Math.max(0.15, Math.min(1.35, d.pitch + (e.clientY - d.y) * 0.006)) });
      }}
      onPointerUp={() => { drag.current = null; }}
      onDoubleClick={() => setRot({ yaw: -0.65, pitch: 0.6 })}>
      <canvas ref={cv} style={{ width: w, height: h }} className="block absolute inset-0" />
      <div className="absolute bottom-1 right-2 text-[11px] text-txt-muted pointer-events-none">Drag to rotate · double-click to reset</div>
    </div>
  );
}
