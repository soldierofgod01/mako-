// ════════════════════════════════════════════════════════════════
// The user's own Mako: profile, trading defaults, chart look, accent.
// One JSON blob under "mako:prefs:v1" (so it rides the account sync like
// every other "mako:" key). Read after sync has hydrated — call loadPrefs().
// ════════════════════════════════════════════════════════════════
import { create } from "zustand";
import type { ChartInterval } from "@/lib/hooks/use-orderflow";
import { APP_THEMES, RADIUS_PX, appTheme, type AppThemeId, type RadiusId } from "./app-themes";

export const PREFS_KEY = "mako:prefs:v1";

// ─── Accent ──────────────────────────────────────────────────────
// Tints selected states (active tabs, pills, nav item). Silver is the
// original look, so nothing changes unless the user picks another.
export type AccentId = "silver" | "mint" | "ice" | "violet" | "rose" | "sand";
/** "theme" = use the app theme's own accent. */
export type AccentPick = AccentId | "theme";
export const ACCENTS: { id: AccentId; label: string; hex: string }[] = [
  { id: "silver", label: "Silver", hex: "#EDEDEF" },
  { id: "mint", label: "Mint", hex: "#5EEAB0" },
  { id: "ice", label: "Ice", hex: "#9CCBFF" },
  { id: "violet", label: "Violet", hex: "#B9A7FF" },
  { id: "rose", label: "Rose", hex: "#FFA3BF" },
  { id: "sand", label: "Sand", hex: "#E8D3AE" },
];
export const accentHex = (id: AccentId) => (ACCENTS.find((a) => a.id === id) ?? ACCENTS[0]).hex;
/** The accent actually shown: the user's pick, or the app theme's own. */
export const resolveAccent = (pick: AccentPick, theme: AppThemeId) => (pick === "theme" ? appTheme(theme).accent : accentHex(pick));

// ─── Profile marks (avatar) ──────────────────────────────────────
export type MarkId = "initial" | "star" | "bolt" | "wave" | "flame" | "diamond" | "crown" | "planet" | "target" | "mountain" | "anchor" | "fish" | "moon";
export const MARKS: { id: MarkId; label: string }[] = [
  { id: "initial", label: "Initial" },
  { id: "star", label: "Star" },
  { id: "bolt", label: "Bolt" },
  { id: "wave", label: "Wave" },
  { id: "flame", label: "Flame" },
  { id: "diamond", label: "Diamond" },
  { id: "crown", label: "Crown" },
  { id: "planet", label: "Planet" },
  { id: "target", label: "Target" },
  { id: "mountain", label: "Peak" },
  { id: "anchor", label: "Anchor" },
  { id: "fish", label: "Shark" },
  { id: "moon", label: "Moon" },
];

// ─── Chart look ──────────────────────────────────────────────────
export interface ChartLook {
  /** A built-in theme id, a saved theme's id ("u:…"), or "custom" after manual edits. */
  theme: ChartThemeId | "custom" | `u:${string}`;
  up: string;
  down: string;
  /** "card" = the panel shows through (Mako default); otherwise a solid colour. */
  bg: "card" | string;
  grid: "horz" | "both" | "none";
  crosshair: "dashed" | "dotted" | "solid";
  magnet: boolean;
  /** Last price on the axis: label, dotted line across the chart, both, or neither. */
  lastPrice: "both" | "label" | "line" | "off";
  /** Time left in the bar, under the last-price label. */
  countdown: boolean;
  /** High / low of the visible range as small labels. */
  hiLo: boolean;
  /** Coin and timeframe written faintly across the chart. */
  watermark: boolean;
  /** Empty bars kept right of the last candle. */
  rightMargin: number;
  /** Switching timeframe keeps the same start and end time on screen. */
  keepRange: boolean;
  textSize: 11 | 12 | 13 | 14;
  /** "local" = the browser's zone. */
  tz: string;
}
export type ChartThemeId = "mako" | "silver" | "classic" | "mono" | "contrast" | "colourblind" | "redup" | "redblue"
  | "ice" | "volt" | "neon" | "ocean" | "copper" | "sage" | "gold" | "blush";
