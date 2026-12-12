"use client";
// ════════════════════════════════════════════════════════════════
// Product tour: dims the app, moves a spotlight across real elements and
// shows a card beside each one (inspired by 21st.dev "product-tour").
//
//   <Tour steps={…} open={…} step={…} onStep={…} onClose={…} />
//
// • A step points at `[data-tour="<target>"]`; no target (or not on screen)
//   = a centred card over the dimmed app (welcome / wrap-up steps).
// • The card picks its side (preferred placement, flips when it doesn't fit)
//   and stays inside the window. Spotlight + card spring between steps.
// • Keys: → / Enter next, ← back, Esc closes. Focus stays inside the card.
// • Reduced motion: no springs, no fades.
// The app underneath can't be clicked while the tour is up.
// ════════════════════════════════════════════════════════════════
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

export type TourPlacement = "top" | "bottom" | "left" | "right";
export type TourStep = {
  id: string;
  /** data-tour value of the element to spotlight; omit for a centred card. */
  target?: string;
  placement?: TourPlacement;
  title: string;
  body: ReactNode;
  /** Optional footer note (e.g. a keyboard hint). */
  hint?: ReactNode;
};

type Rect = { top: number; left: number; width: number; height: number };

const PAD = 6;        // spotlight padding around the target
const GAP = 14;       // distance between spotlight and card
const EDGE = 12;      // keep the card this far from the window edge
const CARD_W = 340;
const WAIT_MS = 2500;

/** Live position of the step's target (follows layout shifts, scroll and resize). */
function useTargetRect(target: string | undefined, active: boolean): Rect | null {
  const [rect, setRect] = useState<Rect | null>(null);
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let last = "";
    let scrolled = false;
    const tick = () => {
      const el = target ? document.querySelector<HTMLElement>(`[data-tour="${target}"]`) : null;
      const r = el?.getBoundingClientRect();
      const visible = r && r.width > 0 && r.height > 0;
      if (el && visible && !scrolled) {
        // Bring it on screen once (e.g. a card low in a scrolling side panel).
        scrolled = true;
        if (r.bottom > window.innerHeight || r.top < 0) el.scrollIntoView({ block: "nearest", behavior: "auto" });
      }
      const next = visible ? { top: r.top, left: r.left, width: r.width, height: r.height } : null;
      const key = next ? `${Math.round(next.top)},${Math.round(next.left)},${Math.round(next.width)},${Math.round(next.height)}` : "none";
      if (key !== last) { last = key; setRect(next); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, active]);
  return rect;
}

function placeCard(rect: Rect | null, pref: TourPlacement, w: number, h: number): { x: number; y: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!rect) return { x: Math.round((vw - w) / 2), y: Math.round((vh - h) / 2) };
  const s = { top: rect.top - PAD, left: rect.left - PAD, right: rect.left + rect.width + PAD, bottom: rect.top + rect.height + PAD };
  const cx = (s.left + s.right) / 2;
  const cy = (s.top + s.bottom) / 2;
  const fits: Record<TourPlacement, boolean> = {
    right: s.right + GAP + w <= vw - EDGE,
    left: s.left - GAP - w >= EDGE,
    bottom: s.bottom + GAP + h <= vh - EDGE,
    top: s.top - GAP - h >= EDGE,
  };
  const opposite: Record<TourPlacement, TourPlacement> = { right: "left", left: "right", top: "bottom", bottom: "top" };
  const order: TourPlacement[] = [pref, opposite[pref], ...(["bottom", "right", "left", "top"] as TourPlacement[]).filter((p) => p !== pref && p !== opposite[pref])];
  const side = order.find((p) => fits[p]);
  let x: number, y: number;
  switch (side) {
    case "right": x = s.right + GAP; y = cy - h / 2; break;
    case "left": x = s.left - GAP - w; y = cy - h / 2; break;
    case "bottom": x = cx - w / 2; y = s.bottom + GAP; break;
    case "top": x = cx - w / 2; y = s.top - GAP - h; break;
    // Nothing fits (huge target): sit inside it, bottom-centre.
    default: x = cx - w / 2; y = Math.min(s.bottom, vh) - h - EDGE * 2;
  }
  return {
    x: Math.round(Math.min(Math.max(x, EDGE), vw - w - EDGE)),
    y: Math.round(Math.min(Math.max(y, EDGE), vh - h - EDGE)),
  };
}

