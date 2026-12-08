// ════════════════════════════════════════════════════════════════
// App themes — palettes for the whole app (MMT-style), dark only for now.
// Each theme sets the surface steps (void → card → panel → raised), text
// levels, card edge, the selection accent and the up/down data colours.
// Applied as CSS variables on <html>; every Tailwind colour token
// (bg-bg-base, text-txt-secondary, text-positive…) reads them.
// ════════════════════════════════════════════════════════════════

export type AppThemeId = "mako" | "graphite" | "oled" | "midnight" | "nordic" | "violet" | "lagoon" | "ember";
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
  { id: "mako", label: "Mako", sub: "The original near-black", void: "#020202", base: "#070709", panel: "#0B0B0E", elevated: "#0F0F13", elevated2: "#131318", tile: "#0C0C0F", popover: "#141417", chip: "#26262B", txt1: "#EDEDEF", txt2: "#9B9BA0", txt3: "#6B6B72", edge: "rgba(255,255,255,0.065)", accent: "#EDEDEF", up: "#1FB880", down: "#EF4444" },
  { id: "graphite", label: "Graphite", sub: "Softer charcoal greys", void: "#0B0B0C", base: "#131315", panel: "#18181B", elevated: "#1D1D21", elevated2: "#232328", tile: "#17171A", popover: "#1E1E22", chip: "#2E2E34", txt1: "#F1F1F3", txt2: "#A3A3AA", txt3: "#74747C", edge: "rgba(255,255,255,0.075)", accent: "#FFFFFF", up: "#22C55E", down: "#EF4444" },
  { id: "oled", label: "OLED", sub: "Pure black, sharper edges", void: "#000000", base: "#000000", panel: "#07070A", elevated: "#0D0D10", elevated2: "#141418", tile: "#050507", popover: "#0E0E11", chip: "#202024", txt1: "#FFFFFF", txt2: "#A0A0A8", txt3: "#6A6A72", edge: "rgba(255,255,255,0.11)", accent: "#FFFFFF", up: "#1FB880", down: "#EF4444" },
  { id: "midnight", label: "Midnight", sub: "Deep navy, soft blue", void: "#090A12", base: "#0F111A", panel: "#141723", elevated: "#191C2A", elevated2: "#1F2333", tile: "#121520", popover: "#1A1D2B", chip: "#2A2F42", txt1: "#E4E7F4", txt2: "#9AA0BC", txt3: "#686E8C", edge: "rgba(160,175,255,0.08)", accent: "#8AB4FF", up: "#4ADE80", down: "#F7768E" },
  { id: "nordic", label: "Nordic", sub: "Cool slate, frost accents", void: "#181C23", base: "#20252E", panel: "#262C36", elevated: "#2C333E", elevated2: "#343C48", tile: "#232932", popover: "#2B313C", chip: "#3B4350", txt1: "#ECEFF4", txt2: "#AEB6C4", txt3: "#7B8494", edge: "rgba(216,222,233,0.08)", accent: "#88C0D0", up: "#A3BE8C", down: "#BF616A" },
  { id: "violet", label: "Violet", sub: "Plum surfaces, lilac accent", void: "#100F16", base: "#17161F", panel: "#1D1B27", elevated: "#23212F", elevated2: "#2A2838", tile: "#1A1923", popover: "#22202D", chip: "#353247", txt1: "#F3F2F8", txt2: "#B0AECB", txt3: "#7A7898", edge: "rgba(200,180,255,0.08)", accent: "#BD93F9", up: "#50FA7B", down: "#FF5C6C" },
  { id: "lagoon", label: "Lagoon", sub: "Dark teal, Hyperliquid mint", void: "#030F0D", base: "#071714", panel: "#0B1F1B", elevated: "#0F2722", elevated2: "#142F29", tile: "#091B17", popover: "#0F2420", chip: "#1C3A33", txt1: "#E6F4F0", txt2: "#93B3AA", txt3: "#5F7F76", edge: "rgba(120,240,210,0.08)", accent: "#50E3C2", up: "#50E3C2", down: "#ED7088" },
  { id: "ember", label: "Ember", sub: "Warm coffee browns", void: "#0C0A08", base: "#13100D", panel: "#191511", elevated: "#201A15", elevated2: "#27201A", tile: "#16120F", popover: "#1F1914", chip: "#33291F", txt1: "#F4EDE5", txt2: "#B3A699", txt3: "#7E7264", edge: "rgba(255,220,180,0.07)", accent: "#E8B77D", up: "#3FB68B", down: "#E5534B" },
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
