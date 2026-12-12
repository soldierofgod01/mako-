"use client";
// usePlan() — the signed-in user's plan for showing locks in the UI.
// Shares the ["billing"] query with Settings → Plan. Locks shown here are
// cosmetic; Pro data is also refused by the server for free accounts.
import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import type { BillingState } from "./plans";

// Admins count as Pro. "View as free" (Settings → Plan → Admin) lets an
// admin see the free app; it only changes what this browser shows.
const KEY = "mako:billing:asFree";
const listeners = new Set<() => void>();
const readAsFree = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };
export function setViewAsFree(on: boolean) {
  try { if (on) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY); } catch { /* ignore */ }
  listeners.forEach((l) => l());
}
export function useViewAsFree(): boolean {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, readAsFree, () => false);
}

export type PlanInfo = { pro: boolean; loaded: boolean; admin: boolean; monthPrice: number | null };

export function usePlan(): PlanInfo {
  const asFree = useViewAsFree();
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
  if (!isSuccess || !data) return { pro: true, loaded: false, admin: false, monthPrice: null };
  const base = { loaded: true, admin: !!data.admin, monthPrice: data.prices?.month ?? null };
  if (data.admin && asFree) return { ...base, pro: false };
  return { ...base, pro: data.plan !== "free" || !!data.admin };
}
