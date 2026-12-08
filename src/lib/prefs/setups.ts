// ════════════════════════════════════════════════════════════════
// Setups — named Terminal layouts the user switches between (MMT's
// workspaces). A setup is a snapshot of the chart's own storage keys:
// indicators + their settings, technicals, chart type, scale, timeframe and
// which side panels are open. Optionally the chart colours too.
//
// Stored under "mako:setups:v1", so it rides the account sync. Keys 1–9
// switch to the setup in that slot. A setup can be shared as a link: the
// snapshot is compressed into the URL (no server needed) and the receiver
// gets "Save a copy".
// ════════════════════════════════════════════════════════════════
import { create } from "zustand";
import { usePrefs, type ThemeLook } from "./prefs";

export const SETUPS_KEY = "mako:setups:v1";
/** The chart's own storage keys a setup captures and restores. */
export const SETUP_KEYS = [
  "mako:chart:indicators:v2",
  "mako:chart:settings:v2",
  "mako:chart:studies:v1",
  "mako:chart:type",
  "mako:chart:scale",
  "mako:chart:interval",
  "mako:terminal:panel",
  "mako:terminal:book",
] as const;
export const MAX_SETUPS = 30;

export interface Setup {
  id: string;
  name: string;
  /** 1–9: number key that switches to it. */
  slot: number | null;
  starred: boolean;
  createdAt: number;
  /** Storage key → raw value (null = key absent, i.e. the default). */
  data: Record<string, string | null>;
  /** Chart colours, when saved with the setup. */
  look?: ThemeLook;
  /** Built-in starter (not editable, can be copied). */
  starter?: boolean;
}

