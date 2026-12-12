// Pricing card, adapted from 21st.dev's pricing-card for Mako:
// Mako surfaces, no shadcn Button, and an optional glow on the header in
// the Bias card's colours (ice blue for Pro, low grey for Free).
import React from "react";
import { cn } from "@/lib/utils";

const GLOWS = {
  ice: "radial-gradient(140% 100% at 80% -20%, rgba(169,199,236,0.55), rgba(169,199,236,0.14) 45%, transparent 75%)",
  grey: "radial-gradient(140% 100% at 80% -20%, rgba(180,180,190,0.30), rgba(180,180,190,0.07) 45%, transparent 75%)",
} as const;

function Card({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("relative w-full rounded-2xl border border-white/[0.08] bg-[#070709] p-1.5", className)} {...props} />;
}

function Header({ className, children, glow, ...props }: React.ComponentProps<"div"> & { glow?: keyof typeof GLOWS }) {
  return (
    <div className={cn("relative mb-1 overflow-hidden rounded-xl border border-white/[0.06] bg-[#0B0B0E] p-4", className)} {...props}>
      {/* Top glass sheen */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-40" style={{ background: "linear-gradient(180deg, rgba(255,255,255,0.05) 0%, rgba(255,255,255,0.015) 45%, transparent 100%)" }} />
      {glow && <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: GLOWS[glow] }} />}
      <div className="relative">{children}</div>
    </div>
  );
}

function Plan({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("mb-6 flex items-center justify-between gap-2", className)} {...props} />;
}

function PlanName({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex items-center gap-2 text-[14.5px] font-medium text-[#B4B4BA]", className)} {...props} />;
}

function Badge({ className, ...props }: React.ComponentProps<"span">) {
  return <span className={cn("rounded-full border border-white/[0.16] px-2 py-0.5 text-[12.5px] text-white/80", className)} {...props} />;
}

function Price({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("mb-4 flex items-end gap-1", className)} {...props} />;
}

function MainPrice({ className, ...props }: React.ComponentProps<"span">) {
  return <span className={cn("ds-num text-[34px] font-semibold leading-none tracking-[-0.02em] text-white", className)} {...props} />;
}

function Period({ className, ...props }: React.ComponentProps<"span">) {
  return <span className={cn("pb-0.5 text-[14px] text-[#8E8E96]", className)} {...props} />;
}

function OriginalPrice({ className, ...props }: React.ComponentProps<"span">) {
  return <span className={cn("ds-num ml-auto pb-0.5 text-[15px] text-[#6B6B72] line-through", className)} {...props} />;
}

function Body({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("space-y-4 p-3", className)} {...props} />;
}

function Description({ className, ...props }: React.ComponentProps<"p">) {
  return <p className={cn("text-[13.5px] text-[#8E8E96]", className)} {...props} />;
}

function List({ className, ...props }: React.ComponentProps<"ul">) {
  return <ul className={cn("space-y-2.5", className)} {...props} />;
}

function ListItem({ className, ...props }: React.ComponentProps<"li">) {
  return <li className={cn("flex items-start gap-2.5 text-[14px] text-[#B4B4BA]", className)} {...props} />;
}

export { Card, Header, Plan, PlanName, Badge, Price, MainPrice, Period, OriginalPrice, Body, Description, List, ListItem };
