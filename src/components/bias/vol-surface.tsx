"use client";
import { useCallback, useEffect, useRef, useState } from "react";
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

/** Colour range: 5th–85th percentile, so one rich wing doesn't flatten the rest. Cells past it saturate. */
export function colorRange(grid: SurfaceRow[]): [number, number] {
  const all = grid.flatMap((r) => r.iv.filter((v): v is number => v != null)).sort((a, b) => a - b);
  if (all.length < 4) return surfaceRange(grid);
  const q = (f: number) => all[Math.min(all.length - 1, Math.max(0, Math.round(f * (all.length - 1))))];
  const lo = q(0.05), hi = q(0.85);
  return hi > lo ? [lo, hi] : surfaceRange(grid);
}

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

export function SurfaceHeatmap({ grid, selected, onSelect, onPeek }: { grid: SurfaceRow[]; selected: number | null; onSelect: (expiry: number) => void; onPeek?: (expiry: number | null) => void }) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const [hov, setHov] = useState<{ r: number; c: number } | null>(null);
  const [lo, hi] = colorRange(grid);
  const LW = 110, RW = 80, HEAD = 20, FOOT = 24;
  const pw = Math.max(1, w - LW - RW), ph = Math.max(1, h - HEAD - FOOT);
  const cw = pw / SURFACE_COLS.length, rh = ph / grid.length;
  const fs = Math.min(13, Math.max(9.5, rh * 0.45));
  const tip = hov ? { row: grid[hov.r], v: grid[hov.r].iv[hov.c], col: SURFACE_COLS[hov.c] } : null;

  return (
    <div ref={ref} className="relative h-full select-none" onMouseLeave={() => { setHov(null); onPeek?.(null); }}>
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
              <g key={r.expiry} className="cursor-pointer" onClick={() => { onSelect(r.expiry); onPeek?.(null); }}>
                <text x={4} y={y + rh / 2 + 4} fontSize={fs} fontFamily={MONO} className={sel ? "fill-[#F4F4F5]" : "fill-[#A1A1AA]"}>
                  {fmtExp(r.expiry)} <tspan className="fill-[#6B6B73]">{fmtDays(r.days)}</tspan>
                </text>
                {r.iv.map((v, ci) => {
                  const t = v == null ? 0 : (v - lo) / (hi - lo);
                  const dim = hov != null && hov.r !== ri && hov.c !== ci;
                  return (
                    <g key={ci} onMouseEnter={() => { setHov({ r: ri, c: ci }); onPeek?.(r.expiry); }}>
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
        <span>≤{lo.toFixed(0)}%</span>
        <span className="flex-1 h-[6px] rounded-full" style={{ background: RAMP_CSS }} />
        <span>{hi.toFixed(0)}%+</span>
      </div>
      {tip && (
        <div className="pointer-events-none absolute ds-num text-[11.5px] bg-elevated-2 rounded px-2 py-1 leading-[1.5] shadow-lg whitespace-nowrap"
          style={{
            // Beside the hovered cell: right of it, or left when near the right edge; never over it.
            ...(LW + cw * (hov!.c + 1) + 200 < w ? { left: LW + cw * (hov!.c + 1) + 6 } : { right: w - (LW + cw * hov!.c) + 6 }),
            top: Math.max(0, Math.min(h - 70, HEAD + rh * hov!.r + rh / 2 - 30)),
          }}>
          <div className="text-txt-secondary">{fmtExp(tip.row.expiry)} · {fmtDays(tip.row.days)} · {tip.col.label}</div>
          <div className="text-txt-primary">IV {tip.v != null ? `${tip.v.toFixed(1)}%` : "no quote"}</div>
          {tip.row.move != null && <div className="text-txt-muted">±{tip.row.move.toFixed(1)}% priced to expiry</div>}
        </div>
      )}
    </div>
  );
}

// ─── 3D ─────────────────────────────────────────────────────────
// Canvas 2D renderer, no 3D library: smoothed mesh (Catmull-Rom, 4× per cell),
// colour = IV, shading = simple light, painter's order. Axis box with IV
// gridlines on the back walls, labels on the near edges, auto-fit to the tile.

const SUB = 4;
const ZH = 1.0; // surface height in world units (x, y span −1..1)
const XS = 1.55; // stretch the delta axis so the surface uses the wide tile

/** Fill nulls along each column (same delta) from neighbouring expiries, then along the row. */
function filled(grid: SurfaceRow[]): number[][] {
  const out = grid.map((r) => r.iv.slice());
  const nR = out.length, nC = SURFACE_COLS.length;
  for (let c = 0; c < nC; c++) {
    for (let r = 0; r < nR; r++) {
      if (out[r][c] != null) continue;
      let a = r - 1, b = r + 1;
      while (a >= 0 && out[a][c] == null) a--;
      while (b < nR && out[b][c] == null) b++;
      const va = a >= 0 ? out[a][c] : null, vb = b < nR ? out[b][c] : null;
      out[r][c] = va != null && vb != null ? va + ((vb - va) * (r - a)) / (b - a) : va ?? vb;
    }
  }
  for (const row of out) for (let c = 0; c < nC; c++) {
    if (row[c] != null) continue;
    const near = row.map((v, i) => ({ v, d: Math.abs(i - c) })).filter((p) => p.v != null).sort((p, q) => p.d - q.d)[0];
    row[c] = near?.v ?? 0;
  }
  return out as number[][];
}

/** Catmull-Rom, clamped between the two middle points so it never ripples past the data. */
const cr = (p0: number, p1: number, p2: number, p3: number, t: number) => {
  const v = 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  return Math.max(Math.min(p1, p2), Math.min(Math.max(p1, p2), v));
};

function niceTicks(lo: number, hi: number, n = 4): number[] {
  const raw = (hi - lo) / n;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
  return out;
}

const DEFAULT_ROT = { yaw: -0.5, pitch: 0.42 };

let surfaceIntroPlayed = false;

export function Surface3D({ grid, selected, onSelect, onPeek }: { grid: SurfaceRow[]; selected?: number | null; onSelect?: (expiry: number) => void; onPeek?: (expiry: number | null) => void }) {
  const [ref, w, h] = useSize<HTMLDivElement>();
  const cv = useRef<HTMLCanvasElement>(null);
  const [rot, setRot] = useState({ ...DEFAULT_ROT, yaw: DEFAULT_ROT.yaw - 0.9 }); // intro turns into DEFAULT_ROT
  const [hover, setHover] = useState<{ r: number; c: number; x: number; y: number } | null>(null);
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number; lx: number; lt: number; v: number; moved: boolean } | null>(null);
  const spin = useRef<number | null>(null);
  const verts = useRef<{ r: number; c: number; sx: number; sy: number }[]>([]);
  // Zoom (k ≥ 1) towards the cursor, eased. Wheel zooms only after the surface is clicked/dragged
  // (until the pointer leaves) so page scroll isn't hijacked; a trackpad pinch (ctrl+wheel) always zooms.
  const [view, setView] = useState({ k: 1, tx: 0, ty: 0 });
  const target = useRef({ k: 1, tx: 0, ty: 0 });
  const cur = useRef({ k: 1, tx: 0, ty: 0 }); // mutated only in the animation step
  const ease = useRef<number | null>(null);
  const active = useRef(false);
  const [hint, setHint] = useState(false);
  const hintT = useRef<ReturnType<typeof setTimeout> | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const setRefs = useCallback((el: HTMLDivElement | null) => { box.current = el; ref(el); }, [ref]); // stable, or React re-runs it every render

  const animate = () => {
    if (ease.current) return;
    const step = () => {
      const c = cur.current, g = target.current;
      const n = { k: c.k + (g.k - c.k) * 0.28, tx: c.tx + (g.tx - c.tx) * 0.28, ty: c.ty + (g.ty - c.ty) * 0.28 };
      const done = Math.abs(n.k - g.k) < 0.002 && Math.abs(n.tx - g.tx) < 0.3 && Math.abs(n.ty - g.ty) < 0.3;
      cur.current = done ? { ...g } : n;
      setView(cur.current);
      ease.current = done ? null : requestAnimationFrame(step);
    };
    ease.current = requestAnimationFrame(step);
  };
  const resetView = () => { target.current = { k: 1, tx: 0, ty: 0 }; animate(); };

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !active.current) {
        setHint(true);
        if (hintT.current) clearTimeout(hintT.current);
        hintT.current = setTimeout(() => setHint(false), 1400);
        return; // let the page scroll
      }
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      const g = target.current;
      const k = Math.max(1, Math.min(5, g.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))));
      if (k === 1) { target.current = { k: 1, tx: 0, ty: 0 }; }
      else target.current = { k, tx: mx - ((mx - g.tx) * k) / g.k, ty: my - ((my - g.ty) * k) / g.k };
      animate();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  useEffect(() => () => { if (ease.current) cancelAnimationFrame(ease.current); if (hintT.current) clearTimeout(hintT.current); }, []);
  useEffect(() => { onPeek?.(hover ? grid[hover.r]?.expiry ?? null : null); }, [hover, grid, onPeek]);

  useEffect(() => () => { if (spin.current) cancelAnimationFrame(spin.current); }, []);

  // Rise from flat on open (skipped with reduced motion).
  const [rise, setRise] = useState(0);
  const introOver = useRef(false); // set when the user grabs the surface
  useEffect(() => {
    // The rise + quarter turn plays once per page load, not every time the 3D view reopens.
    const instant = surfaceIntroPlayed || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const t0 = performance.now();
    let id = 0;
    const TURN = 0.9, TURN_MS = 2200; // ~a quarter turn into the default angle
    const step = (t: number) => {
      const p = instant ? 1 : Math.min(1, (t - t0) / 1000);
      setRise(1 - Math.pow(1 - p, 3));
      if (p >= 1) surfaceIntroPlayed = true;
      const q = instant ? 1 : Math.min(1, (t - t0) / TURN_MS);
      if (!introOver.current) setRot((r) => ({ ...r, yaw: DEFAULT_ROT.yaw - TURN * Math.pow(1 - q, 3) }));
      if (p < 1 || (q < 1 && !introOver.current)) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const c = cv.current;
    if (!c || w <= 0 || h <= 0 || grid.length < 2) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const V = filled(grid);
    const nR = V.length, nC = SURFACE_COLS.length;
    const [lo0, hi0] = surfaceRange(grid);
    const [clo, chi] = colorRange(grid);
    const ticks = niceTicks(lo0, hi0);
    const zlo = Math.min(lo0, ticks[0] ?? lo0), zhi = Math.max(hi0, ticks[ticks.length - 1] ?? hi0);
    const sd0 = Math.sqrt(grid[0].days), sd1 = Math.sqrt(grid[nR - 1].days);
    const Xc = (ci: number) => (ci / (nC - 1)) * 2 - 1;
    const Yr = (ri: number) => {
      // fractional row → sqrt(days) position
      const i = Math.max(0, Math.min(nR - 1, Math.floor(ri))), j = Math.min(nR - 1, i + 1), f = ri - i;
      const sd = Math.sqrt(grid[i].days) * (1 - f) + Math.sqrt(grid[j].days) * f;
      return sd1 > sd0 ? ((sd - sd0) / (sd1 - sd0)) * 2 - 1 : 0;
    };
    const Z = (v: number) => ((v - zlo) / (zhi - zlo || 1)) * ZH * rise;

    // Camera
    const cy = Math.cos(rot.yaw), sy = Math.sin(rot.yaw), cp = Math.cos(rot.pitch), sp = Math.sin(rot.pitch);
    const raw = (x: number, y: number, z: number) => {
      const xs = x * XS, xr = xs * cy - y * sy, yr = xs * sy + y * cy, zc = z - ZH / 2;
      return { u: xr, v: -(zc * cp + yr * sp), d: yr * cp - zc * sp };
    };
    // Fit the box (+ label margin) into the tile
    const corners: [number, number, number][] = [];
    for (const x of [-1.12, 1.12]) for (const y of [-1.18, 1.18]) for (const z of [0, ZH]) corners.push([x, y, z]);
    const pr = corners.map(([x, y, z]) => raw(x, y, z));
    const u0 = Math.min(...pr.map((p) => p.u)), u1 = Math.max(...pr.map((p) => p.u));
    const v0 = Math.min(...pr.map((p) => p.v)), v1 = Math.max(...pr.map((p) => p.v));
    const pad = 18;
    const S = Math.min((w - pad * 2) / (u1 - u0), (h - pad * 2 - 16) / (v1 - v0));
    const ox = w / 2 - ((u0 + u1) / 2) * S, oy = (h - 16) / 2 - ((v0 + v1) / 2) * S;
    const P = (x: number, y: number, z: number) => { const p = raw(x, y, z); return { sx: (ox + p.u * S) * view.k + view.tx, sy: (oy + p.v * S) * view.k + view.ty, d: p.d }; };
    const line = (a: { sx: number; sy: number }, b: { sx: number; sy: number }) => { g.beginPath(); g.moveTo(a.sx, a.sy); g.lineTo(b.sx, b.sy); g.stroke(); };

    // Which walls are at the back
    const xf = P(-1, 0, ZH / 2).d > P(1, 0, ZH / 2).d ? -1 : 1, xn = -xf;
    const yf = P(0, -1, ZH / 2).d > P(0, 1, ZH / 2).d ? -1 : 1, yn = -yf;

    // Floor + back walls
    const quad = (pts: { sx: number; sy: number }[], fill: string) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.sx, p.sy) : g.moveTo(p.sx, p.sy))); g.closePath(); g.fillStyle = fill; g.fill(); };
    quad([P(-1, -1, 0), P(1, -1, 0), P(1, 1, 0), P(-1, 1, 0)], "rgba(255,255,255,0.018)");
    quad([P(xf, -1, 0), P(xf, 1, 0), P(xf, 1, ZH), P(xf, -1, ZH)], "rgba(255,255,255,0.014)");
    quad([P(-1, yf, 0), P(1, yf, 0), P(1, yf, ZH), P(-1, yf, ZH)], "rgba(255,255,255,0.014)");
    g.lineWidth = 1;
    g.strokeStyle = "rgba(255,255,255,0.06)";
    for (let ci = 0; ci < nC; ci++) { line(P(Xc(ci), -1, 0), P(Xc(ci), 1, 0)); line(P(Xc(ci), yf, 0), P(Xc(ci), yf, ZH)); }
    for (let ri = 0; ri < nR; ri++) { line(P(-1, Yr(ri), 0), P(1, Yr(ri), 0)); line(P(xf, Yr(ri), 0), P(xf, Yr(ri), ZH)); }
    for (const t of ticks) {
      g.strokeStyle = "rgba(255,255,255,0.09)";
      const z = Z(t);
      line(P(xf, -1, z), P(xf, 1, z));
      line(P(-1, yf, z), P(1, yf, z));
    }
    g.strokeStyle = "rgba(255,255,255,0.16)";
    line(P(xf, yf, 0), P(xf, yf, ZH));
    [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].reduce((a, b) => { line(P(a[0], a[1], 0), P(b[0], b[1], 0)); return b; });

    // Smoothed mesh
    const at = (r: number, c: number) => V[Math.max(0, Math.min(nR - 1, r))][Math.max(0, Math.min(nC - 1, c))];
    const fr = (nR - 1) * SUB + 1, fc = (nC - 1) * SUB + 1;
    const fine: number[][] = [];
    for (let i = 0; i < fr; i++) {
      const r = Math.floor(i / SUB), tr = (i % SUB) / SUB;
      const row: number[] = [];
      for (let j = 0; j < fc; j++) {
        const cc = Math.floor(j / SUB), tc = (j % SUB) / SUB;
        const col = (rr: number) => cr(at(rr, cc - 1), at(rr, cc), at(rr, cc + 1), at(rr, cc + 2), tc);
        row.push(cr(col(r - 1), col(r), col(r + 1), col(r + 2), tr));
      }
      fine.push(row);
    }
    const W = (i: number, j: number) => ({ x: Xc(j / SUB), y: Yr(i / SUB), z: Z(fine[i][j]) });
    const L = (() => { const l = [-0.45, -0.6, 0.66]; const n = Math.hypot(...l); return l.map((x) => x / n); })();
    const quads: { p: ReturnType<typeof P>[]; v: number; d: number; shade: number; i: number; j: number }[] = [];
    for (let i = 0; i < fr - 1; i++) for (let j = 0; j < fc - 1; j++) {
      const a = W(i, j), b = W(i, j + 1), c2 = W(i + 1, j + 1), d = W(i + 1, j);
      const e1 = [c2.x - a.x, c2.y - a.y, c2.z - a.z], e2 = [d.x - b.x, d.y - b.y, d.z - b.z];
      let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const nl = Math.hypot(...n) || 1; n = n.map((x) => x / nl);
      if (n[2] < 0) n = n.map((x) => -x);
      const shade = 0.78 + 0.42 * Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
      const p = [P(a.x, a.y, a.z), P(b.x, b.y, b.z), P(c2.x, c2.y, c2.z), P(d.x, d.y, d.z)];
      quads.push({ p, v: (fine[i][j] + fine[i][j + 1] + fine[i + 1][j + 1] + fine[i + 1][j]) / 4, d: p.reduce((m, q) => m + q.d, 0) / 4, shade, i, j });
    }
    quads.sort((a, b) => b.d - a.d);
    const rgb = (t: number) => ivColor(t).match(/\d+/g)!.map(Number);
    for (const q of quads) {
      const [r0, g0, b0] = rgb(0.32 + 0.68 * Math.max(0, Math.min(1, (q.v - clo) / (chi - clo))));
      const k = (x: number) => Math.min(255, Math.round(x * q.shade));
      const col = `rgb(${k(r0)},${k(g0)},${k(b0)})`;
      g.beginPath();
      q.p.forEach((p, k) => (k ? g.lineTo(p.sx, p.sy) : g.moveTo(p.sx, p.sy)));
      g.closePath();
      g.fillStyle = col; g.strokeStyle = col; g.lineWidth = 0.6;
      g.fill(); g.stroke(); // stroke in fill colour hides seams
      // Real grid lines (expiries / deltas) drawn with their quad so they hide correctly
      g.strokeStyle = "rgba(12,10,20,0.35)"; g.lineWidth = 1;
      if (q.i % SUB === 0) line(q.p[0], q.p[1]);
      if (q.j % SUB === 0) line(q.p[0], q.p[3]);
      if (q.i === fr - 2) line(q.p[3], q.p[2]);
      if (q.j === fc - 2) line(q.p[1], q.p[2]);
    }

    // Hover: highlight that expiry's smile across the surface
    const vs: typeof verts.current = [];
    for (let ri = 0; ri < nR; ri++) for (let ci = 0; ci < nC; ci++) { const p = P(Xc(ci), Yr(ri), Z(V[ri][ci])); vs.push({ r: ri, c: ci, sx: p.sx, sy: p.sy }); }
    verts.current = vs;
    const selR = grid.findIndex((r) => r.expiry === selected);
    if (selR >= 0 && (!hover || hover.r !== selR)) {
      g.strokeStyle = "rgba(255,255,255,0.55)"; g.lineWidth = 1.25; g.setLineDash([4, 3]);
      g.beginPath();
      for (let j = 0; j < fc; j++) { const p = P(Xc(j / SUB), Yr(selR), Z(fine[selR * SUB][j])); if (j) g.lineTo(p.sx, p.sy); else g.moveTo(p.sx, p.sy); }
      g.stroke(); g.setLineDash([]);
    }
    if (hover) {
      g.strokeStyle = "rgba(255,255,255,0.9)"; g.lineWidth = 1.5;
      g.beginPath();
      for (let j = 0; j < fc; j++) { const p = P(Xc(j / SUB), Yr(hover.r), Z(fine[hover.r * SUB][j])); if (j) g.lineTo(p.sx, p.sy); else g.moveTo(p.sx, p.sy); }
      g.stroke();
      const p = P(Xc(hover.c), Yr(hover.r), Z(V[hover.r][hover.c]));
      g.fillStyle = "#fff"; g.beginPath(); g.arc(p.sx, p.sy, 3.5, 0, Math.PI * 2); g.fill();
    }

    // Labels
    const mono = (getComputedStyle(c).getPropertyValue("--font-mono").trim() || "ui-monospace");
    g.font = `11px ${mono}`;
    g.textBaseline = "middle";
    const out = (x: number, y: number, ex: number, ey: number, k = 16) => {
      const a = P(x, y, 0), b = P(x + ex, y + ey, 0);
      const dx = b.sx - a.sx, dy = b.sy - a.sy, n = Math.hypot(dx, dy) || 1;
      return { sx: a.sx + (dx / n) * k, sy: a.sy + (dy / n) * k, dx: dx / n };
    };
    // Deltas along the near expiry edge
    g.fillStyle = "#8A8A91";
    SURFACE_COLS.forEach((col, ci) => {
      const p = out(Xc(ci), yn, 0, yn);
      g.textAlign = p.dx > 0.35 ? "left" : p.dx < -0.35 ? "right" : "center";
      g.fillStyle = col.type == null ? "#D4D4D8" : "#8A8A91";
      g.fillText(col.label, p.sx, p.sy);
    });
    // Expiries along the near delta edge, skipping ones that would collide
    g.fillStyle = "#8A8A91";
    const order = [...grid.keys()];
    const placed: { sx: number; sy: number }[] = [];
    for (const ri of [order[0], order[order.length - 1], ...order.slice(1, -1)]) {
      const p = out(xn, Yr(ri), xn, 0);
      if (placed.some((q) => Math.abs(q.sy - p.sy) < 14 && Math.abs(q.sx - p.sx) < 70)) continue;
      placed.push(p);
      g.textAlign = p.dx < 0 ? "right" : "left";
      g.fillText(fmtExp(grid[ri].expiry), p.sx, p.sy);
    }
    // IV ticks on the outer vertical edge of a back wall
    const cand = [P(xf, yn, 0), P(xn, yf, 0)];
    const edge = cand[0].sx < cand[1].sx ? { x: xf, y: yn } : { x: xn, y: yf };
    const leftSide = Math.min(cand[0].sx, cand[1].sx) === P(edge.x, edge.y, 0).sx;
    g.textAlign = leftSide ? "right" : "left";
    g.strokeStyle = "rgba(255,255,255,0.16)";
    line(P(edge.x, edge.y, 0), P(edge.x, edge.y, ZH));
    for (const t of ticks) {
      const p = P(edge.x, edge.y, Z(t));
      g.fillStyle = "#8A8A91";
      g.fillText(`${t}`, p.sx + (leftSide ? -8 : 8), p.sy);
    }
    const top = P(edge.x, edge.y, ZH);
    g.fillStyle = "#C2C2C8";
    g.fillText("IV %", top.sx + (leftSide ? -8 : 8), top.sy - 16);
  }, [grid, w, h, rot, hover, selected, view, rise]);

  const stopSpin = () => { if (spin.current) { cancelAnimationFrame(spin.current); spin.current = null; } };
  const tip = hover ? { row: grid[hover.r], col: SURFACE_COLS[hover.c], v: grid[hover.r].iv[hover.c] } : null;

  return (
    <div ref={setRefs} className={cn("relative h-full select-none touch-none", hover ? "cursor-pointer" : "cursor-grab active:cursor-grabbing")}
      onPointerDown={(e) => {
        stopSpin();
        introOver.current = true;
        active.current = true;
        setHint(false);
        drag.current = { x: e.clientX, y: e.clientY, ...rot, lx: e.clientX, lt: performance.now(), v: 0, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d) {
          if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) { if (!d.moved) setHover(null); d.moved = true; }
          if (!d.moved) return;
          const now = performance.now();
          d.v = ((e.clientX - d.lx) * 0.008) / Math.max(1, now - d.lt) * 16;
          d.lx = e.clientX; d.lt = now;
          setRot({ yaw: d.yaw + (e.clientX - d.x) * 0.008, pitch: Math.max(0.12, Math.min(1.25, d.pitch + (e.clientY - d.y) * 0.006)) });
          return;
        }
        const r = e.currentTarget.getBoundingClientRect();
        const mx = e.clientX - r.left, my = e.clientY - r.top;
        let best: { r: number; c: number; sx: number; sy: number } | null = null, bd = 22 * 22;
        for (const v of verts.current) { const dd = (v.sx - mx) ** 2 + (v.sy - my) ** 2; if (dd < bd) { bd = dd; best = v; } }
        setHover(best ? { r: best.r, c: best.c, x: mx, y: my } : null);
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (d && !d.moved) { if (hover && onSelect) onSelect(grid[hover.r].expiry); return; }
        if (!d || Math.abs(d.v) < 0.002 || performance.now() - d.lt > 80) return;
        let v = d.v;
        const step = () => {
          v *= 0.94;
          setRot((p) => ({ ...p, yaw: p.yaw + v }));
          spin.current = Math.abs(v) > 0.0008 ? requestAnimationFrame(step) : null;
        };
        spin.current = requestAnimationFrame(step);
      }}
      onPointerLeave={() => { active.current = false; if (!drag.current) setHover(null); }}
      onDoubleClick={() => { stopSpin(); introOver.current = true; setRot(DEFAULT_ROT); resetView(); }}>
      <canvas ref={cv} style={{ width: w, height: h }} className="block absolute inset-0" />
      {tip && (
        <div className="pointer-events-none absolute ds-num text-[11.5px] bg-elevated-2 rounded px-2 py-1 leading-[1.5] shadow-lg"
          style={{ left: Math.min(hover!.x + 14, w - 190), top: Math.max(4, hover!.y - 64) }}>
          <div className="text-txt-secondary">{fmtExp(tip.row.expiry)} · {fmtDays(tip.row.days)} · {tip.col.label}</div>
          <div className="text-txt-primary">IV {tip.v != null ? `${tip.v.toFixed(1)}%` : "no quote (filled)"}</div>
          {tip.row.move != null && <div className="text-txt-muted">±{tip.row.move.toFixed(1)}% priced to expiry</div>}
        </div>
      )}
      {hint && (
        <div className="pointer-events-none absolute inset-x-0 top-2 flex justify-center">
          <span className="text-[12px] text-txt-secondary bg-elevated-2 rounded-md px-2.5 py-1 shadow-lg">Click the surface, then scroll to zoom</span>
        </div>
      )}
      <div className="absolute bottom-1 right-2 text-[11px] text-txt-muted pointer-events-none">Drag to rotate · scroll to zoom · double-click to reset</div>
    </div>
  );
}