const uid = () => `s_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function captureSetupData(): Record<string, string | null> {
  const d: Record<string, string | null> = {};
  for (const k of SETUP_KEYS) { try { d[k] = localStorage.getItem(k); } catch { d[k] = null; } }
  return d;
}

// ─── Starters ────────────────────────────────────────────────────
// Ready-made setups so a new user starts from something close to how they trade.
const ind = (on: string[]) => JSON.stringify({
  volume: "off", vwap: "off", vpvr: "off", profile: "off", heatmap: "off", footprint: "off", bubbles: "off", liqs: "off", liqheat: "off",
  delta: "off", cvd: "off", dvol: "off", rv: "off", gex: "off", oi: "off", regimes: "off", funding: "off", absorption: "off", barstats: "off",
  ...Object.fromEntries(on.map((k) => [k, "on"])),
});
const ema = (len: number, color: string) => ({ uid: `ema-starter-${len}`, type: "ema", v: { length: len, src: "close", color, width: 1, line: "solid" }, state: "on" });
export const STARTER_SETUPS: Setup[] = [
  {
    id: "starter:orderflow", name: "Order flow", slot: null, starred: false, createdAt: 0, starter: true,
    data: {
      "mako:chart:indicators:v2": ind(["volume", "vwap", "bubbles", "delta", "cvd", "absorption", "vpvr"]),
      "mako:chart:settings:v2": null, "mako:chart:studies:v1": null,
      "mako:chart:type": "candles", "mako:chart:scale": null, "mako:chart:interval": "5m",
      "mako:terminal:panel": "1", "mako:terminal:book": "1",
    },
  },
  {
    id: "starter:scalp", name: "Scalp", slot: null, starred: false, createdAt: 0, starter: true,
    data: {
      "mako:chart:indicators:v2": ind(["volume", "vwap", "heatmap", "bubbles", "delta"]),
      "mako:chart:settings:v2": null, "mako:chart:studies:v1": null,
      "mako:chart:type": "candles", "mako:chart:scale": null, "mako:chart:interval": "1m",
      "mako:terminal:panel": "0", "mako:terminal:book": "1",
    },
  },
  {
    id: "starter:swing", name: "Swing", slot: null, starred: false, createdAt: 0, starter: true,
    data: {
      "mako:chart:indicators:v2": ind(["volume", "vpvr", "liqs", "oi", "funding"]),
      "mako:chart:settings:v2": null,
      "mako:chart:studies:v1": JSON.stringify([ema(21, "#5EB0FF"), ema(50, "#E8D3AE")]),
      "mako:chart:type": "candles", "mako:chart:scale": null, "mako:chart:interval": "4h",
      "mako:terminal:panel": "1", "mako:terminal:book": "0",
    },
  },
];

// ─── Store ───────────────────────────────────────────────────────
interface SetupsState {
  list: Setup[];
  activeId: string | null;
  /** Bumped when a setup is applied, so the Terminal remounts and re-reads storage. */
  epoch: number;
  /** A setup arriving from a shared link, waiting for "Save a copy". */
  incoming: Setup | null;
  load: () => void;
  save: (name: string, opts?: { withLook?: boolean }) => Setup | null;
  update: (id: string) => void;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  toggleStar: (id: string) => void;
  setSlot: (id: string, slot: number | null) => void;
  apply: (s: Setup) => void;
  applySlot: (slot: number) => boolean;
  copy: (s: Setup) => Setup | null;
  setIncoming: (s: Setup | null) => void;
}

function persist(list: Setup[], activeId: string | null) {
  try { localStorage.setItem(SETUPS_KEY, JSON.stringify({ list, activeId })); } catch { /* ignore */ }
}

export const useSetups = create<SetupsState>((set, get) => ({
  list: [],
  activeId: null,
  epoch: 0,
  incoming: null,
  load: () => {
    try {
      const raw = JSON.parse(localStorage.getItem(SETUPS_KEY) ?? "null") as { list?: Setup[]; activeId?: string | null } | null;
      const list = (raw?.list ?? []).filter((s) => s && typeof s.name === "string" && s.data && typeof s.data === "object").slice(0, MAX_SETUPS);
      set({ list, activeId: raw?.activeId ?? null });
    } catch { set({ list: [], activeId: null }); }
  },
  save: (name, opts) => {
    const { list } = get();
    if (list.length >= MAX_SETUPS) return null;
    const used = new Set(list.map((s) => s.slot));
    const slot = [1, 2, 3, 4, 5, 6, 7, 8, 9].find((n) => !used.has(n)) ?? null;
    const s: Setup = {
      id: uid(), name: name.trim().slice(0, 32) || "My setup", slot, starred: false, createdAt: Date.now(),
      data: captureSetupData(),
      ...(opts?.withLook ? { look: pickLook() } : {}),
    };
    const next = [...list, s];
    set({ list: next, activeId: s.id });
    persist(next, s.id);
    return s;
  },
  update: (id) => {
    const next = get().list.map((s) => (s.id === id ? { ...s, data: captureSetupData(), ...(s.look ? { look: pickLook() } : {}) } : s));
    set({ list: next });
    persist(next, get().activeId);
  },
  rename: (id, name) => {
    const next = get().list.map((s) => (s.id === id ? { ...s, name: name.trim().slice(0, 32) || s.name } : s));
    set({ list: next });
    persist(next, get().activeId);
  },
  remove: (id) => {
    const next = get().list.filter((s) => s.id !== id);
    const activeId = get().activeId === id ? null : get().activeId;
    set({ list: next, activeId });
    persist(next, activeId);
  },
  toggleStar: (id) => {
    const next = get().list.map((s) => (s.id === id ? { ...s, starred: !s.starred } : s));
    set({ list: next });
    persist(next, get().activeId);
  },
  setSlot: (id, slot) => {
    // A slot belongs to one setup; taking it frees it from the other.
    const next = get().list.map((s) => (s.id === id ? { ...s, slot } : slot != null && s.slot === slot ? { ...s, slot: null } : s));
    set({ list: next });
    persist(next, get().activeId);
  },
  apply: (s) => {
    for (const k of SETUP_KEYS) {
      const v = s.data[k];
      try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* ignore */ }
    }
    if (s.look) usePrefs.getState().update((p) => ({ ...p, look: { ...p.look, ...s.look!, theme: "custom" } }));
    const activeId = s.starter ? null : s.id;
    set({ activeId, epoch: get().epoch + 1 });
    persist(get().list, activeId);
  },
  applySlot: (slot) => {
    const s = get().list.find((x) => x.slot === slot);
    if (!s) return false;
    get().apply(s);
    return true;
  },
  copy: (src) => {
    const { list } = get();
    if (list.length >= MAX_SETUPS) return null;
    const used = new Set(list.map((s) => s.slot));
    const s: Setup = {
      id: uid(), name: src.name.slice(0, 32), slot: [1, 2, 3, 4, 5, 6, 7, 8, 9].find((n) => !used.has(n)) ?? null,
      starred: false, createdAt: Date.now(), data: { ...src.data }, ...(src.look ? { look: src.look } : {}),
    };
    const next = [...list, s];
    set({ list: next });
    persist(next, get().activeId);
    return s;
  },
  setIncoming: (s) => set({ incoming: s }),
}));

function pickLook(): ThemeLook {
  const l = usePrefs.getState().look;
  return { up: l.up, down: l.down, bg: l.bg, grid: l.grid, crosshair: l.crosshair };
}

// ─── Share links ─────────────────────────────────────────────────
// ?setup=<base64url(deflate(json))>. Only the setup's name, data and look travel.
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function setupLink(s: Setup): Promise<string> {
  const json = JSON.stringify({ n: s.name, d: s.data, l: s.look ?? null });
  const z = await pipe(new TextEncoder().encode(json), new CompressionStream("deflate-raw"));
  return `${window.location.origin}/?setup=${b64u(z)}`;
}

const KEY_OK = new Set<string>(SETUP_KEYS);
export async function readSetupLink(param: string): Promise<Setup | null> {
  try {
    if (param.length > 20000) return null;
    const raw = await pipe(unb64u(param), new DecompressionStream("deflate-raw"));
    if (raw.length > 200_000) return null;
    const o = JSON.parse(new TextDecoder().decode(raw)) as { n?: unknown; d?: Record<string, unknown>; l?: ThemeLook | null };
    if (typeof o.n !== "string" || !o.d || typeof o.d !== "object") return null;
    const data: Record<string, string | null> = {};
    for (const k of SETUP_KEYS) data[k] = null;
    for (const [k, v] of Object.entries(o.d)) if (KEY_OK.has(k) && (typeof v === "string" || v === null)) data[k] = v as string | null;
    const HEX = /^#[0-9a-fA-F]{6}$/;
    const look = o.l && HEX.test(o.l.up) && HEX.test(o.l.down) ? o.l : undefined;
    return { id: "incoming", name: o.n.slice(0, 32), slot: null, starred: false, createdAt: Date.now(), data, ...(look ? { look } : {}) };
  } catch {
    return null;
  }
}
