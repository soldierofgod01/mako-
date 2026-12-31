// ════════════════════════════════════════════════════════════════
// Options math for the Volatility tab. Everything is derived from one
// Deribit book-summary call per chain (mark IV + open interest per
// option) — Greeks are computed here with Black-Scholes (r = 0, priced
// off each expiry's forward), not fetched per instrument.
// ════════════════════════════════════════════════════════════════

export interface DeribitSummary {
  instrument_name: string;
  mark_iv: number | null;
  open_interest: number;
  underlying_price: number;
  volume_usd?: number;
}

export interface OptionRow {
  expiry: number; // ms, 08:00 UTC
  strike: number;
  type: "C" | "P";
  iv: number; // decimal (0.46)
  oi: number; // in underlying units
  fwd: number;
}

const MONTHS: Record<string, number> = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
const YEAR_MS = 365 * 24 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

/** "BTC-20NOV26-64000-P" / "XRP_USDC-27NOV26-1d35-C" → parts. */
export function parseInstrument(name: string): { base: string; expiry: number; strike: number; type: "C" | "P" } | null {
  const m = /^([A-Z0-9_]+)-(\d{1,2})([A-Z]{3})(\d{2})-([\dd.]+)-([CP])$/.exec(name);
  if (!m) return null;
  const mon = MONTHS[m[3]];
  if (mon === undefined) return null;
  const strike = parseFloat(m[5].replace("d", "."));
  if (!(strike > 0)) return null;
  return { base: m[1], expiry: Date.UTC(2000 + +m[4], mon, +m[2], 8), strike, type: m[6] as "C" | "P" };
}

export function toRows(summaries: DeribitSummary[], base: string): OptionRow[] {
  const out: OptionRow[] = [];
  for (const s of summaries) {
    const p = parseInstrument(s.instrument_name);
    if (!p || p.base !== base) continue;
    if (!(s.mark_iv && s.mark_iv > 0) || !(s.underlying_price > 0)) continue;
    out.push({ expiry: p.expiry, strike: p.strike, type: p.type, iv: s.mark_iv / 100, oi: s.open_interest || 0, fwd: s.underlying_price });
  }
  return out;
}

// ─── Black-Scholes (r = 0) ──────────────────────────────────────

