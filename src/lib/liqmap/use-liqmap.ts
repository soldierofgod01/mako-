"use client";
import { useQuery } from "@tanstack/react-query";
import type { LiqMapCoin, LiqMapMeta } from "./liqmap";

export interface LiqMapResponse { coin: string; map: LiqMapCoin | null; meta: LiqMapMeta | null; stale: boolean }

/** Latest liquidation map for a coin (recorder writes every ~2 min). Only polls while `enabled`. */
export function useLiqMap(coin: string, enabled: boolean) {
  const q = useQuery({
    queryKey: ["liqmap", coin],
    queryFn: async (): Promise<LiqMapResponse> => {
      const res = await fetch(`/api/liqmap?coin=${encodeURIComponent(coin)}`);
      if (!res.ok) throw new Error("liqmap failed");
      return res.json();
    },
    enabled,
    refetchInterval: 60_000,
    refetchOnWindowFocus: false,
  });
  return q.data && q.data.coin === coin ? q.data : null;
}

export interface LiqHeatResponse { coin: string; from: number; frames: import("./liqmap").LiqHeatFrame[] }

/** Liquidation map history for the heatmap, from `from` (ms; capped at 7 days). Refreshes every 5 min. */
export function useLiqHeat(coin: string, from: number, enabled: boolean) {
  const hourFrom = Math.floor(from / 3_600_000) * 3_600_000;
  const q = useQuery({
    queryKey: ["liqheat", coin, hourFrom],
    queryFn: async (): Promise<LiqHeatResponse> => {
      const res = await fetch(`/api/liqmap/history?coin=${encodeURIComponent(coin)}&from=${hourFrom}`);
      if (!res.ok) throw new Error("liq history failed");
      return res.json();
    },
    enabled,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: false,
    placeholderData: (prev) => (prev && prev.coin === coin ? prev : undefined),
  });
  return q.data && q.data.coin === coin ? q.data : null;
}
