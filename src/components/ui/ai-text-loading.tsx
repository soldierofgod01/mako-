"use client";

/**
 * @author: @kokonutui
 * @description: AI Text Loading
 * @version: 1.0.0
 * @date: 2025-06-26
 * @license: MIT
 * @website: https://kokonutui.com
 * @github: https://github.com/kokonut-labs/kokonutui
 *
 * Mako changes: imports framer-motion (already in the app; `motion` is the same
 * library under its new name), silver shimmer on dark by default instead of the
 * bold 3xl light/dark gradient (Mako's cn() doesn't merge conflicting classes,
 * so colours are set here, not via className), no outer padding, hanging
 * ellipsis so lines ending in "…" look centred.
 */

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

interface AITextLoadingProps {
  texts?: string[];
  className?: string;
  interval?: number;
}

export default function AITextLoading({
  texts = [
    "Thinking...",
    "Processing...",
    "Analyzing...",
    "Computing...",
    "Almost...",
  ],
  className,
  interval = 1500,
}: AITextLoadingProps) {
  const [currentTextIndex, setCurrentTextIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTextIndex((prevIndex) => (prevIndex + 1) % texts.length);
    }, interval);

    return () => clearInterval(timer);
  }, [interval, texts.length]);

  return (
    <div className="flex items-center justify-center">
      <motion.div
        animate={{ opacity: 1 }}
        className="relative w-full px-4 py-2"
        initial={{ opacity: 0 }}
        transition={{ duration: 0.4 }}
      >
        <AnimatePresence mode="wait">
          <motion.div
            animate={{
              opacity: 1,
              y: 0,
              backgroundPosition: ["200% center", "-200% center"],
            }}
            className={cn(
              "flex min-w-max justify-center whitespace-nowrap bg-[length:200%_100%] bg-gradient-to-r from-[#5A5A62] via-[#F4F4F5] to-[#5A5A62] bg-clip-text font-medium text-[13.5px] tracking-[-0.005em] text-transparent",
              className
            )}
            exit={{ opacity: 0, y: -8 }}
            initial={{ opacity: 0, y: 8 }}
            key={currentTextIndex}
            transition={{
              opacity: { duration: 0.25 },
              y: { duration: 0.25 },
              backgroundPosition: {
                duration: 2.5,
                ease: "linear",
                repeat: Number.POSITIVE_INFINITY,
              },
            }}
          >
            {(() => {
              // Hanging ellipsis: centre the words, let the dots sit just outside
              // so the line looks centred (the light "…" otherwise pulls it left).
              const t = texts[currentTextIndex];
              const m = t.match(/^(.*?)(…|\.\.\.)$/);
              if (!m) return t;
              return (
                <span className="relative">
                  {m[1]}
                  <span className="absolute left-full top-0 text-[#8E8E96]" style={{ WebkitTextFillColor: "#8E8E96" }}>…</span>
                </span>
              );
            })()}
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