/** The part of the look a theme sets (colours and canvas); display options stay the user's. */
export type ThemeLook = Pick<ChartLook, "up" | "down" | "bg" | "grid" | "crosshair">;
export const CHART_THEMES: { id: ChartThemeId; label: string; sub: string; look: ThemeLook }[] = [
  { id: "mako", label: "Mako", sub: "Emerald and red on the panel", look: { up: "#1FB880", down: "#EF4444", bg: "card", grid: "horz", crosshair: "dashed" } },
  { id: "silver", label: "Silver", sub: "Grey candles, colour only for buying and selling", look: { up: "#E6E6EA", down: "#4A4A53", bg: "card", grid: "horz", crosshair: "dashed" } },
  { id: "classic", label: "Classic", sub: "Teal and red, full grid", look: { up: "#089981", down: "#F23645", bg: "#0E0F13", grid: "both", crosshair: "dashed" } },
  { id: "mono", label: "Mono", sub: "White up, grey down, no colour", look: { up: "#EDEDEF", down: "#5C5C66", bg: "card", grid: "none", crosshair: "dotted" } },
  { id: "contrast", label: "High contrast", sub: "Bright candles on pure black", look: { up: "#00E676", down: "#FF3D57", bg: "#000000", grid: "horz", crosshair: "solid" } },
  { id: "colourblind", label: "Colour-blind", sub: "Blue up, orange down", look: { up: "#3B82F6", down: "#F59E0B", bg: "card", grid: "horz", crosshair: "dashed" } },
  // Red means up in China, Japan and Korea.
  { id: "redup", label: "Red up", sub: "Red up, green down (China, Japan)", look: { up: "#F23645", down: "#1FB880", bg: "card", grid: "horz", crosshair: "dashed" } },
  { id: "redblue", label: "Red & blue", sub: "Red up, blue down (Korea)", look: { up: "#F04452", down: "#3182F6", bg: "card", grid: "horz", crosshair: "dashed" } },
  { id: "ice", label: "Ice", sub: "White up, steel blue down", look: { up: "#E8EEF5", down: "#4F7CFF", bg: "card", grid: "horz", crosshair: "dashed" } },
  { id: "volt", label: "Volt", sub: "Electric yellow up, red down", look: { up: "#E4FF3A", down: "#FF4D4D", bg: "card", grid: "horz", crosshair: "dashed" } },
  { id: "neon", label: "Neon", sub: "Cyan up, magenta down", look: { up: "#00E5FF", down: "#FF2BD6", bg: "#000000", grid: "none", crosshair: "solid" } },
  { id: "ocean", label: "Ocean", sub: "Teal up, indigo down", look: { up: "#2DD4BF", down: "#6366F1", bg: "card", grid: "horz", crosshair: "dashed" } },
  { id: "copper", label: "Copper", sub: "Sand up, rust down", look: { up: "#E7C79A", down: "#B5562E", bg: "card", grid: "horz", crosshair: "dotted" } },
  { id: "sage", label: "Sage", sub: "Muted green and clay, easy on the eyes", look: { up: "#8FBF9F", down: "#C97B6B", bg: "card", grid: "horz", crosshair: "dotted" } },
  { id: "gold", label: "Gold", sub: "Gold up, grey down", look: { up: "#F5C451", down: "#5C5C66", bg: "card", grid: "none", crosshair: "dotted" } },
  { id: "blush", label: "Blush", sub: "White up, rose down", look: { up: "#F5F5F7", down: "#F43F5E", bg: "card", grid: "horz", crosshair: "dashed" } },
];
export const DEFAULT_LOOK: ChartLook = {
  theme: "mako", ...CHART_THEMES[0].look,
  lastPrice: "both", countdown: true, hiLo: true, watermark: false, rightMargin: 8, keepRange: false,
  magnet: false, textSize: 12, tz: "local",
};
export const themeLookOf = (l: ChartLook): ThemeLook => ({ up: l.up, down: l.down, bg: l.bg, grid: l.grid, crosshair: l.crosshair });
export interface SavedTheme { id: `u:${string}`; name: string; look: ThemeLook }
export const MAX_SAVED_THEMES = 8;
export const TIMEZONES: { v: string; label: string }[] = [
  { v: "local", label: "My computer" },
  { v: "UTC", label: "UTC" },
  { v: "America/New_York", label: "New York" },
  { v: "America/Chicago", label: "Chicago" },
  { v: "America/Los_Angeles", label: "Los Angeles" },
  { v: "Europe/London", label: "London" },
  { v: "Europe/Berlin", label: "Berlin" },
  { v: "Asia/Dubai", label: "Dubai" },
  { v: "Asia/Kolkata", label: "India" },
  { v: "Asia/Singapore", label: "Singapore" },
  { v: "Asia/Hong_Kong", label: "Hong Kong" },
  { v: "Asia/Tokyo", label: "Tokyo" },
  { v: "Australia/Sydney", label: "Sydney" },
];

