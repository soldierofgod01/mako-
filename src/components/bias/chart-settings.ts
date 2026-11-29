// Per-indicator settings for the Terminal chart. Every field is a short list of
// choices (rendered as pills), so nothing can be set to a broken value.
import type { ChartInterval } from "@/lib/hooks/use-orderflow";
import type { IndicatorId } from "./orderflow-chart";

export interface ChartSettings {
  volume: { height: number };
  vwap: { bands: "off" | "1" | "2" };
  vpvr: { rows: number; width: number; side: "right" | "left"; lines: "on" | "off" };
  profile: { rows: number; width: number; side: "right" | "left"; lines: "on" | "off" };
  cvd: { reset: "never" | "daily" };
  rv: { length: number };
  gex: { count: number };
  liqs: { count: number; range: number };
  regimes: { window: number };
}

export const DEFAULT_SETTINGS: ChartSettings = {
  volume: { height: 18 },
  vwap: { bands: "1" },
  vpvr: { rows: 80, width: 22, side: "right", lines: "on" },
  profile: { rows: 48, width: 22, side: "right", lines: "on" },
  cvd: { reset: "never" },
  rv: { length: 30 },
  gex: { count: 4 },
  liqs: { count: 6, range: 15 },
  regimes: { window: 24 },
};

export const SETTINGS_KEY = "mako:chart:settings:v1";

/** Merge saved settings over the defaults, dropping anything unknown or malformed. */
export function loadSettings(raw: string | null): ChartSettings {
  const out = structuredClone(DEFAULT_SETTINGS) as unknown as Record<string, Record<string, unknown>>;
  if (!raw) return out as unknown as ChartSettings;
  try {
    const saved = JSON.parse(raw) as Record<string, Record<string, unknown>>;
    for (const [id, fields] of Object.entries(SETTING_FIELDS)) {
      for (const f of fields ?? []) {
        const v = saved?.[id]?.[f.key];
        if (f.options.some((o) => o.v === v)) out[id][f.key] = v;
      }
    }
  } catch { /* ignore */ }
  return out as unknown as ChartSettings;
}

export interface SettingField {
  key: string;
  label: string;
  options: { v: string | number; label: string }[];
}

export const SETTING_FIELDS: Partial<Record<IndicatorId, SettingField[]>> = {
  volume: [
    { key: "height", label: "Height", options: [{ v: 12, label: "Small" }, { v: 18, label: "Medium" }, { v: 26, label: "Large" }] },
  ],
  vwap: [
    { key: "bands", label: "Bands", options: [{ v: "off", label: "Off" }, { v: "1", label: "±1σ" }, { v: "2", label: "±1σ ±2σ" }] },
  ],
  vpvr: [
    { key: "rows", label: "Rows", options: [{ v: 40, label: "40" }, { v: 80, label: "80" }, { v: 120, label: "120" }] },
    { key: "width", label: "Width", options: [{ v: 15, label: "Narrow" }, { v: 22, label: "Medium" }, { v: 30, label: "Wide" }] },
    { key: "side", label: "Side", options: [{ v: "right", label: "Right" }, { v: "left", label: "Left" }] },
    { key: "lines", label: "POC / VA lines", options: [{ v: "on", label: "On" }, { v: "off", label: "Off" }] },
  ],
  profile: [
    { key: "rows", label: "Rows", options: [{ v: 24, label: "24" }, { v: 48, label: "48" }, { v: 80, label: "80" }] },
    { key: "width", label: "Width", options: [{ v: 15, label: "Narrow" }, { v: 22, label: "Medium" }, { v: 30, label: "Wide" }] },
    { key: "side", label: "Side", options: [{ v: "right", label: "Right" }, { v: "left", label: "Left" }] },
    { key: "lines", label: "POC / VA lines", options: [{ v: "on", label: "On" }, { v: "off", label: "Off" }] },
  ],
  cvd: [
    { key: "reset", label: "Reset", options: [{ v: "never", label: "Never" }, { v: "daily", label: "Daily (UTC)" }] },
  ],
  rv: [
    { key: "length", label: "Length", options: [{ v: 14, label: "14 bars" }, { v: 30, label: "30 bars" }, { v: 60, label: "60 bars" }] },
  ],
  gex: [
    { key: "count", label: "Strikes shown", options: [{ v: 2, label: "2" }, { v: 4, label: "4" }, { v: 6, label: "6" }] },
  ],
  liqs: [
    { key: "count", label: "Levels shown", options: [{ v: 3, label: "3" }, { v: 6, label: "6" }, { v: 10, label: "10" }] },
    { key: "range", label: "Within", options: [{ v: 5, label: "±5%" }, { v: 10, label: "±10%" }, { v: 15, label: "±15%" }] },
  ],
  regimes: [
    { key: "window", label: "Summary window", options: [{ v: 12, label: "12 bars" }, { v: 24, label: "24 bars" }, { v: 48, label: "48 bars" }] },
  ],
};

// ─── Where an indicator can't work ──────────────────────────────

const DAILY_UP: ChartInterval[] = ["1d", "3d", "1w", "1M"];
const MULTI_DAY: ChartInterval[] = ["3d", "1w", "1M"];

/** Why an indicator can't show anything for this coin / timeframe, or null if it can. */
export function unsupportedReason(id: IndicatorId, interval: ChartInterval, coin: string): string | null {
  if ((id === "delta" || id === "cvd" || id === "absorption" || id === "barstats") && MULTI_DAY.includes(interval))
    return "Needs trade data, which only goes back a few days. Use 1D or lower.";
  if (id === "vwap" && DAILY_UP.includes(interval)) return "Resets every UTC day, so it's flat on daily charts. Use 12h or lower.";
  if (id === "profile" && DAILY_UP.includes(interval)) return "Covers today only, which is one candle here. Use 12h or lower.";
  if (id === "dvol" && coin !== "BTC" && coin !== "ETH") return "Deribit only publishes DVOL for BTC and ETH.";
  return null;
}
