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
