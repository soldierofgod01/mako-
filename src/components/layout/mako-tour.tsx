"use client";
// The Mako walkthrough: runs once on a user's first sign-in (after the
// loading screen), replayable from the account menu ("Take the tour").
// Lives on the Terminal because that's where the interpretation is.
import { useEffect } from "react";
import { Tour, type TourStep } from "@/components/ui/product-tour";
import { useTour, tourSeen } from "@/lib/tour";
import { useAppStore } from "@/stores/app-store";
import { useBoot } from "@/lib/boot";
import { usePrefs } from "@/lib/prefs/prefs";
import { useSetups } from "@/lib/prefs/setups";

const Kbd = ({ children }: { children: React.ReactNode }) => (
  <span className="inline-flex h-5 min-w-5 px-1.5 mx-0.5 rounded-[5px] border border-white/[0.14] text-[12px] text-txt-secondary items-center justify-center align-[1px] ds-num">{children}</span>
);

export const MAKO_TOUR_STEPS: TourStep[] = [
  {
    id: "welcome",
    title: "Welcome to Mako",
    body: "Every tool shows you the same data. Mako tells you what it means. Here's where to look first.",
  },
  {
    id: "range",
    target: "range",
    placement: "left",
    title: "Start with the range",
    body: (
      <>
        How far this coin is likely to move over the next 4 hours, against its usual range.{" "}
        <span className="text-txt-primary">Breakout likely</span> means the range is unusually tight and tends to break.{" "}
        <span className="text-txt-primary">Expanded</span> means it has already stretched.
      </>
    ),
  },
  {
    id: "flow",
    target: "flow",
    placement: "left",
    title: "Then see who's pushing",
    body: "Net buying or selling as a share of volume over 5m, 15m and 1h, plus what open interest is doing. A green glow means buyers are in control; red means sellers.",
  },
  {
    id: "indicators",
    target: "indicators",
    placement: "bottom",
    title: "Order flow on the chart",
    body: "Heatmaps, the liquidation map, large-trade bubbles, volume profile and the rest of the order-flow tools are here.",
    hint: <>Double-click anything in the chart legend to change its settings.</>,
  },
  {
    id: "setups",
    target: "setups",
    placement: "bottom",
    title: "Save your setups",
    body: "Save the chart as it is (indicators, timeframe, layout) and switch between setups in one keystroke.",
    hint: <>Keys <Kbd>1</Kbd>–<Kbd>9</Kbd> switch setups.</>,
  },
  {
    id: "nav",
    target: "nav",
    placement: "right",
    title: "Three views",
    body: (
      <>
        <span className="text-txt-primary">Screener</span> ranks every Hyperliquid perp.{" "}
        <span className="text-txt-primary">Terminal</span> reads one coin in depth.{" "}
        <span className="text-txt-primary">Analytics</span> shows who&apos;s positioned and where.
      </>
    ),
  },
  {
    id: "search",
    target: "search",
    placement: "right",
    title: "Jump to any coin",
    body: "Find any market from anywhere in the app.",
    hint: <>Press <Kbd>/</Kbd> to search.</>,
  },
  {
    id: "account",
    target: "account",
    placement: "right",
    title: "You're all set",
    body: "Your profile, settings and plan live here. You can replay this tour from this menu at any time.",
    hint: <>Press <Kbd>,</Kbd> to open Settings.</>,
  },
];

/** Open the Terminal (with its Bias panel showing) and start the tour. */
export function startMakoTour() {
  useAppStore.getState().setActiveModule("terminal");
  window.dispatchEvent(new CustomEvent("mako:tour"));
  useTour.getState().start();
}

export function MakoTour({ ready }: { ready: boolean }) {
  const { open, step, setStep, close } = useTour();
  const pageReady = useBoot((s) => s.pageReady);

  // First visit: wait for the loading screen to clear (page data or its 6s cap), then start.
  useEffect(() => {
    if (!ready || tourSeen()) return;
    let fired = false;
    const go = () => {
      if (fired || tourSeen() || useTour.getState().open) return;
      // Don't stack on top of a dialog the user opened via a link (?plan, ?setup).
      if (usePrefs.getState().settingsOpen || useSetups.getState().incoming) return;
      fired = true;
      startMakoTour();
    };
    const t = setTimeout(go, pageReady ? 900 : 6900);
    return () => clearTimeout(t);
  }, [ready, pageReady]);

  // While the tour runs, keep the Terminal and its Bias panel on screen.
  useEffect(() => {
    if (!open) return;
    const id = MAKO_TOUR_STEPS[step]?.id;
    if ((id === "range" || id === "flow" || id === "indicators" || id === "setups") && useAppStore.getState().activeModule !== "terminal") {
      useAppStore.getState().setActiveModule("terminal");
    }
    if (id === "range" || id === "flow") window.dispatchEvent(new CustomEvent("mako:tour"));
  }, [open, step]);

  return <Tour steps={MAKO_TOUR_STEPS} open={open} step={step} onStep={setStep} onClose={close} />;
}
