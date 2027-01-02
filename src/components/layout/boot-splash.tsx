"use client";
// Full-screen loading screen shown while the app boots (auth + account
// settings, up to ~3.5s). Server-rendered, so it's the first thing a visitor
// sees; fades out once the app is ready instead of popping.
import { useEffect, useState } from "react";
import { useBoot } from "@/lib/boot";
import bg from "./boot-bg.webp";
import grain from "./boot-grain.png";
import localFont from "next/font/local";

// Mako wordmark font (same as the makoapp.xyz lockup: Barlow Condensed 700, uppercase).
// Bundled with the app (src/app/fonts, OFL) and preloaded, so the first screen never
// flashes a fallback and builds don't depend on Google Fonts.
const wordmark = localFont({ src: "../../app/fonts/barlow-condensed-700.woff2", weight: "700", display: "swap" });

// Never hold the screen more than this after boot, even if the page's data is slow or failing.
const PAGE_WAIT_CAP_MS = 6000;

// Boot is ≤3.5s, so lines change fast and the first ones carry the most.
const LINES = [
  "Separating signal from noise…",
  "Scanning every market…",
  "Reading the tape…",
  "Syncing your settings…",
  "Almost ready…",
];

/** The status lines stacked in one spot; CSS shows them in turn (.mako-boot-line: 5 lines, 1.1s each). */
function BootLines({ className }: { className: string }) {
  return (
    <div className={`grid justify-items-center ${className}`}>
      {LINES.map((t, i) => (
        <span key={t} className="mako-boot-line col-start-1 row-start-1 whitespace-nowrap" style={{ animationDelay: `${i * 1.1}s` }}>
          {/* The dots hang outside so the words sit at true centre */}
          <span className="relative inline-block">{t.slice(0, -1)}<span className="absolute left-full top-0">…</span></span>
        </span>
      ))}
    </div>
  );
}

export function BootSplash({ ready: booted }: { ready: boolean }) {
  const pageReady = useBoot((s) => s.pageReady);
  const [capped, setCapped] = useState(false);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!booted) return;
    const t = setTimeout(() => setCapped(true), PAGE_WAIT_CAP_MS);
    return () => clearTimeout(t);
  }, [booted]);
  const ready = booted && (pageReady || capped);
  // While this screen is up, chart draw-in animations wait (globals.css: html[data-mako-booting]),
  // so they play as the screen fades instead of finishing unseen behind it.
  useEffect(() => {
    const root = document.documentElement;
    if (ready) delete root.dataset.makoBooting;
    else root.dataset.makoBooting = "1";
    return () => { delete root.dataset.makoBooting; };
  }, [ready]);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => setGone(true), 320);
    return () => clearTimeout(t);
  }, [ready]);
  if (gone) return null;
  return (
    <div
      aria-busy={!ready}
      aria-label="Loading Mako"
      className={`fixed inset-0 z-[200] bg-void flex items-center justify-center transition-opacity duration-300 ${ready ? "opacity-0 pointer-events-none" : "opacity-100"}`}
    >
      {/* The sign-in screen's backdrop, as one still frame that drifts. Everything that moves here only
          animates transform or opacity, so the browser can keep it smooth while the app loads. The live
          shader froze the page for ~0.6s while it was set up and stuttered on weaker graphics cards. */}
      <div aria-hidden className="absolute inset-0 overflow-hidden opacity-[0.7]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={bg.src} alt="" fetchPriority="high" draggable={false} className="mako-boot-bg absolute inset-0 h-full w-full object-fill select-none" />
        <div className="absolute inset-0 opacity-[0.035]" style={{ backgroundImage: `url(${grain.src})` }} />
      </div>
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{ background: "radial-gradient(ellipse 60% 55% at 50% 48%, rgba(3,3,6,0.75) 0%, rgba(3,3,6,0.3) 60%, rgba(3,3,6,0) 100%)" }}
      />
      <div className="relative flex flex-col items-center gap-5">
        {/* Lockup: star beside the wordmark, as on makoapp.xyz */}
        <div className="flex items-center gap-[18px]">
          <div className="relative w-16 h-16">
            <div className="mako-boot-glow absolute -inset-6 rounded-full bg-[radial-gradient(closest-side,rgba(220,232,247,0.18),transparent)]" />
            <div className="mako-boot-star relative w-16 h-16">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/mako-star.png" alt="" width={64} height={64} className="w-16 h-16 select-none" draggable={false} />
              {/* Light band clipped to the star's shape, same sweep as the status text */}
              <div aria-hidden className="mako-boot-sheen absolute inset-0 overflow-hidden"><div /></div>
            </div>
          </div>
          <span className={`${wordmark.className} text-[60px] leading-none tracking-[0.01em] uppercase -translate-y-[2.5px] bg-gradient-to-b from-[#F4F4F5] to-[#9A9AA2] bg-clip-text text-transparent select-none`}>Mako</span>
        </div>
        {/* Two copies of the same words: dim ones, and bright ones seen through a soft window that slides across. */}
        <div className="relative overflow-hidden px-10 py-2 mt-1.5 text-[13.5px] font-medium tracking-[-0.005em]">
          <BootLines className="text-[#77777F]" />
          <div aria-hidden className="mako-boot-window absolute inset-0">
            <div className="px-10 py-2"><BootLines className="text-[#F4F4F5]" /></div>
          </div>
        </div>
      </div>
    </div>
  );
}
