"use client";
// Full-screen loading screen shown while the app boots (auth + account
// settings, up to ~3.5s). Server-rendered, so it's the first thing a visitor
// sees; fades out once the app is ready instead of popping.
import { useEffect, useState } from "react";
import AITextLoading from "@/components/ui/ai-text-loading";
import { useBoot } from "@/lib/boot";
import { ShaderBackground } from "@/components/ui/poba-shade";
import { Barlow_Condensed } from "next/font/google";

// Mako wordmark font (same as the makoapp.xyz lockup: Barlow Condensed 700, uppercase).
// next/font self-hosts and preloads it, so the first screen never flashes a fallback.
const wordmark = Barlow_Condensed({ weight: "700", subsets: ["latin"], display: "swap" });

// Never hold the screen more than this after boot, even if the page's data is slow or failing.
const PAGE_WAIT_CAP_MS = 6000;

// Boot is ≤3.5s, so lines change fast and the first ones carry the most.
const LINES = [
  "Connecting to Hyperliquid…",
  "Reading the tape…",
  "Loading order flow…",
  "Syncing your settings…",
  "Almost ready…",
];

export function BootSplash({ ready: booted }: { ready: boolean }) {
  const pageReady = useBoot((s) => s.pageReady);
  const [capped, setCapped] = useState(false);
  const [gone, setGone] = useState(false);
  // The shader starts after hydration; fade it in so it doesn't pop.
  const [shaderOn, setShaderOn] = useState(false);
  useEffect(() => { const r = requestAnimationFrame(() => setShaderOn(true)); return () => cancelAnimationFrame(r); }, []);
  useEffect(() => {
    if (!booted) return;
    const t = setTimeout(() => setCapped(true), PAGE_WAIT_CAP_MS);
    return () => clearTimeout(t);
  }, [booted]);
  const ready = booted && (pageReady || capped);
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
        <ShaderBackground className="absolute inset-0 h-full w-full" />
      </div>
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{ background: "radial-gradient(ellipse 60% 55% at 50% 48%, rgba(3,3,6,0.75) 0%, rgba(3,3,6,0.3) 60%, rgba(3,3,6,0) 100%)" }}
      />
      <div className="relative flex flex-col items-center gap-4">
        {/* Lockup: star beside the wordmark, as on makoapp.xyz */}
        <div className="flex items-center gap-3.5">
          <div className="relative w-[52px] h-[52px]">
            <div className="mako-boot-glow absolute -inset-5 rounded-full bg-[radial-gradient(closest-side,rgba(220,232,247,0.18),transparent)]" />
            <div className="mako-boot-star relative w-[52px] h-[52px]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/mako-star.png" alt="" width={52} height={52} className="w-[52px] h-[52px] select-none" draggable={false} />
              {/* Light band clipped to the star's shape, same sweep as the status text */}
              <div aria-hidden className="mako-boot-sheen absolute inset-0" />
            </div>
          </div>
          <span className={`${wordmark.className} text-[48px] leading-none tracking-[0.01em] uppercase -translate-y-[2px] bg-gradient-to-b from-[#F4F4F5] to-[#9A9AA2] bg-clip-text text-transparent select-none`}>Mako</span>
        </div>
        <AITextLoading texts={LINES} interval={1100} />
      </div>
    </div>
  );
}