const SQRT2PI = Math.sqrt(2 * Math.PI);
const pdf = (x: number) => Math.exp(-0.5 * x * x) / SQRT2PI;
/** Abramowitz-Stegun normal CDF (|err| < 7.5e-8). */
function cdf(x: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
function d1(S: number, K: number, iv: number, T: number) {
  return (Math.log(S / K) + 0.5 * iv * iv * T) / (iv * Math.sqrt(T));
}
export function bsDelta(S: number, K: number, iv: number, T: number, type: "C" | "P") {
  const n = cdf(d1(S, K, iv, T));
  return type === "C" ? n : n - 1;
}
export function bsGamma(S: number, K: number, iv: number, T: number) {
  return pdf(d1(S, K, iv, T)) / (S * iv * Math.sqrt(T));
}

// ─── Surface ────────────────────────────────────────────────────

export interface ExpiryPoint {
  expiry: number;
  days: number;
  atmIv: number; // %
  oi: number;
}

export interface GexLevel {
  strike: number;
  gex: number; // $ per 1% move, signed by convention (+calls −puts) — NOT shown in the UI (Nov 2026)
  abs: number; // $ per 1% move, calls + puts — gamma concentration, no direction assumed
}

export interface VolSurface {
  spot: number;
  term: ExpiryPoint[];
  atm30: number | null; // %
  front: ExpiryPoint | null;
  back: ExpiryPoint | null; // ~90d
  skew25: number | null; // call25 IV − put25 IV, vol points (30d)
  putCallOi: number | null;
  gex: GexLevel[]; // per strike, all expiries
  totalGex: number;
  flip: number | null;
  maxPain: { expiry: number; strike: number } | null;
  totalOi: number;
  /** IV by strike (%) for the expiry nearest 30d, within ±30% of its forward. */
  smile: { expiry: number; days: number; fwd: number; pts: SmilePt[] } | null;
  /** Full surface: one row per expiry, IV (%) at fixed deltas + that expiry's smile. */
  grid: SurfaceRow[];
  /** Call / put walls per expiry scope + max pain for the next Friday expiry (Options levels). */
  walls: Record<WallScope, Walls>;
  /** Gamma per strike for the same scopes as the walls, low strike to high. */
  strikes: Record<WallScope, StrikeGamma[]>;
  weeklyPain: { expiry: number; strike: number } | null;
  /** Open interest per expiry, calls and puts, in underlying units (all live expiries). */
  expiries: { expiry: number; days: number; call: number; put: number }[];
}

// ─── Options levels (Dec 2026) ──────────────────────────────────
// Call wall = strike above price holding the most CALL gamma; put wall = strike
// below price holding the most PUT gamma. Gamma ($ per 1% move) weights strikes
// near price and near expiry, so far-dated quarterly OI doesn't dominate.
// No dealer direction is assumed (see "Dealer gamma direction — DROPPED").

export type WallScope = "near" | "30d" | "all";
export const WALL_SCOPES: { v: WallScope; label: string; sub: string }[] = [
  { v: "30d", label: "Next 30 days", sub: "Every expiry within 30 days, weighted by gamma" },
  { v: "near", label: "Next expiry", sub: "Only the nearest expiry with 12h+ left" },
  { v: "all", label: "All expiries", sub: "Includes quarterlies and longer" },
];

export interface Wall {
  strike: number;
  gamma: number; // $ per 1% move at this strike (calls for the call wall, puts for the put wall)
  share: number; // % of that side's gamma within ±30% of price
  oiUsd: number; // open interest at this strike (that side), in USD
}
export interface Walls { call: Wall | null; put: Wall | null }
/** Option gamma at one strike, $ per 1% move, calls and puts apart (no dealer direction assumed). */
export interface StrikeGamma { strike: number; call: number; put: number }

export interface ExpectedMove {
  key: "1d" | "1w" | "1m";
  label: string;
  days: number;
  iv: number; // % annualised vol used
  pct: number; // 1σ as % of price (log move)
  lo: number;
  hi: number;
}

const WALL_RANGE = 0.3;
const SCOPE_MIN_DAYS = 0.5;

/** Live options inside a scope. Walls and the per-strike bars both go through here, so they always agree. */
function inScope(rows: OptionRow[], now: number, scope: WallScope): OptionRow[] {
  const live = rows.filter((r) => (r.expiry - now) / YEAR_MS >= MIN_T && r.oi > 0);
  if (scope === "all") return live;
  if (scope === "30d") return live.filter((r) => (r.expiry - now) / DAY_MS <= 30);
  const next = live.map((r) => r.expiry).filter((e) => (e - now) / DAY_MS >= SCOPE_MIN_DAYS).sort((a, b) => a - b)[0];
  return live.filter((r) => r.expiry === next);
}

export function strikesFor(rows: OptionRow[], spot: number, now: number, scope: WallScope): StrikeGamma[] {
  const by = new Map<number, StrikeGamma>();
  for (const r of inScope(rows, now, scope)) {
    if (Math.abs(r.strike - spot) / spot > WALL_RANGE) continue;
    const g = bsGamma(spot, r.strike, r.iv, (r.expiry - now) / YEAR_MS) * r.oi * spot * spot * 0.01;
    const cur = by.get(r.strike) ?? { strike: r.strike, call: 0, put: 0 };
    if (r.type === "C") cur.call += g; else cur.put += g;
    by.set(r.strike, cur);
  }
  return [...by.values()].sort((a, b) => a.strike - b.strike);
}

export function wallsFor(rows: OptionRow[], spot: number, now: number, scope: WallScope): Walls {
  const calls = new Map<number, { g: number; oi: number }>();
  const puts = new Map<number, { g: number; oi: number }>();
  let callTot = 0, putTot = 0;
  for (const r of inScope(rows, now, scope)) {
    if (Math.abs(r.strike - spot) / spot > WALL_RANGE) continue;
    const T = (r.expiry - now) / YEAR_MS;
    const g = bsGamma(spot, r.strike, r.iv, T) * r.oi * spot * spot * 0.01;
    const m = r.type === "C" ? calls : puts;
    const cur = m.get(r.strike) ?? { g: 0, oi: 0 };
    cur.g += g;
    cur.oi += r.oi;
    m.set(r.strike, cur);
    if (r.type === "C") callTot += g; else putTot += g;
  }
  const pick = (m: Map<number, { g: number; oi: number }>, tot: number, above: boolean): Wall | null => {
    let best: Wall | null = null;
    for (const [strike, v] of m) {
      if (above ? strike <= spot : strike >= spot) continue;
      if (!best || v.g > best.gamma) best = { strike, gamma: v.g, share: tot > 0 ? (v.g / tot) * 100 : 0, oiUsd: v.oi * spot };
    }
    return best;
  };
  return { call: pick(calls, callTot, true), put: pick(puts, putTot, false) };
}

/** Max pain for the next Friday (weekly) expiry; falls back to the nearest 12h+ expiry. */
export function weeklyMaxPain(rows: OptionRow[], now: number): { expiry: number; strike: number } | null {
  const exps = [...new Set(rows.map((r) => r.expiry))].filter((e) => (e - now) / DAY_MS >= SCOPE_MIN_DAYS).sort((a, b) => a - b);
  const e = exps.find((x) => new Date(x).getUTCDay() === 5) ?? exps[0];
  if (e == null) return null;
  const rs = rows.filter((r) => r.expiry === e);
  const ks = [...new Set(rs.map((r) => r.strike))].sort((a, b) => a - b);
  let bestK = 0, bestPay = Infinity;
  for (const k of ks) {
    let pay = 0;
    for (const r of rs) pay += r.oi * (r.type === "C" ? Math.max(0, k - r.strike) : Math.max(0, r.strike - k));
    if (pay < bestPay) { bestPay = pay; bestK = k; }
  }
  return bestK > 0 ? { expiry: e, strike: bestK } : null;
}

export const MOVE_HORIZONS: { key: ExpectedMove["key"]; label: string; days: number }[] = [
  { key: "1d", label: "1 day", days: 1 },
  { key: "1w", label: "1 week", days: 7 },
  { key: "1m", label: "1 month", days: 30 },
];

/** ±1σ ranges, log-normal around price: spot·e^(±σ√T). `ivAt(days)` returns vol in %. */
export function expectedMoves(spot: number, ivAt: (days: number) => number | null): ExpectedMove[] {
  const out: ExpectedMove[] = [];
  for (const h of MOVE_HORIZONS) {
    const iv = ivAt(h.days);
    if (iv == null || !(iv > 0) || !(spot > 0)) continue;
    const s = (iv / 100) * Math.sqrt(h.days / 365);
    out.push({ ...h, iv, pct: s * 100, lo: spot * Math.exp(-s), hi: spot * Math.exp(s) });
  }
  return out;
}

/** ATM IV (%) at any horizon from the term structure (total-variance interpolation). */
export function ivAtDays(term: ExpiryPoint[], days: number): number | null {
  const v = interpAt(term, days, (p) => p.atmIv / 100, true);
  return v != null ? v * 100 : null;
}

export interface SmilePt { strike: number; call: number | null; put: number | null }

/** Surface columns, put wing → ATM → call wing. */
export const SURFACE_COLS: { label: string; type: "C" | "P" | null; d: number }[] = [
  { label: "10Δ P", type: "P", d: -0.1 },
  { label: "25Δ P", type: "P", d: -0.25 },
  { label: "40Δ P", type: "P", d: -0.4 },
  { label: "ATM", type: null, d: 0 },
  { label: "40Δ C", type: "C", d: 0.4 },
  { label: "25Δ C", type: "C", d: 0.25 },
  { label: "10Δ C", type: "C", d: 0.1 },
];

export interface SurfaceRow {
  expiry: number;
  days: number;
  fwd: number;
  iv: (number | null)[]; // % per SURFACE_COLS
  /** 1σ move priced to expiry, % of forward (ATM IV × √T). */
  move: number | null;
  smile: SmilePt[];
}

function smileFor(rs: OptionRow[], fwd: number): SmilePt[] {
  const byK = new Map<number, SmilePt>();
  for (const q of rs) {
    if (q.strike < fwd * 0.7 || q.strike > fwd * 1.3) continue;
    const cur = byK.get(q.strike) ?? { strike: q.strike, call: null, put: null };
    if (q.type === "C") cur.call = q.iv * 100; else cur.put = q.iv * 100;
    byK.set(q.strike, cur);
  }
  return [...byK.values()].sort((a, b) => a.strike - b.strike);
}

const MIN_T = 1 / (365 * 24); // ignore options with < 1h left

/** ATM IV for one expiry: average C/P IV per strike, interpolated at the forward. */
function atmIvFor(rows: OptionRow[]): number | null {
  if (!rows.length) return null;
  const F = rows[0].fwd;
  const byK = new Map<number, number[]>();
  for (const r of rows) {
    const a = byK.get(r.strike) ?? [];
    a.push(r.iv);
    byK.set(r.strike, a);
  }
  const ks = [...byK.keys()].sort((a, b) => a - b);
  const ivAt = (k: number) => {
    const a = byK.get(k)!;
    return a.reduce((s, x) => s + x, 0) / a.length;
  };
  let lo = -1;
  for (let i = 0; i < ks.length; i++) if (ks[i] <= F) lo = i;
  if (lo === -1) return ivAt(ks[0]);
  if (lo === ks.length - 1) return ivAt(ks[lo]);
  const k0 = ks[lo], k1 = ks[lo + 1];
  const w = (F - k0) / (k1 - k0);
  return ivAt(k0) * (1 - w) + ivAt(k1) * w;
}

/** IV at a target delta (calls +0.25, puts −0.25) by interpolating along delta. */
function ivAtDelta(rows: OptionRow[], T: number, type: "C" | "P", target: number): number | null {
  const pts = rows
    .filter((r) => r.type === type)
    .map((r) => ({ d: bsDelta(r.fwd, r.strike, r.iv, T, type), iv: r.iv }))
    .sort((a, b) => a.d - b.d);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    if ((a.d - target) * (b.d - target) <= 0 && b.d !== a.d) {
      const w = (target - a.d) / (b.d - a.d);
      return a.iv * (1 - w) + b.iv * w;
    }
  }
  return null;
}

