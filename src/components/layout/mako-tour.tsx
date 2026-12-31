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
  <span className="inline-flex h-5 min-w-5 px-1.5 mx-0.5 rounded-md border border-white/[0.14] text-[12px] text-txt-secondary items-center justify-center align-[1px] ds-num">{children}</span>
);

type MakoStep = TourStep & { module?: "screener" | "terminal" | "analytics" };

// Screener (find a coin) → Terminal (read it) → Analytics (who's behind the move).
// One line per view: name, then what it shows.
const Views = ({ items }: { items: [string, string][] }) => (
  <span className="mt-0.5 flex flex-col gap-1.5">
    {items.map(([name, what]) => (
      <span key={name} className="block">
        <span className="text-txt-primary font-medium">{name}</span> {what}
      </span>
    ))}
  </span>
);

export const MAKO_TOUR_STEPS: MakoStep[] = [
  {
    id: "welcome",
    title: "Welcome to Mako",
    body: "Every tool shows you the same data. Mako tells you what it means. Here's a quick look at the three pages.",
  },
  // ── Screener
  {
    id: "screener-views",
    module: "screener",
    target: "screener-views",
    placement: "bottom",
    title: "Screener: every Hyperliquid perp",
    body: (
      <Views
        items={[
          ["Market", "price, volume, open interest and funding for every perp."],
          ["Positioning", "which way the most profitable wallets (sharps) and the biggest losers (donors) are leaning."],
        ]}
      />
    ),
  },
  {
    id: "screener-presets",
    module: "screener",
    target: "screener-presets",
    placement: "bottom",
    title: "Let the screens filter for you",
    body: "Squeeze setups, crowded longs, OI building, volume spikes: one click narrows the list. Star a market to pin it to Favourites.",
    hint: "Click any row to open that coin in the Terminal.",
  },
  // ── Terminal
  {
    id: "range",
    module: "terminal",
    target: "range",
    placement: "left",
    title: "Terminal: start with the range",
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
    module: "terminal",
    target: "flow",
    placement: "left",
    title: "Then see who's pushing",
    body: "Net buying or selling as a share of volume over 5m, 15m and 1h, plus what open interest is doing. A green glow means buyers are in control; red means sellers.",
  },
  {
    id: "indicators",
    module: "terminal",
    target: "indicators",
    placement: "bottom",
    title: "Order flow on the chart",
    body: "All of Mako's order-flow tools live under Indicators. Add any of them to the chart in one click.",
    hint: <>Double-click any indicator in the chart legend to edit it.</>,
  },
  {
    id: "setups",
    module: "terminal",
    target: "setups",
    placement: "bottom",
    title: "Save your setups",
    body: "Save the chart as it is (indicators, timeframe, layout) and switch between setups in one keystroke.",
    hint: <>Keys <Kbd>1</Kbd>–<Kbd>9</Kbd> switch setups.</>,
  },
  // ── Analytics
  {
    id: "analytics-views",
    module: "analytics",
    target: "analytics-views",
    placement: "bottom",
    title: "Analytics: who's behind the move",
    body: (
      <Views
        items={[
          ["Overview", "price, OI, funding and sharps vs donors over time."],
          ["Key levels", "the prices that matter, ranked."],
          ["Market pulse", "momentum, OI, funding and CVD against their normal range."],
          ["Volatility", "implied vs realised vol, skew and the vol surface."],
          ["Options", "call and put walls, gamma and open interest by expiry."],
          ["Cost basis", "where tracked wallets got in."],
        ]}
      />
    ),
    hint: "Analytics follows the coin you have open in the Terminal.",
  },
  // ── Everywhere
  {
    id: "search",
    target: "search",
    placement: "right",
    title: "Jump to anything",
    body: "Find any market from any page, or type what you want: “eth 4h”, “cvd”, “settings”.",
    hint: <>Press <Kbd>/</Kbd> to search.</>,
  },
  {
    id: "account",
    target: "account",
    placement: "right",
    title: "You're all set",
    body: "Replay this tour any time with the ? button. Your profile, settings and plan are in the menu below it.",
    hint: <>Press <Kbd>,</Kbd> to open Settings.</>,
  },
];

/** Start the tour (each step opens its own page). */
export function startMakoTour() {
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

  // Each step opens its page; Terminal steps also make sure the Bias panel is showing.
  useEffect(() => {
    if (!open) return;
    const mod = MAKO_TOUR_STEPS[step]?.module;
    if (mod && useAppStore.getState().activeModule !== mod) useAppStore.getState().setActiveModule(mod);
    if (mod === "terminal") {
      // The Terminal may only just be mounting: ask again on the next frame.
      window.dispatchEvent(new CustomEvent("mako:tour"));
      const r = requestAnimationFrame(() => window.dispatchEvent(new CustomEvent("mako:tour")));
      return () => cancelAnimationFrame(r);
    }
  }, [open, step]);

  return <Tour steps={MAKO_TOUR_STEPS} open={open} step={step} onStep={setStep} onClose={close} />;
}
