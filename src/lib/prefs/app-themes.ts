// ════════════════════════════════════════════════════════════════
// App shades — the whole app in Mako's own near-black family only.
// (8 Dec: coloured palettes like navy / plum / teal were tried and dropped —
// Sid: they ruin the Mako vibe.) Each shade sets the surface steps
// (void → card → panel → raised), text levels, card edge, accent, up/down.
// Applied as CSS variables on <html>; every Tailwind colour token
// (bg-bg-base, text-txt-secondary, text-positive…) reads them.
// ════════════════════════════════════════════════════════════════

export type AppThemeId = "mako" | "graphite" | "oled";
export interface AppTheme {
  id: AppThemeId;
  label: string;
  sub: string;
  /** Behind the cards. */
  void: string;
  /** Card surface. */
  base: string;
  /** One step up (inner panels, hover). */
  panel: string;
  elevated: string;
  elevated2: string;
  /** Tiles inside cards (Analytics). */
  tile: string;
  /** Menus, dialogs. */
  popover: string;
  /** Small labels, toasts, axis tags. */
  chip: string;
  txt1: string;
  txt2: string;
  txt3: string;
  /** Card edge, as rgba. */
  edge: string;
  accent: string;
  up: string;
  down: string;
}

export const APP_THEMES: AppTheme[] = [
  { id: "mako", label: "Mako", sub: "The original near-black", void: "#020202", base: "#070709", panel: "#0B0B0E", elevated: "#0F0F13", elevated2: "#131318", tile: "#0C0C0F", popover: "#0B0B0E", chip: "#131318", txt1: "#EDEDEF", txt2: "#9B9BA0", txt3: "#6B6B72", edge: "rgba(255,255,255,0.065)", accent: "#EDEDEF", up: "#1FB880", down: "#EF4444" },
  { id: "graphite", label: "Graphite", sub: "Slightly lifted greys", void: "#0B0B0C", base: "#131315", panel: "#18181B", elevated: "#1D1D21", elevated2: "#232328", tile: "#17171A", popover: "#1E1E22", chip: "#2E2E34", txt1: "#F1F1F3", txt2: "#A3A3AA", txt3: "#74747C", edge: "rgba(255,255,255,0.075)", accent: "#FFFFFF", up: "#1FB880", down: "#EF4444" },
  { id: "oled", label: "OLED", sub: "Pure black, sharper edges", void: "#000000", base: "#000000", panel: "#07070A", elevated: "#0D0D10", elevated2: "#141418", tile: "#050507", popover: "#0E0E11", chip: "#202024", txt1: "#FFFFFF", txt2: "#A0A0A8", txt3: "#6A6A72", edge: "rgba(255,255,255,0.11)", accent: "#FFFFFF", up: "#1FB880", down: "#EF4444" },
];
export const appTheme = (id: string) => APP_THEMES.find((t) => t.id === id) ?? APP_THEMES[0];

export type RadiusId = "none" | "small" | "default" | "large";
export const RADIUS_PX: Record<RadiusId, number> = { none: 2, small: 6, default: 12, large: 18 };

/** CSS variables for a theme (+ the user's accent and corner radius). */
export function themeVars(t: AppTheme, accentHex: string, radius: RadiusId): Record<string, string> {
  return {
    "--color-void": t.void,
    "--color-bg-base": t.base,
    "--color-panel": t.panel,
    "--color-elevated": t.elevated,
    "--color-elevated-2": t.elevated2,
    "--color-tile": t.tile,
    "--color-popover": t.popover,
    "--color-chip": t.chip,
    // Legacy aliases follow the same steps.
    "--color-surface-0": t.base,
    "--color-surface-1": t.panel,
    "--color-surface-2": t.elevated,
    "--color-surface-3": t.elevated2,
    "--color-panel-1": t.elevated2,
    "--color-panel-2": t.elevated2,
    "--color-panel-3": t.popover,
    "--color-panel-4": t.chip,
    "--color-txt-primary": t.txt1,
    "--color-txt-secondary": t.txt2,
    "--color-txt-muted": t.txt3,
    "--color-positive": t.up,
    "--color-negative": t.down,
    "--card-edge": t.edge,
    "--color-sel": accentHex,
    "--card-radius": `${RADIUS_PX[radius]}px`,
  };
}