/** Interpolate a per-expiry quantity at `days` (linear in time; total variance for IV). */
function interpAt<T extends { days: number }>(pts: T[], days: number, get: (p: T) => number | null, variance = false): number | null {
  const ok = pts.filter((p) => get(p) != null);
  if (!ok.length) return null;
  if (days <= ok[0].days) return get(ok[0]);
  if (days >= ok[ok.length - 1].days) return get(ok[ok.length - 1]);
  for (let i = 1; i < ok.length; i++) {
    const a = ok[i - 1], b = ok[i];
    if (b.days >= days) {
      const w = (days - a.days) / (b.days - a.days);
      const va = get(a)!, vb = get(b)!;
      if (!variance) return va * (1 - w) + vb * w;
      const tv = va * va * a.days * (1 - w) + vb * vb * b.days * w;
      return Math.sqrt(tv / days);
    }
  }
  return null;
}

function gexAt(rows: OptionRow[], S: number, now: number) {
  let total = 0;
  for (const r of rows) {
    const T = (r.expiry - now) / YEAR_MS;
    if (T < MIN_T || r.oi <= 0) continue;
    const g = bsGamma(S, r.strike, r.iv, T) * r.oi * S * S * 0.01;
    total += r.type === "C" ? g : -g;
  }
  return total;
}

