"use client";
// usePlan() — the signed-in user's plan for showing locks in the UI.
// Shares the ["billing"] query with Settings → Plan. Locks shown here are
// cosmetic; Pro data is also refused by the server for free accounts.
import { useQuery } from "@tanstack/react-query";
import type { BillingState } from "./plans";

export function usePlan(): { pro: boolean; loaded: boolean } {
  const { data, isSuccess } = useQuery({
    queryKey: ["billing"],
    queryFn: async (): Promise<BillingState & { admin: boolean }> => {
      const r = await fetch("/api/billing");
      if (!r.ok) throw new Error("billing");
      return r.json();
    },
    staleTime: 60_000,
    refetchInterval: (q) => (q.state.data?.intent ? 10_000 : false),
  });
  // While loading, assume Pro so paying users never see a lock flash.
  if (!isSuccess || !data) return { pro: true, loaded: false };
  return { pro: data.plan !== "free" || !!data.admin, loaded: true };
}
