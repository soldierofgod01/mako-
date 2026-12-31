"use client";
// Digits that roll to their new value (Number Flow, MIT). Takes the text you'd
// have shown anyway ("+$1.24B", "47,861.5") and animates only its number.
// Don't use it in the order book, the tape or the Bias panel: the first two change
// too fast, and the Bias panel is captured for screenshots, which can't see inside it.
import NumberFlow from "@number-flow/react";

const PARTS = /^([^\d]*)(\d[\d,]*)(?:\.(\d+))?(.*)$/;
const SPIN = { duration: 450, easing: "cubic-bezier(.22,.8,.3,1)" };
const FADE = { duration: 200, easing: "ease-out" };

/** `id`: what the number belongs to (the coin). When it changes the number swaps instead of rolling. */
export function Roll({ text, id }: { text: string; id?: string }) {
  const m = PARTS.exec(text);
  if (!m) return <>{text}</>;
  const [, prefix, int, frac = "", suffix] = m;
  return (
    <NumberFlow
      key={id}
      value={Number(`${int.replace(/,/g, "")}.${frac || 0}`)}
      prefix={prefix} suffix={suffix} locales="en-US"
      format={{ minimumFractionDigits: frac.length, maximumFractionDigits: frac.length, useGrouping: int.includes(",") }}
      transformTiming={SPIN} spinTiming={SPIN} opacityTiming={FADE}
      style={{ "--number-flow-mask-height": "0.15em" } as React.CSSProperties}
    />
  );
}