export function buildSurface(rows: OptionRow[], spotIn: number | null, now = Date.now()): VolSurface | null {
  const live = rows.filter((r) => (r.expiry - now) / YEAR_MS >= MIN_T);
  if (live.length < 8) return null;
  const byExp = new Map<number, OptionRow[]>();
  for (const r of live) {
    const a = byExp.get(r.expiry) ?? [];
    a.push(r);
    byExp.set(r.expiry, a);
  }
  const exps = [...byExp.keys()].sort((a, b) => a - b);
  const spot = spotIn && spotIn > 0 ? spotIn : byExp.get(exps[0])![0].fwd;

  // Term structure (skip expiries under 12h — their IV is mostly noise).
  const term: (ExpiryPoint & { rr: number | null })[] = [];
  const grid: SurfaceRow[] = [];
  for (const e of exps) {
    const rs = byExp.get(e)!;
    const days = (e - now) / DAY_MS;
    if (days < 0.5) continue;
    const atm = atmIvFor(rs);
    if (atm == null) continue;
    const T = days / 365;
    const c25 = ivAtDelta(rs, T, "C", 0.25);
    const p25 = ivAtDelta(rs, T, "P", -0.25);
    term.push({
      expiry: e,
      days,
      atmIv: atm * 100,
      oi: rs.reduce((s, r) => s + r.oi, 0),
      rr: c25 != null && p25 != null ? (c25 - p25) * 100 : null,
    });
    const iv = SURFACE_COLS.map((c) => {
      const v = c.type == null ? atm : c.type === "C" ? (c.d === 0.25 ? c25 : ivAtDelta(rs, T, "C", c.d)) : c.d === -0.25 ? p25 : ivAtDelta(rs, T, "P", c.d);
      return v != null ? v * 100 : null;
    });
    // Keep rows with at least the ATM and one point on each wing.
    if (iv.filter((v) => v != null).length >= 3) {
      const fwd = rs[0].fwd;
      grid.push({ expiry: e, days, fwd, iv, move: atm * Math.sqrt(T) * 100, smile: smileFor(rs, fwd) });
    }
  }
  const atm30 = interpAt(term, 30, (p) => p.atmIv / 100, true);
  const skew25 = interpAt(term, 30, (p) => p.rr);
  const front = term.find((p) => p.days >= 2) ?? term[0] ?? null;
  let back: ExpiryPoint | null = null;
  for (const p of term) if (!back || Math.abs(p.days - 90) < Math.abs(back.days - 90)) back = p;

  // Open interest
  let callOi = 0, putOi = 0;
  for (const r of live) (r.type === "C" ? (callOi += r.oi) : (putOi += r.oi));

  // GEX per strike at today's spot
  const byStrike = new Map<number, { gex: number; abs: number }>();
  for (const r of live) {
    const T = (r.expiry - now) / YEAR_MS;
    if (r.oi <= 0) continue;
    const g = bsGamma(spot, r.strike, r.iv, T) * r.oi * spot * spot * 0.01;
    const cur = byStrike.get(r.strike) ?? { gex: 0, abs: 0 };
    cur.gex += r.type === "C" ? g : -g;
    cur.abs += g;
    byStrike.set(r.strike, cur);
  }
  const gex = [...byStrike.entries()].map(([strike, v]) => ({ strike, ...v })).sort((a, b) => a.strike - b.strike);
  const totalGex = gex.reduce((s, x) => s + x.gex, 0);

  // Gamma flip: where total dealer gamma changes sign as spot moves (±15%).
  let flip: number | null = null;
  {
    const steps = 120;
    let prevS = spot * 0.85;
    let prevG = gexAt(live, prevS, now);
    let best = Infinity;
    for (let i = 1; i <= steps; i++) {
      const S = spot * (0.85 + (0.3 * i) / steps);
      const G = gexAt(live, S, now);
      if (prevG === 0 || prevG * G < 0) {
        const x = prevS + ((S - prevS) * Math.abs(prevG)) / (Math.abs(prevG) + Math.abs(G));
        if (Math.abs(x - spot) < best) { best = Math.abs(x - spot); flip = x; }
      }
      prevS = S;
      prevG = G;
    }
  }

  // Max pain for the nearest expiry (strike that minimises holders' payout).
  let maxPain: VolSurface["maxPain"] = null;
  {
    const e = exps[0];
    const rs = byExp.get(e)!;
    const ks = [...new Set(rs.map((r) => r.strike))].sort((a, b) => a - b);
    let bestK = 0, bestPay = Infinity;
    for (const k of ks) {
      let pay = 0;
      for (const r of rs) pay += r.oi * (r.type === "C" ? Math.max(0, k - r.strike) : Math.max(0, r.strike - k));
      if (pay < bestPay) { bestPay = pay; bestK = k; }
    }
    if (bestK > 0) maxPain = { expiry: e, strike: bestK };
  }

  // Smile for the expiry closest to 30 days (default selection).
  let smile: VolSurface["smile"] = null;
  {
    const g30 = grid.reduce<SurfaceRow | null>((b, p) => (!b || Math.abs(p.days - 30) < Math.abs(b.days - 30) ? p : b), null);
    if (g30 && g30.smile.length >= 4) smile = { expiry: g30.expiry, days: g30.days, fwd: g30.fwd, pts: g30.smile };
  }

  const walls = {
    near: wallsFor(live, spot, now, "near"),
    "30d": wallsFor(live, spot, now, "30d"),
    all: wallsFor(live, spot, now, "all"),
  };

  const strikes = {
    near: strikesFor(live, spot, now, "near"),
    "30d": strikesFor(live, spot, now, "30d"),
    all: strikesFor(live, spot, now, "all"),
  };

  const expiries = exps.map((e) => {
    let call = 0, put = 0;
    for (const r of byExp.get(e)!) (r.type === "C" ? (call += r.oi) : (put += r.oi));
    return { expiry: e, days: (e - now) / DAY_MS, call, put };
  });

  return {
    spot,
    smile,
    grid,
    walls,
    strikes,
    expiries,
    weeklyPain: weeklyMaxPain(live, now),
    term: term.map(({ rr: _rr, ...p }) => p),
    atm30: atm30 != null ? atm30 * 100 : null,
    front,
    back,
    skew25,
    putCallOi: callOi > 0 ? putOi / callOi : null,
    gex,
    totalGex,
    flip,
    maxPain,
    totalOi: callOi + putOi,
  };
}