export function Tour({ steps, open, step, onStep, onClose, labels }: {
  steps: TourStep[];
  open: boolean;
  step: number;
  onStep: (i: number) => void;
  /** finished = true when the last step's Done was pressed. */
  onClose: (finished: boolean) => void;
  labels?: { next?: string; back?: string; done?: string; skip?: string; start?: string };
}) {
  const reduce = useReducedMotion();
  const cur = steps[Math.min(step, steps.length - 1)];
  const rect = useTargetRect(cur?.target, open);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const [size, setSize] = useState({ w: CARD_W, h: 200 });
  const [, setVp] = useState(0);
  // A step whose target isn't on screen yet (its page is still loading) waits up to
  // WAIT_MS with the card hidden, then falls back to a centred card.
  const [timedOut, setTimedOut] = useState<string | null>(null);
  useEffect(() => {
    if (!open || !cur?.target) return;
    const id = cur.id;
    const t = setTimeout(() => setTimedOut(id), WAIT_MS);
    return () => clearTimeout(t);
  }, [open, cur?.id, cur?.target]);
  const waiting = !!cur?.target && !rect && timedOut !== cur.id;
  const last = step >= steps.length - 1;
  const first = step === 0;

  const next = useCallback(() => (last ? onClose(true) : onStep(step + 1)), [last, onClose, onStep, step]);
  const back = useCallback(() => { if (!first) onStep(step - 1); }, [first, onStep, step]);

  // Card size (content changes per step).
  useLayoutEffect(() => {
    if (!open || !cardRef.current) return;
    const el = cardRef.current;
    const measure = () => setSize((s) => (s.w === el.offsetWidth && s.h === el.offsetHeight ? s : { w: el.offsetWidth, h: el.offsetHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, step]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => setVp((v) => v + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open]);

  // Placed during render: depends on the target rect, the card size and (via setVp) the window size.
  const pos = open && cur && typeof window !== "undefined" ? placeCard(rect, cur.placement ?? "bottom", size.w, size.h) : null;

  // Keyboard + focus trap.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(false); return; }
      if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); next(); return; }
      if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); back(); return; }
      if (e.key === "Tab" && cardRef.current) {
        const f = Array.from(cardRef.current.querySelectorAll<HTMLElement>("button:not([disabled])"));
        if (!f.length) return;
        const i = f.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        const j = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i === -1 || i === f.length - 1 ? 0 : i + 1);
        f[j].focus();
        return;
      }
      // Everything else (chart shortcuts, "/", ",") is swallowed while the tour is up.
      const t = e.target as HTMLElement | null;
      if (!cardRef.current?.contains(t) || (e.key !== "Enter" && e.key !== " ")) e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, next, back, onClose]);

  useEffect(() => { if (open) nextRef.current?.focus({ preventScroll: true }); }, [open, step]);

  const spring = reduce ? { duration: 0 } : { type: "spring" as const, stiffness: 260, damping: 30, mass: 0.9 };
  const spot = rect
    ? { top: rect.top - PAD, left: rect.left - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2, opacity: 1 }
    : { top: typeof window === "undefined" ? 0 : window.innerHeight / 2, left: typeof window === "undefined" ? 0 : window.innerWidth / 2, width: 0, height: 0, opacity: 1 };

  return (
    <AnimatePresence>
      {open && cur && (
        <motion.div
          key="tour"
          className="fixed inset-0 z-[190]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduce ? 0 : 0.25 }}
        >
          {/* Blocks the app while the tour is up. */}
          <div className="absolute inset-0" onMouseDown={(e) => e.preventDefault()} />

          {/* Spotlight: a hole in the dim layer, drawn with a giant box-shadow. */}
          <motion.div
            aria-hidden
            className="fixed pointer-events-none rounded-[14px]"
            initial={false}
            animate={spot}
            transition={spring}
            style={{
              boxShadow: rect
                ? "0 0 0 9999px rgba(3,3,6,0.74), 0 0 0 1px rgba(237,237,239,0.28), 0 0 32px 4px rgba(237,237,239,0.10)"
                : "0 0 0 9999px rgba(3,3,6,0.78)",
            }}
          />

          {/* Card */}
          <motion.div
            ref={cardRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="mako-tour-title"
            aria-describedby="mako-tour-body"
            className="fixed top-0 left-0 rounded-[14px] border border-white/[0.12] bg-popover shadow-[0_24px_64px_rgba(0,0,0,0.6)] overflow-hidden"
            style={{ width: CARD_W, visibility: pos && !waiting ? "visible" : "hidden" }}
            initial={false}
            animate={pos ? { x: pos.x, y: pos.y } : undefined}
            transition={spring}
          >
            {/* Soft silver glow on top, like the Bias cards */}
            <div aria-hidden className="absolute inset-x-0 top-0 h-24 pointer-events-none" style={{ background: "radial-gradient(ellipse 80% 100% at 50% 0%, rgba(237,237,239,0.07), rgba(237,237,239,0) 70%)" }} />

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={cur.id}
                className="relative p-5 pb-4"
                initial={reduce ? false : { opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
              >
                <div className="text-[12px] font-medium text-txt-muted ds-num">
                  {first && !cur.target ? "Quick tour · about 30 seconds" : `${step + 1} of ${steps.length}`}
                </div>
                <h2 id="mako-tour-title" className="mt-1.5 text-[17px] font-semibold leading-[1.3] tracking-[-0.01em] text-txt-primary">{cur.title}</h2>
                <div id="mako-tour-body" className="mt-2 text-[14px] leading-[1.55] text-[#B4B4BA]">{cur.body}</div>
                {cur.hint && <div className="mt-3 text-[12.5px] leading-[1.5] text-txt-muted">{cur.hint}</div>}
              </motion.div>
            </AnimatePresence>

            {/* Progress + controls */}
            <div className="relative px-5 pb-5 flex items-center gap-3">
              <div className="flex items-center gap-1 flex-1" aria-hidden>
                {steps.map((s, i) => (
                  <span
                    key={s.id}
                    className="h-[3px] rounded-full transition-all duration-300"
                    style={{ width: i === step ? 16 : 6, background: i <= step ? "rgba(237,237,239,0.9)" : "rgba(255,255,255,0.14)" }}
                  />
                ))}
              </div>
              {!last && (
                <button onClick={() => onClose(false)} className="h-8 px-2 text-[13px] text-txt-muted hover:text-txt-primary transition-colors">
                  {labels?.skip ?? "Skip"}
                </button>
              )}
              {!first && (
                <button onClick={back} className="h-8 px-3 rounded-full text-[13px] font-medium text-txt-secondary hover:text-txt-primary hover:bg-white/[0.06] transition-colors">
                  {labels?.back ?? "Back"}
                </button>
              )}
              <button
                ref={nextRef}
                onClick={next}
                className="h-8 px-4 rounded-full bg-[#EDEDEF] text-[#0B0B0E] text-[13px] font-semibold hover:bg-white transition-colors outline-none focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:ring-offset-2 focus-visible:ring-offset-popover"
              >
                {last ? labels?.done ?? "Done" : first ? labels?.start ?? "Start tour" : labels?.next ?? "Next"}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
