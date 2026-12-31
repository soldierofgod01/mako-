"use client";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { buildSurface, realizedVol, rollingRv, toRows, type DeribitSummary, type VolSurface } from "./options";

// ════════════════════════════════════════════════════════════════
// useVol(coin) — volatility context for one coin.
//   • Options (IV, skew, term structure, GEX, max pain): Deribit public API,
//     fetched from the browser (free, no key). BTC/ETH use the main inverse
//     chains; SOL/XRP/HYPE/AVAX/TRX use Deribit's thinner USDC chains.
//   • DVOL: Deribit's 30-day implied vol index — BTC and ETH only.
//   • RV: realised vol from Hyperliquid candles — every coin. 7d / 30d and
//     the 30d series use DAILY closes (incl. today's live close), the same
//     method as Market pulse and the usual basis for comparing with DVOL.
//     Only the 24h figure uses 1h candles, since it needs intraday data.
// ════════════════════════════════════════════════════════════════

const DERIBIT = "https://www.deribit.com/api/v2/public";
const HL_INFO = "https://api.hyperliquid.xyz/info";

export type VolCoverage = "full" | "thin" | "none";

interface ChainSource { currency: string; base: string; coverage: VolCoverage }

const USDC_CHAINS = new Set(["SOL", "XRP", "HYPE", "AVAX", "TRX"]);
const DVOL_COINS = new Set(["BTC", "ETH"]);

export function chainFor(coin: string): ChainSource | null {
  if (coin === "BTC" || coin === "ETH") return { currency: coin, base: coin, coverage: "full" };
  if (USDC_CHAINS.has(coin)) return { currency: "USDC", base: `${coin}_USDC`, coverage: "thin" };
  return null;
}

export interface VolState {
  coin: string;
  coverage: VolCoverage;
  surface: VolSurface | null;
  dvol: { t: number; v: number }[] | null;
  dvolNow: number | null;
  /** Where DVOL sits in its last year of daily closes (BTC/ETH only). */
  ivRank: { rank: number; pct: number; lo: number; hi: number; days: number } | null;
  rv: { d1: number | null; d7: number | null; d30: number | null } | null;
  /** Rolling 30-day realised vol (%) from daily closes, one point per day over the last ~30 days. */
  rvSeries: { t: number; v: number }[] | null;
  /** Price, 4h closes over the last ~30 days (expected-range cone). */
  price: { t: number; o: number; h: number; l: number; c: number }[] | null;
  loading: boolean;
  error: boolean;
  updatedAt: number | null;
}

async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`${res.status}`);
  return res.json() as Promise<T>;
}

/** DVOL resolution follows the chart: minute data for intraday charts, hourly otherwise. */
function dvolWindow(intervalMs: number) {
  return intervalMs <= 300_000 ? { res: "60", spanMs: 16 * 3600_000 } : { res: "3600", spanMs: 30 * 24 * 3600_000 };
}

