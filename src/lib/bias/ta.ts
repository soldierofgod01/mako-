// Standard technical-analysis maths for the Terminal chart. Pure functions, no React.
// Every function returns an array aligned with its input; bars before the indicator
// has enough history are NaN (callers skip them).
import type { Candle } from "@/lib/bias/engine";

export function sma(xs: number[], n: number): number[] {
  const out = new Array<number>(xs.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < xs.length; i++) {
    sum += xs[i];
    if (i >= n) sum -= xs[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

/** EMA seeded with the SMA of the first n values (TradingView convention). */
export function ema(xs: number[], n: number): number[] {
  const out = new Array<number>(xs.length).fill(NaN);
  const k = 2 / (n + 1);
  let prev = NaN;
  let seed = 0;
  let count = 0;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    if (!Number.isFinite(x)) continue;
    if (count < n) {
      seed += x;
      count++;
      if (count === n) { prev = seed / n; out[i] = prev; }
      continue;
    }
    prev = x * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder's smoothing (RMA), used by RSI and ATR. */
export function rma(xs: number[], n: number): number[] {
  const out = new Array<number>(xs.length).fill(NaN);
  let prev = NaN;
  let seed = 0;
  let count = 0;
  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    if (!Number.isFinite(x)) continue;
    if (count < n) {
      seed += x;
      count++;
      if (count === n) { prev = seed / n; out[i] = prev; }
      continue;
    }
    prev = (prev * (n - 1) + x) / n;
    out[i] = prev;
  }
  return out;
}

export function wma(xs: number[], n: number): number[] {
  const out = new Array<number>(xs.length).fill(NaN);
  const denom = (n * (n + 1)) / 2;
  for (let i = n - 1; i < xs.length; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s += xs[i - j] * (n - j);
    out[i] = s / denom;
  }
  return out;
}

export type MaKind = "ema" | "sma" | "wma" | "rma";
export function ma(kind: MaKind, xs: number[], n: number) {
  return kind === "sma" ? sma(xs, n) : kind === "wma" ? wma(xs, n) : kind === "rma" ? rma(xs, n) : ema(xs, n);
}

/** Population standard deviation over a rolling window (what Bollinger uses). */
export function stdev(xs: number[], n: number): number[] {
  const out = new Array<number>(xs.length).fill(NaN);
  let s = 0, s2 = 0;
  for (let i = 0; i < xs.length; i++) {
    s += xs[i]; s2 += xs[i] * xs[i];
    if (i >= n) { s -= xs[i - n]; s2 -= xs[i - n] * xs[i - n]; }
    if (i >= n - 1) { const m = s / n; out[i] = Math.sqrt(Math.max(0, s2 / n - m * m)); }
  }
  return out;
}

export function bollinger(xs: number[], n: number, mult: number, basis: MaKind = "sma") {
  const mid = ma(basis, xs, n);
  const sd = stdev(xs, n);
  return { mid, up: mid.map((m, i) => m + mult * sd[i]), lo: mid.map((m, i) => m - mult * sd[i]) };
}

export function rsi(xs: number[], n: number): number[] {
  const gains = xs.map((x, i) => (i === 0 ? NaN : Math.max(0, x - xs[i - 1])));
  const losses = xs.map((x, i) => (i === 0 ? NaN : Math.max(0, xs[i - 1] - x)));
  const g = rma(gains, n), l = rma(losses, n);
  return g.map((gv, i) => {
    if (!Number.isFinite(gv) || !Number.isFinite(l[i])) return NaN;
    if (l[i] === 0) return gv === 0 ? 50 : 100;
    return 100 - 100 / (1 + gv / l[i]);
  });
}

export function macd(xs: number[], fast: number, slow: number, signal: number) {
  const f = ema(xs, fast), s = ema(xs, slow);
  const line = f.map((v, i) => v - s[i]);
  const sig = ema(line, signal);
  return { line, signal: sig, hist: line.map((v, i) => v - sig[i]) };
}

export function trueRange(k: Candle[]): number[] {
  return k.map((c, i) => (i === 0 ? c.h - c.l : Math.max(c.h - c.l, Math.abs(c.h - k[i - 1].c), Math.abs(c.l - k[i - 1].c))));
}

export function atr(k: Candle[], n: number, smoothing: MaKind = "rma"): number[] {
  return ma(smoothing, trueRange(k), n);
}

/** Supertrend (ATR bands that flip with the trend). dir 1 = up (line under price), -1 = down. */
export function supertrend(k: Candle[], n: number, mult: number): { v: number; dir: 1 | -1 }[] {
  const a = atr(k, n);
  const out: { v: number; dir: 1 | -1 }[] = [];
  let upPrev = NaN, dnPrev = NaN, dir: 1 | -1 = 1;
  for (let i = 0; i < k.length; i++) {
    const c = k[i];
    if (!Number.isFinite(a[i])) { out.push({ v: NaN, dir }); continue; }
    const hl2 = (c.h + c.l) / 2;
    let up = hl2 - mult * a[i];
    let dn = hl2 + mult * a[i];
    const pc = i > 0 ? k[i - 1].c : c.c;
    if (Number.isFinite(upPrev) && pc > upPrev) up = Math.max(up, upPrev);
    if (Number.isFinite(dnPrev) && pc < dnPrev) dn = Math.min(dn, dnPrev);
    if (Number.isFinite(dnPrev) && dir === -1 && c.c > dnPrev) dir = 1;
    else if (Number.isFinite(upPrev) && dir === 1 && c.c < upPrev) dir = -1;
    out.push({ v: dir === 1 ? up : dn, dir });
    upPrev = up; dnPrev = dn;
  }
  return out;
}

/** Stochastic %K / %D. */
export function stoch(k: Candle[], n: number, smoothK: number, smoothD: number) {
  const raw = k.map((_, i) => {
    if (i < n - 1) return NaN;
    let hi = -Infinity, lo = Infinity;
    for (let j = i - n + 1; j <= i; j++) { hi = Math.max(hi, k[j].h); lo = Math.min(lo, k[j].l); }
    return hi > lo ? ((k[i].c - lo) / (hi - lo)) * 100 : 50;
  });
  const kk = smaSkip(raw, smoothK);
  return { k: kk, d: smaSkip(kk, smoothD) };
}

/** SMA that ignores the NaN warm-up at the start of the input. */
function smaSkip(xs: number[], n: number) {
  const first = xs.findIndex((x) => Number.isFinite(x));
  if (first < 0) return xs.map(() => NaN);
  const tail = sma(xs.slice(first), n);
  return [...new Array<number>(first).fill(NaN), ...tail];
}
