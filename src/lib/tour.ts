// Mako's first-run tour: open/step state + the "seen it" flag.
// The flag is a "mako:" key, so it rides the account sync: someone who has
// seen the tour won't get it again on another browser or device.
import { create } from "zustand";

export const TOUR_KEY = "mako:tour:v1";

export function tourSeen(): boolean {
  try { return localStorage.getItem(TOUR_KEY) != null; } catch { return true; }
}

function markSeen(how: "done" | "skipped") {
  try { localStorage.setItem(TOUR_KEY, JSON.stringify({ how, at: Date.now() })); } catch { /* ignore */ }
}

export const useTour = create<{
  open: boolean;
  step: number;
  start: () => void;
  setStep: (i: number) => void;
  close: (finished: boolean) => void;
}>((set) => ({
  open: false,
  step: 0,
  start: () => set({ open: true, step: 0 }),
  setStep: (step) => set({ step }),
  close: (finished) => { markSeen(finished ? "done" : "skipped"); set({ open: false }); },
}));