export function useVol(coin: string, spot: number | null, chartIntervalMs: number): VolState {
  const src = chainFor(coin);
  const hasDvol = DVOL_COINS.has(coin);
  const dw = dvolWindow(chartIntervalMs);

  const chainQ = useQuery({
    queryKey: ["deribit-chain", src?.currency],
    enabled: !!src,
    queryFn: () =>
      getJson<{ result: DeribitSummary[] }>(`${DERIBIT}/get_book_summary_by_currency?currency=${src!.currency}&kind=option`).then((j) => ({
        t: Date.now(),
        rows: j.result,
      })),
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
    staleTime: 30_000,
  });

  // One year of daily DVOL for IV rank / percentile (free, keyless).
  const dvolYearQ = useQuery({
    queryKey: ["deribit-dvol-1y", coin],
    enabled: hasDvol,
    queryFn: async () => {
      const now = Date.now();
      const j = await getJson<{ result: { data: [number, number, number, number, number][] } }>(
        `${DERIBIT}/get_volatility_index_data?currency=${coin}&start_timestamp=${now - 365 * 24 * 3600_000}&end_timestamp=${now}&resolution=1D`
      );
      return j.result.data.map(([t, , , , c]) => ({ t, v: c })).sort((a, b) => a.t - b.t);
    },
    staleTime: 60 * 60_000,
    refetchOnWindowFocus: false,
  });
  const dvolQ = useQuery({
    queryKey: ["deribit-dvol", coin, dw.res],
    enabled: hasDvol,
    queryFn: async () => {
      const now = Date.now();
      const j = await getJson<{ result: { data: [number, number, number, number, number][] } }>(
        `${DERIBIT}/get_volatility_index_data?currency=${coin}&start_timestamp=${now - dw.spanMs}&end_timestamp=${now}&resolution=${dw.res}`
      );
      return j.result.data.map(([t, , , , c]) => ({ t, v: c })).sort((a, b) => a.t - b.t);
    },
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });

  const rvQ = useQuery({
    queryKey: ["hl-rv-daily-v4", coin],
    queryFn: async () => {
      const now = Date.now();
      const candles = (interval: "1h" | "4h" | "1d", days: number) =>
        getJson<{ t: number; o: string; h: string; l: string; c: string }[]>(HL_INFO, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ type: "candleSnapshot", req: { coin, interval, startTime: now - days * 24 * 3600_000, endTime: now } }),
        });
      const [hourly, daily, h4] = await Promise.all([candles("1h", 2), candles("1d", 75), candles("4h", 30).catch(() => [])]);
      const dk = daily.map((k) => ({ t: k.t, c: +k.c }));
      const dc = dk.map((k) => k.c);
      const series = rollingRv(dk, 30, 365).filter((p) => p.t >= now - 31 * 24 * 3600_000);
      return {
        d1: realizedVol(hourly.map((k) => +k.c), 24, 24 * 365),
        d7: realizedVol(dc, 7, 365),
        d30: realizedVol(dc, 30, 365),
        series,
        price: h4.map((k) => ({ t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c })).filter((k) => k.c > 0),
      };
    },
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  const surface = useMemo(() => {
    if (!src || !chainQ.data) return null;
    return buildSurface(toRows(chainQ.data.rows, src.base), spot, chainQ.data.t);
    // Spot only moves the GEX grid a little; rebuild per chain refresh, not per tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chainQ.data, src?.base, spot != null]);

  const dvol = hasDvol ? dvolQ.data ?? null : null;
  const ivRank = useMemo(() => {
    const yr = hasDvol ? dvolYearQ.data : null;
    const nowV = dvol?.length ? dvol[dvol.length - 1].v : yr?.[yr.length - 1]?.v;
    if (!yr || yr.length < 60 || nowV == null) return null;
    const vs = yr.map((p) => p.v);
    const lo = Math.min(...vs, nowV), hi = Math.max(...vs, nowV);
    return { rank: hi > lo ? ((nowV - lo) / (hi - lo)) * 100 : 50, pct: (vs.filter((v) => v < nowV).length / vs.length) * 100, lo, hi, days: vs.length };
  }, [hasDvol, dvolYearQ.data, dvol]);
  return {
    coin,
    coverage: src?.coverage ?? "none",
    surface,
    dvol,
    dvolNow: dvol?.length ? dvol[dvol.length - 1].v : null,
    ivRank,
    rv: rvQ.data ? { d1: rvQ.data.d1, d7: rvQ.data.d7, d30: rvQ.data.d30 } : null,
    rvSeries: rvQ.data?.series ?? null,
    price: rvQ.data?.price?.length ? rvQ.data.price : null,
    loading: (!!src && chainQ.isLoading) || rvQ.isLoading,
    error: (!!src && chainQ.isError) || rvQ.isError,
    updatedAt: chainQ.data?.t ?? null,
  };
}
