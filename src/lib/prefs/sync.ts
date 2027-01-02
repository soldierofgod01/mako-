// ════════════════════════════════════════════════════════════════
// Account sync for everything Mako keeps in browser storage (indicators,
// drawings, chart look, Screener layout, profile…). All of it lives under
// "mako:" keys; this mirrors those keys to /api/prefs so a user's setup
// follows them to any browser or device.
//
//   hydrate(userId) — once per page load, before the modules mount:
//     • a different user signed in on this browser → their local keys are
//       cleared first (one person's layout never leaks into another account)
//     • account values overwrite local ones; keys only this browser has are
//       uploaded (first sign-in after this shipped keeps the existing setup)
//   then every localStorage write to a "mako:" key is queued and pushed as a
//   per-key patch ~1.5s later (and on tab hide / close).
//
// If the API is down or not configured, Mako works as before: browser only.
// ════════════════════════════════════════════════════════════════

const OWNER = "mako:__owner";
const SKIP = [/^mako:__/, /^mako:tape:/]; // owner marker; tape cache (rebuilt from the feed)
export const syncable = (k: string) => k.startsWith("mako:") && !SKIP.some((r) => r.test(k));

type Status = "off" | "syncing" | "synced" | "error";
let status: Status = "off";
const listeners = new Set<(s: Status) => void>();
const setStatus = (s: Status) => { status = s; listeners.forEach((f) => f(s)); };
export const syncStatus = () => status;
export function onSyncStatus(f: (s: Status) => void) { listeners.add(f); return () => { listeners.delete(f); }; }

let rawSet: ((k: string, v: string) => void) | null = null;
let rawRemove: ((k: string) => void) | null = null;
const pending = new Map<string, string | null>();
let timer: ReturnType<typeof setTimeout> | null = null;
let installed = false;
let enabled = false;

function localKeys(): string[] {
  const out: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && syncable(k)) out.push(k);
  }
  return out;
}

/** Do the settings in this browser belong to this account? */
export function ownedBy(userId: string): boolean {
  try { return localStorage.getItem(OWNER) === userId; } catch { return false; }
}

/** Load the account's settings into this browser. Resolves within `timeoutMs` either way. */
export async function hydrate(userId: string, timeoutMs = 3500): Promise<void> {
  if (typeof window === "undefined") return;
  install();
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const owner = localStorage.getItem(OWNER);
    // Someone else's setup on a shared browser: start this account clean.
    if (owner && owner !== userId) for (const k of localKeys()) rawRemove!.call(localStorage, k);

    setStatus("syncing");
    const res = await fetch("/api/prefs", { cache: "no-store", signal: ctl.signal });
    if (!res.ok) { setStatus(res.status === 503 ? "off" : "error"); rawSet!.call(localStorage, OWNER, userId); return; }
    const { data } = (await res.json()) as { data: Record<string, string> };
    const server = data ?? {};
    for (const [k, v] of Object.entries(server)) if (syncable(k) && typeof v === "string") rawSet!.call(localStorage, k, v);
    // Keys only this browser has (e.g. the setup from before sync existed) go up.
    for (const k of localKeys()) if (!(k in server)) { const v = localStorage.getItem(k); if (v != null) pending.set(k, v); }
    rawSet!.call(localStorage, OWNER, userId);
    enabled = true;
    setStatus("synced");
    if (pending.size) schedule(300);
  } catch {
    setStatus("error");
    try { rawSet!.call(localStorage, OWNER, userId); } catch { /* ignore */ }
  } finally {
    clearTimeout(t);
  }
}

function install() {
  if (installed) return;
  installed = true;
  const proto = Storage.prototype;
  rawSet = proto.setItem;
  rawRemove = proto.removeItem;
  proto.setItem = function (k: string, v: string) {
    rawSet!.call(this, k, v);
    if (this === window.localStorage && enabled && syncable(k)) { pending.set(k, String(v)); schedule(); }
  };
  proto.removeItem = function (k: string) {
    rawRemove!.call(this, k);
    if (this === window.localStorage && enabled && syncable(k)) { pending.set(k, null); schedule(); }
  };
  const flushNow = () => { if (pending.size) void flush(true); };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushNow(); });
  window.addEventListener("pagehide", flushNow);
}

function schedule(ms = 1500) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; void flush(false); }, ms);
}

async function flush(leaving: boolean) {
  if (!pending.size) return;
  const batch = new Map(pending);
  pending.clear();
  const set: Record<string, string> = {};
  const del: string[] = [];
  for (const [k, v] of batch) { if (v == null) del.push(k); else set[k] = v; }
  const body = JSON.stringify({ set, del });
  setStatus("syncing");
  try {
    // keepalive lets the request finish after the tab closes, but caps bodies at 64 KB.
    const res = await fetch("/api/prefs", { method: "PUT", headers: { "Content-Type": "application/json" }, body, keepalive: leaving && body.length < 60_000 });
    if (!res.ok) throw new Error(String(res.status));
    setStatus("synced");
  } catch {
    // Put it back unless a newer value arrived meanwhile; retry later.
    for (const [k, v] of batch) if (!pending.has(k)) pending.set(k, v);
    setStatus("error");
    if (!leaving) schedule(15_000);
  }
}