// ─── Realized volatility ────────────────────────────────────────

/** Annualised close-to-close RV (%) of the last `n` returns. */
export function realizedVol(closes: number[], n: number, periodsPerYear: number): number | null {
  if (closes.length < n + 1) return null;
  const c = closes.slice(-(n + 1));
  const r: number[] = [];
  for (let i = 1; i < c.length; i++) if (c[i] > 0 && c[i - 1] > 0) r.push(Math.log(c[i] / c[i - 1]));
  if (r.length < 2) return null;
  const mean = r.reduce((s, x) => s + x, 0) / r.length;
  const v = r.reduce((s, x) => s + (x - mean) ** 2, 0) / (r.length - 1);
  return Math.sqrt(v * periodsPerYear) * 100;
}

/** Rolling RV series aligned to candle times (first `n` points empty). */
export function rollingRv(candles: { t: number; c: number }[], n: number, periodsPerYear: number): { t: number; v: number }[] {
  const out: { t: number; v: number }[] = [];
  const rets: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const a = candles[i - 1].c, b = candles[i].c;
    rets.push(a > 0 && b > 0 ? Math.log(b / a) : 0);
    if (rets.length >= n) {
      const w = rets.slice(-n);
      const mean = w.reduce((s, x) => s + x, 0) / n;
      const v = w.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1);
      out.push({ t: candles[i].t, v: Math.sqrt(v * periodsPerYear) * 100 });
    }
  }
  return out;
}
