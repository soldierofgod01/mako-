"use client";
// The user's avatar: their initial on a dark disc, tinted with a colour picked
// from their account id. Random per user, but the same on every device and
// every visit (no setting to manage). Used in the nav rail and in Settings.

const COLOURS = [
  "#9CCBFF", "#B9A7FF", "#FFA3BF", "#E8D3AE", "#7FE0C2", "#F5B97A",
  "#8FD3FF", "#D7A8FF", "#FF9E8A", "#C8E38A", "#7FB8FF", "#F0C4E8",
];

/** Stable colour for a user id (FNV-1a hash → palette). */
export function avatarColour(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return COLOURS[(h >>> 0) % COLOURS.length];
}

export function Avatar({ seed, initial, size = 32 }: { seed: string; initial: string; size?: number }) {
  const c = avatarColour(seed);
  return (
    <span
      style={{
        width: size, height: size, color: c,
        background: `radial-gradient(120% 120% at 30% 20%, ${c}2E 0%, #101014 62%)`,
        boxShadow: `inset 0 0 0 1px ${c}40`,
      }}
      className="rounded-full flex items-center justify-center shrink-0 select-none"
    >
      <span style={{ fontSize: Math.round(size * 0.42) }} className="font-semibold leading-none">{initial || "?"}</span>
    </span>
  );
}
