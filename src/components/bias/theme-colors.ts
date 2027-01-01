// Indicator and profile colours that follow the chart theme.
// A setting saved as "auto" (the default) takes the theme's candle colour.

/** A dim grey "down" candle (Mono, Gold) is too faint once drawn as a see-through
 *  fill, so greys are lifted. Real colours are left exactly as the theme has them. */
export function fillColor(hex: string): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return hex;
  const n = parseInt(hex.slice(1), 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const luma = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  if (Math.max(...rgb) - Math.min(...rgb) >= 32 || luma >= 0.5) return hex;
  const t = (0.5 - luma) / (1 - luma);
  return `#${rgb.map((v) => Math.round(v + (255 - v) * t).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

export interface ThemePair { up: string; down: string }
/** Silver: candles stay grey and only buying / selling is coloured. */
export const SILVER: ThemePair = { up: "#E6E6EA", down: "#4A4A53" };
const SILVER_FLOW: ThemePair = { up: "#2FBF8F", down: "#E5566B" };
export const themePair = (look: ThemePair): ThemePair =>
  look.up === SILVER.up && look.down === SILVER.down ? SILVER_FLOW : { up: fillColor(look.up), down: fillColor(look.down) };
export const autoColor = (value: string, side: keyof ThemePair, pair: ThemePair) => (value === "auto" ? pair[side] : value);