// ─── The whole thing ─────────────────────────────────────────────
export type StartPage = "last" | "screener" | "terminal" | "analytics";
export interface Prefs {
  profile: { name: string; handle: string; mark: MarkId; tint: AccentId };
  trading: {
    /** null = reopen the last coin. */
    coin: string | null;
    /** null = reopen the last timeframe. */
    tf: ChartInterval | null;
    start: StartPage;
    /** Timeframes shown as buttons in the chart toolbar. */
    pinned: ChartInterval[];
  };
  look: ChartLook;
  /** Chart themes the user saved ("Save as theme"). */
  themes: SavedTheme[];
  /** Whole-app palette (Settings → Appearance). */
  appTheme: AppThemeId;
  /** Card corner radius. */
  radius: RadiusId;
  accent: AccentPick;
  /** Set once the user has saved their profile at least once. */
  setupAt: number | null;
}
export const DEFAULT_PINNED: ChartInterval[] = ["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w"];
export const DEFAULT_PREFS: Prefs = {
  profile: { name: "", handle: "", mark: "initial", tint: "silver" },
  trading: { coin: null, tf: null, start: "last", pinned: DEFAULT_PINNED },
  look: DEFAULT_LOOK,
  themes: [],
  appTheme: "mako",
  radius: "default",
  accent: "theme",
  setupAt: null,
};

const HEX = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
/** Parse defensively: a bad or old blob never breaks the app, unknown values fall back. */
export function parsePrefs(raw: string | null): Prefs {
  if (!raw) return DEFAULT_PREFS;
  try {
    const p = JSON.parse(raw) as Partial<Prefs>;
    const rawLook = (p.look ?? {}) as Partial<ChartLook> & { priceLine?: boolean };
    const look = { ...DEFAULT_LOOK, ...rawLook } as ChartLook;
    // Older blobs had a single on/off "priceLine".
    if (rawLook.lastPrice == null && rawLook.priceLine === false) look.lastPrice = "label";
    delete (look as { priceLine?: boolean }).priceLine;
    if (!["both", "label", "line", "off"].includes(look.lastPrice)) look.lastPrice = "both";
    look.rightMargin = Math.max(0, Math.min(60, Math.round(Number(look.rightMargin) || 0)));
    if (!HEX.test(look.up)) look.up = DEFAULT_LOOK.up;
    if (!HEX.test(look.down)) look.down = DEFAULT_LOOK.down;
    if (look.bg !== "card" && !HEX.test(look.bg)) look.bg = "card";
    if (![11, 12, 13, 14].includes(look.textSize)) look.textSize = 12;
    const trading = { ...DEFAULT_PREFS.trading, ...(p.trading ?? {}) };
    if (!Array.isArray(trading.pinned) || !trading.pinned.length) trading.pinned = DEFAULT_PINNED;
    return {
      profile: { ...DEFAULT_PREFS.profile, ...(p.profile ?? {}) },
      trading,
      look,
      themes: Array.isArray(p.themes)
        ? p.themes.filter((t) => t && typeof t.name === "string" && String(t.id).startsWith("u:") && t.look && HEX.test(t.look.up) && HEX.test(t.look.down)).slice(0, MAX_SAVED_THEMES)
        : [],
      appTheme: APP_THEMES.some((t) => t.id === p.appTheme) ? (p.appTheme as AppThemeId) : "mako",
      radius: p.radius && p.radius in RADIUS_PX ? p.radius : "default",
      accent: p.accent === "theme" || ACCENTS.some((a) => a.id === p.accent) ? (p.accent as AccentPick) : "theme",
      setupAt: typeof p.setupAt === "number" ? p.setupAt : null,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

interface PrefsStore extends Prefs {
  loaded: boolean;
  load: () => void;
  update: (f: (p: Prefs) => Prefs) => void;
  settingsOpen: false | SettingsTab;
  openSettings: (tab?: SettingsTab) => void;
  closeSettings: () => void;
}
export type SettingsTab = "profile" | "plan" | "trading" | "chart" | "admin";

const pick = (s: PrefsStore): Prefs => ({ profile: s.profile, trading: s.trading, look: s.look, themes: s.themes, appTheme: s.appTheme, radius: s.radius, accent: s.accent, setupAt: s.setupAt });

export const usePrefs = create<PrefsStore>((set, get) => ({
  ...DEFAULT_PREFS,
  loaded: false,
  load: () => {
    let raw: string | null = null;
    try { raw = localStorage.getItem(PREFS_KEY); } catch { /* ignore */ }
    set({ ...parsePrefs(raw), loaded: true });
  },
  update: (f) => {
    const next = f(pick(get()));
    set(next);
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  },
  settingsOpen: false,
  openSettings: (tab = "profile") => set({ settingsOpen: tab }),
  closeSettings: () => set({ settingsOpen: false }),
}));

/** Name to show: the profile name, else the email's local part. */
export function displayName(p: Prefs["profile"], email?: string | null) {
  return p.name.trim() || (email ? email.split("@")[0] : "Trader");
}
export function cleanHandle(h: string) {
  return h.replace(/^@+/, "").replace(/[^A-Za-z0-9_]/g, "").slice(0, 20);
}
