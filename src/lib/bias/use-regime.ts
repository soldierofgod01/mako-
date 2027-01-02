"use client";
import { useQuery } from "@tanstack/react-query";
import type { RegimeRead, RegimeState as RState } from "./regime";

// useRegime(coin) — range-regime reads (1h + 4h) from /api/regime, computed
// on the server. Refetches just after each 5m close, which is the only time
// either read can change. On Pro-only coins a free account gets locked: true
// with just the state names (for the teaser).

export interface RegimeState {
  h1: RegimeRead | null;
  h4: RegimeRead | null;
  loading: boolean;
  error: boolean;
  locked: boolean;
  lockedState: RState | null;
}

const msToNext5m = () => 300_000 - (Date.now() % 300_000) + 4_000;

type Resp = { locked: boolean; h1: RegimeRead | null; h4: RegimeRead | null; state4h?: RState | null };

export async function fetchRegime(coin: string): Promise<Resp> {
  const r = await fetch(`/api/regime?coin=${encodeURIComponent(coin)}`);
  if (!r.ok) throw new Error(`regime ${r.status}`);
  return r.json();
}

export function useRegime(coin: string): RegimeState {
  const q = useQuery({
    queryKey: ["regime-v2", coin],
    queryFn: () => fetchRegime(coin),
    refetchInterval: msToNext5m,
    staleTime: 60_000,
    retry: 2,
  });
  return {
    h1: q.data?.h1 ?? null,
    h4: q.data?.h4 ?? null,
    loading: q.isLoading,
    error: q.isError,
    locked: !!q.data?.locked,
    lockedState: q.data?.state4h ?? null,
  };
}
