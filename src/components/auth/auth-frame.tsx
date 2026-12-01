import type { ReactNode } from "react";
import { ShaderBackground } from "@/components/ui/poba-shade";

// Shared backdrop for the sign-in screens: animated shader behind,
// content centred on top.
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-screen w-screen overflow-hidden bg-void">
      {/* Dimmed so the card, not the backdrop, holds the eye */}
      <ShaderBackground className="absolute inset-0 h-full w-full opacity-[0.45]" />
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{ background: "radial-gradient(ellipse 60% 55% at 50% 48%, rgba(3,3,6,0.75) 0%, rgba(3,3,6,0.35) 60%, rgba(3,3,6,0.15) 100%)" }}
      />
      <div className="relative z-10 min-h-screen flex flex-col items-center justify-center px-4 py-10">
        {children}
        <p className="mt-6 text-[12px] text-txt-muted">
          Mako is in private beta ·{" "}
          <a href="https://makoapp.xyz/#join" className="text-txt-secondary hover:text-txt-primary underline-offset-2 hover:underline transition-colors">
            Join the waitlist
          </a>
        </p>
      </div>
    </div>
  );
}
