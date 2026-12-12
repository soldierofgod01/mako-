"use client";
// Boot handshake: the loading screen stays up until the page you land on has
// its first data (Screener table, Terminal candles, Analytics), so it fades
// into a finished page instead of a skeleton. Capped in BootSplash.
import { useEffect } from "react";
import { create } from "zustand";

export const useBoot = create<{ pageReady: boolean; markPageReady: () => void }>((set) => ({
  pageReady: false,
  markPageReady: () => set({ pageReady: true }),
}));

/** Call from a page with `done` = its first data has arrived (or failed). */
export function usePageReady(done: boolean) {
  useEffect(() => {
    if (done && !useBoot.getState().pageReady) useBoot.getState().markPageReady();
  }, [done]);
}
