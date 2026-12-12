"use client";
// Full-screen loading screen shown while the app boots (auth + account
// settings, up to ~3.5s). Server-rendered, so it's the first thing a visitor
// sees; fades out once the app is ready instead of popping.
import { useEffect, useState } from "react";

export function BootSplash({ ready }: { ready: boolean }) {
  const [gone, setGone] = useState(false);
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
      <div className="flex flex-col items-center gap-7">
        <div className="relative w-16 h-16">
          <div className="mako-boot-glow absolute -inset-6 rounded-full bg-[radial-gradient(closest-side,rgba(220,232,247,0.18),transparent)]" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mako-star.png" alt="" width={64} height={64} className="mako-boot-star relative w-16 h-16 select-none" draggable={false} />
        </div>
        <div className="w-[120px] h-[2px] rounded-full bg-white/[0.06] overflow-hidden">
          <div className="mako-boot-bar h-full w-[40%] rounded-full bg-gradient-to-r from-transparent via-[#C9D2DC] to-transparent" />
        </div>
      </div>
    </div>
  );
}
