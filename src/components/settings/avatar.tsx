"use client";
// The user's mark: a Phosphor glyph (or their initial) on a dark disc, with
// the glyph and a faint ring in their chosen tint. Used in the nav rail
// account button and in Settings.
import { Anchor, Crown, Diamond, FishSimple, Flame, Lightning, Moon, Mountains, Planet, Star, Target, Waves, type Icon as PhIcon } from "@phosphor-icons/react";
import { accentHex, type AccentId, type MarkId } from "@/lib/prefs/prefs";

const GLYPH: Record<Exclude<MarkId, "initial">, PhIcon> = {
  star: Star, bolt: Lightning, wave: Waves, flame: Flame, diamond: Diamond, crown: Crown,
  planet: Planet, target: Target, mountain: Mountains, anchor: Anchor, fish: FishSimple, moon: Moon,
};

export function Avatar({ mark, tint, initial, size = 32 }: { mark: MarkId; tint: AccentId; initial: string; size?: number }) {
  const c = accentHex(tint);
  const G = mark === "initial" ? null : GLYPH[mark];
  return (
    <span
      style={{
        width: size, height: size,
        color: c,
        background: `radial-gradient(120% 120% at 30% 20%, ${c}26 0%, #101014 62%)`,
        boxShadow: `inset 0 0 0 1px ${c}38`,
      }}
      className="rounded-full flex items-center justify-center shrink-0 select-none"
    >
      {G ? <G size={Math.round(size * 0.5)} weight="fill" /> : (
        <span style={{ fontSize: Math.round(size * 0.42) }} className="font-semibold leading-none">{initial}</span>
      )}
    </span>
  );
}
