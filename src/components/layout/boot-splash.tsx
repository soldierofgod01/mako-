"use client";
// Full-screen loading screen shown while the app boots (auth + account
// settings, up to ~3.5s). Server-rendered, so it's the first thing a visitor
// sees; fades out once the app is ready instead of popping.
import { useEffect, useState } from "react";
import AITextLoading from "@/components/ui/ai-text-loading";
import { useBoot } from "@/lib/boot";
import { ShaderBackground } from "@/components/ui/poba-shade";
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

export function BootSplash({ ready: booted }: { ready: boolean }) {
  const pageReady = useBoot((s) => s.pageReady);
  const [capped, setCapped] = useState(false);
  const [gone, setGone] = useState(false);
  // Setting up the shader holds the page for a moment, so it waits until the app has sent its
  // first requests. Then it fades in so it doesn't pop.
  const [shader, setShader] = useState(false);
  const [shaderOn, setShaderOn] = useState(false);
  useEffect(() => { const t = setTimeout(() => setShader(true), 60); return () => clearTimeout(t); }, []);
  useEffect(() => { if (!shader) return; const r = requestAnimationFrame(() => setShaderOn(true)); return () => cancelAnimationFrame(r); }, [shader]);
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
      {/* Same backdrop as the sign-in screen (AuthFrame): shader at 70% + dark centre fade */}
      <div className={`absolute inset-0 transition-opacity duration-700 ${shaderOn ? "opacity-[0.7]" : "opacity-0"}`}>
        {shader && <ShaderBackground className="absolute inset-0 h-full w-full" />}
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
              <div aria-hidden className="mako-boot-sheen absolute inset-0" />
            </div>
          </div>
          <span className={`${wordmark.className} text-[60px] leading-none tracking-[0.01em] uppercase -translate-y-[2.5px] bg-gradient-to-b from-[#F4F4F5] to-[#9A9AA2] bg-clip-text text-transparent select-none`}>Mako</span>
        </div>
        <AITextLoading texts={LINES} interval={1100} />
      </div>
    </div>
  );
}
