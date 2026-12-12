"use client";
// ════════════════════════════════════════════════════════════════
// Settings — the user's own Mako. Opened from the account button in the
// nav rail (and the chart toolbar's gear, which lands on Chart).
//   Profile    name, handle, mark + tint
//   Plan       Mako Pro status, USDC checkout, admin plan setter
//   Trading    coin / timeframe Mako opens on, start page, toolbar timeframes
//   Chart      theme presets, candle colours, background, grid, crosshair,
//              price line, text size, timezone — with a live preview
//   Appearance accent colour for selected states
// Everything applies instantly and saves to the account.
// ════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useUser } from "@clerk/nextjs";
import { ChartLineUp, Check, ShieldCheck, Sliders, Star, UserCircle, X, type Icon as PhIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import {
  CHART_THEMES, DEFAULT_LOOK, DEFAULT_PINNED, MAX_SAVED_THEMES, TIMEZONES, cleanHandle, displayName, themeLookOf, usePrefs,
  type ChartLook, type SettingsTab, type StartPage,
} from "@/lib/prefs/prefs";
import { CHART_INTERVALS, INTERVAL_LABEL, type ChartInterval } from "@/lib/hooks/use-orderflow";
import { onSyncStatus, syncStatus } from "@/lib/prefs/sync";
import { Avatar, preparePfp } from "./avatar";
import { LargeSettings, Num, Row, Section, Seg, Select, Toggle } from "@/components/bias/draw-settings";
import { ColorSwatch } from "@/components/bias/draw-color";
import { AdminTab, PlanTab } from "./plan-tab";
import { usePlan } from "@/lib/billing/use-plan";

const TABS: { id: SettingsTab; label: string; icon: PhIcon }[] = [
  { id: "profile", label: "Profile", icon: UserCircle },
  { id: "plan", label: "Plan", icon: Star },
  { id: "trading", label: "Trading", icon: Sliders },
  { id: "chart", label: "Chart", icon: ChartLineUp },
];
// Only admins (MAKO_ADMIN_EMAILS) see this one.
const ADMIN_TAB = { id: "admin" as SettingsTab, label: "Admin", icon: ShieldCheck };

export function SettingsDialog() {
  const open = usePrefs((s) => s.settingsOpen);
  const close = usePrefs((s) => s.closeSettings);
  const openTab = usePrefs((s) => s.openSettings);
  const { admin } = usePlan();
  const tabs = admin ? [...TABS, ADMIN_TAB] : TABS;
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open, close]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-[2px]" onMouseDown={close}>
      <div onMouseDown={(e) => e.stopPropagation()} className="w-[min(860px,calc(100vw-48px))] max-h-[calc(100vh-48px)] flex flex-col rounded-2xl border border-white/[0.12] bg-popover shadow-[0_24px_64px_rgba(0,0,0,0.6)] overflow-hidden">
        {/* Title + pill tabs (no side rail: the window fits each tab) */}
        <div className="shrink-0 px-7 pt-6 pb-4">
          <div className="flex items-center justify-between">
            <span className="text-[20px] font-semibold tracking-[-0.01em] text-white">Settings</span>
            <div className="flex items-center gap-3">
              <SyncNote />
              <button onClick={close} title="Close" className="h-9 w-9 rounded-lg flex items-center justify-center text-[#B4B4BA] hover:text-white hover:bg-elevated"><X size={18} /></button>
            </div>
          </div>
          <nav className="mt-4 flex items-center gap-1.5">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => openTab(t.id)}
                className={cn(
                  "h-9 px-3.5 rounded-full flex items-center gap-2 text-[14.5px] font-medium transition-colors outline-none focus-visible:ring-1 focus-visible:ring-white/30",
                  open === t.id ? "bg-white/[0.1] text-white" : "text-[#9B9BA0] hover:text-white hover:bg-white/[0.04]",
                )}
              >
                <t.icon size={17} />
                {t.label}
              </button>
            ))}
          </nav>
        </div>
        <div className="h-px shrink-0 bg-white/[0.06]" />
        {/* Content: shared controls render a size up here (LargeSettings) */}
        <div className="flex-1 min-h-0 overflow-y-auto px-7 py-5">
          <LargeSettings.Provider value>
            {open === "profile" && <ProfileTab />}
            {open === "plan" && <PlanTab />}
            {open === "trading" && <TradingTab />}
            {open === "chart" && <ChartTab />}
            {open === "admin" && admin && <AdminTab />}
          </LargeSettings.Provider>
        </div>
      </div>
    </div>
  );
}

function SyncNote() {
  const [s, setS] = useState(syncStatus());
  useEffect(() => onSyncStatus(setS), []);
  const text = s === "synced" ? "Saved to your account" : s === "syncing" ? "Saving…" : s === "error" ? "Couldn't reach your account. Saved in this browser" : "Saved in this browser";
  return (
    <div className="flex items-center gap-1.5 text-[13px] text-[#8E8E96]">
      <span className={cn("w-1.5 h-1.5 rounded-full", s === "synced" ? "bg-[#9B9BA0]" : s === "error" ? "bg-[#EF4444]/70" : "bg-[#5A5A62]")} />
      {text}
    </div>
  );
}

// ─── Profile ─────────────────────────────────────────────────────
function ProfileTab() {
  const { user } = useUser();
  const profile = usePrefs((s) => s.profile);
  const update = usePrefs((s) => s.update);
  const email = user?.primaryEmailAddress?.emailAddress ?? "";
  const name = displayName(profile, email);
  const setP = (p: Partial<typeof profile>) => update((s) => ({ ...s, profile: { ...s.profile, ...p }, setupAt: s.setupAt ?? Date.now() }));
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<false | "up" | "rm">(false);
  const [err, setErr] = useState<string | null>(null);
  // Profile photos live on the Clerk account (no Mako storage needed).
  const upload = async (f: File | undefined) => {
    if (!f || !user) return;
    setErr(null); setBusy("up");
    try {
      const blob = await preparePfp(f);
      await user.setProfileImage({ file: blob });
      await user.reload();
    } catch (e) {
      setErr(e instanceof Error && e.message ? e.message : "Upload failed, try again");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };
  const removePhoto = async () => {
    if (!user) return;
    setErr(null); setBusy("rm");
    try { await user.setProfileImage({ file: null }); await user.reload(); } catch { setErr("Couldn't remove it, try again"); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-5">
      {/* Card preview */}
      <div className="rounded-xl border border-white/[0.06] bg-elevated p-4 flex items-center gap-4">
        <button onClick={() => fileRef.current?.click()} title="Upload a photo" className="relative group rounded-full shrink-0">
          <Avatar seed={user?.id ?? email} initial={name.charAt(0).toUpperCase()} size={56} imageUrl={user?.hasImage ? user.imageUrl : null} />
          <span className="absolute inset-0 rounded-full bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-[11.5px] font-medium text-white">{busy === "up" ? "…" : "Change"}</span>
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-[17px] font-semibold text-white truncate">{name}</div>
          <div className="text-[14px] text-[#9B9BA0] truncate">{profile.handle ? `@${profile.handle}` : email}</div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {user?.hasImage && (
            <button onClick={removePhoto} disabled={!!busy} className="h-8 px-3 rounded-lg text-[13.5px] text-[#B4B4BA] hover:text-white disabled:opacity-50">{busy === "rm" ? "Removing…" : "Remove"}</button>
          )}
          <button onClick={() => fileRef.current?.click()} disabled={!!busy} className="h-8 px-3 rounded-lg border border-white/[0.12] text-[13.5px] font-medium text-white hover:border-white/[0.25] disabled:opacity-50">
            {busy === "up" ? "Uploading…" : user?.hasImage ? "Change photo" : "Upload photo"}
          </button>
        </div>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} />
      </div>
      {err && <div className="-mt-3 text-[13px] text-[#F87171]">{err}</div>}

      <Section title="About you">
        <Row label="Display name">
          <TextInput value={profile.name} placeholder={email.split("@")[0]} max={32} onChange={(v) => setP({ name: v })} />
        </Row>
        <HandleField current={profile.handle} onSaved={(h) => setP({ handle: h })} />
      </Section>
    </div>
  );
}

// ─── Handle: unique across Mako, checked live against the server ──
type HandleStatus = "ok" | "mine" | "invalid" | "reserved" | "taken" | "cooldown";
const HANDLE_MSG: Record<HandleStatus, { text: string; tone: string }> = {
  ok: { text: "Available", tone: "text-[#1FB880]" },
  mine: { text: "This is your handle", tone: "text-[#8E8E96]" },
  invalid: { text: "3–20 letters, numbers or _", tone: "text-[#F87171]" },
  reserved: { text: "Reserved", tone: "text-[#F87171]" },
  taken: { text: "Taken", tone: "text-[#F87171]" },
  cooldown: { text: "Recently dropped, held for 7 days", tone: "text-[#F87171]" },
};

function HandleField({ current, onSaved }: { current: string; onSaved: (h: string) => void }) {
  const [mode, setMode] = useState<"loading" | "on" | "off">("loading");
  const [draft, setDraft] = useState(current);
  const [status, setStatus] = useState<HandleStatus | "checking" | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // The server is the source of truth; a handle typed before this existed is dropped.
  useEffect(() => {
    let dead = false;
    fetch("/api/handle", { cache: "no-store" })
      .then(async (r) => {
        if (dead) return;
        if (r.status === 503) { setMode("off"); return; }
        if (!r.ok) throw new Error();
        const h = ((await r.json()).handle as string | null) ?? "";
        setMode("on"); setDraft(h);
        if (h !== current) onSaved(h);
      })
      .catch(() => { if (!dead) setMode("off"); });
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const h = draft.toLowerCase();
  const saved = current.toLowerCase();
  useEffect(() => {
    if (mode !== "on" || !h || h === saved) { setStatus(h && h === saved ? "mine" : null); return; }
    setStatus("checking");
    const ctl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/handle?check=${encodeURIComponent(h)}`, { signal: ctl.signal, cache: "no-store" })
        .then((r) => r.json())
        .then((j) => setStatus(j.status as HandleStatus))
        .catch(() => { /* aborted or offline */ });
    }, 350);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [h, saved, mode]);

  const save = async () => {
    setSaving(true); setErr(null);
    try {
      const r = await fetch("/api/handle", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ handle: h }) });
      const j = await r.json();
      if (j.status === "ok") { onSaved(j.handle); setDraft(j.handle); setStatus("mine"); }
      else if (j.status) setStatus(j.status);
      else setErr("Couldn't save, try again");
    } catch { setErr("Couldn't save, try again"); } finally { setSaving(false); }
  };
  const remove = async () => {
    setSaving(true); setErr(null);
    try {
      const r = await fetch("/api/handle", { method: "DELETE" });
      if (!r.ok) throw new Error();
      onSaved(""); setDraft(""); setStatus(null);
    } catch { setErr("Couldn't remove, try again"); } finally { setSaving(false); }
  };

  const msg = status && status !== "checking" ? HANDLE_MSG[status] : null;
  const canSave = mode === "on" && status === "ok" && !saving;
  return (
    <Row
      label="Handle"
      hint={mode === "off" ? "Handles turn on once account sync is live" : "Unique on Mako. Letters, numbers and _"}
    >
      <div className="flex flex-col items-end gap-1">
        <div className="flex items-center gap-2">
          <TextInput
            value={draft}
            prefix="@"
            placeholder={mode === "loading" ? "…" : "yourhandle"}
            max={20}
            disabled={mode !== "on"}
            onChange={(v) => setDraft(cleanHandle(v))}
            onEnter={() => { if (canSave) void save(); }}
          />
          {status === "ok" ? (
            <button onClick={save} disabled={!canSave} className="h-9 px-3 rounded-lg border border-white/[0.12] text-[13.5px] font-medium text-white hover:border-white/[0.25] disabled:opacity-50">
              {saving ? "Saving…" : "Save"}
            </button>
          ) : current && h === saved ? (
            <button onClick={remove} disabled={saving} className="h-9 px-2 text-[13.5px] text-[#8E8E96] hover:text-white disabled:opacity-50">Remove</button>
          ) : null}
        </div>
        <div className={`h-4 text-[12.5px] ${err ? "text-[#F87171]" : msg?.tone ?? "text-[#6B6B72]"}`}>
          {err ?? (status === "checking" ? "Checking…" : msg?.text ?? "")}
        </div>
      </div>
    </Row>
  );
}

function TextInput({ value, onChange, placeholder, prefix, max, disabled, onEnter }: { value: string; onChange: (v: string) => void; placeholder?: string; prefix?: string; max: number; disabled?: boolean; onEnter?: () => void }) {
  return (
    <div className={`w-[240px] h-9 px-2.5 flex items-center gap-1 rounded-lg bg-elevated border border-white/[0.12] focus-within:border-white/[0.25] ${disabled ? "opacity-60" : ""}`}>
      {prefix && <span className="text-[14px] text-[#8E8E96]">{prefix}</span>}
      <input
        value={value}
        maxLength={max}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") onEnter?.(); }}
        className="w-full min-w-0 bg-transparent outline-none text-[13.5px] text-white placeholder:text-[#5A5A62]"
      />
    </div>
  );
}

// ─── Trading ─────────────────────────────────────────────────────
const START: { v: StartPage; label: string }[] = [
  { v: "last", label: "Where I left off" },
  { v: "screener", label: "Screener" },
  { v: "terminal", label: "Terminal" },
  { v: "analytics", label: "Analytics" },
];
const ALL_TF = Object.keys(CHART_INTERVALS) as ChartInterval[];

function TradingTab() {
  const trading = usePrefs((s) => s.trading);
  const update = usePrefs((s) => s.update);
  const setT = (p: Partial<typeof trading>) => update((s) => ({ ...s, trading: { ...s.trading, ...p } }));
  const { data } = useQuery({
    queryKey: ["finder-markets"],
    queryFn: async (): Promise<{ coin: string; volume24hUsd: number }[]> => {
      const r = await fetch("/api/scanner");
      if (!r.ok) throw new Error("markets");
      return (await r.json()).markets ?? [];
    },
    staleTime: 60_000,
  });
  const coins = useMemo(() => {
    const top = [...(data ?? [])].sort((a, b) => b.volume24hUsd - a.volume24hUsd).map((m) => m.coin);
    const list = top.length ? top : ["BTC", "ETH", "SOL", "HYPE"];
    if (trading.coin && !list.includes(trading.coin)) list.unshift(trading.coin);
    return [{ v: "__last", label: "Last coin I opened" }, ...list.map((c) => ({ v: c, label: c }))];
  }, [data, trading.coin]);
  const togglePin = (i: ChartInterval) => {
    const has = trading.pinned.includes(i);
    if (has && trading.pinned.length <= 1) return;
    const next = has ? trading.pinned.filter((x) => x !== i) : [...trading.pinned, i];
    setT({ pinned: ALL_TF.filter((x) => next.includes(x)) });
  };
  return (
    <div className="flex flex-col gap-5">
      <Section title="When Mako opens">
        <Row label="Start page">
          <Select value={trading.start} width={180} options={START} onChange={(v) => setT({ start: v })} />
        </Row>
        <Row label="Terminal coin">
          <Select value={trading.coin ?? "__last"} width={180} options={coins} onChange={(v) => setT({ coin: v === "__last" ? null : v })} />
        </Row>
        <Row label="Chart timeframe">
          <Select value={trading.tf ?? "__last"} width={180} options={[{ v: "__last", label: "Last one I used" }, ...ALL_TF.map((i) => ({ v: i, label: INTERVAL_LABEL[i] }))]} onChange={(v) => setT({ tf: v === "__last" ? null : (v as ChartInterval) })} />
        </Row>
      </Section>
      <Section title="Toolbar timeframes" right={<button onClick={() => setT({ pinned: DEFAULT_PINNED })} className="text-[12.5px] text-[#8E8E96] hover:text-white">Reset</button>}>
        <div className="text-[13.5px] text-[#8E8E96] pb-2">The buttons above the chart. The rest stay in the timeframe menu.</div>
        <div className="grid grid-cols-7 gap-1.5">
          {ALL_TF.map((i) => {
            const on = trading.pinned.includes(i);
            return (
              <button key={i} onClick={() => togglePin(i)} className={cn("h-9 rounded-lg text-[14px] font-semibold ds-num border transition-colors", on ? "bg-elevated-2 border-white/[0.12] text-sel" : "bg-white/[0.02] border-white/[0.07] text-[#8E8E96] hover:text-white")}>
                {INTERVAL_LABEL[i]}
              </button>
            );
          })}
        </div>
      </Section>
    </div>
  );
}

// ─── Chart ───────────────────────────────────────────────────────
function ChartTab() {
  const look = usePrefs((s) => s.look);
  const saved = usePrefs((s) => s.themes);
  const update = usePrefs((s) => s.update);
  const [naming, setNaming] = useState<string | null>(null);
  // Colour / canvas changes leave the theme (marked "Custom"); display options don't.
  const setL = (p: Partial<ChartLook>, keepTheme = false) => update((s) => ({ ...s, look: { ...s.look, ...p, ...(keepTheme ? {} : { theme: "custom" as const }) } }));
  const saveTheme = () => {
    const name = (naming ?? "").trim().slice(0, 24);
    if (!name) return;
    const id = `u:${Date.now().toString(36)}` as const;
    update((s) => ({ ...s, themes: [...s.themes, { id, name, look: themeLookOf(s.look) }].slice(-MAX_SAVED_THEMES), look: { ...s.look, theme: id } }));
    setNaming(null);
  };
  const tiles = [
    ...CHART_THEMES.map((t) => ({ id: t.id as ChartLook["theme"], label: t.label, sub: t.sub, look: t.look, own: false })),
    ...saved.map((t) => ({ id: t.id as ChartLook["theme"], label: t.name, sub: "Your theme", look: t.look, own: true })),
  ];
  return (
    <div className="flex flex-col gap-5">
      <ChartPreview look={look} />
      <Section title="Theme">
        <div className="grid grid-cols-3 gap-2 pt-1">
          {tiles.map((t) => {
            const on = look.theme === t.id;
            return (
              <div key={t.id} className="relative group">
                <button title={t.sub} onClick={() => setL({ ...t.look, theme: t.id }, true)} className={cn("w-full rounded-xl border px-3 pt-2.5 pb-3 text-left transition-colors", on ? "border-white/[0.24] bg-elevated-2" : "border-white/[0.06] bg-elevated hover:border-white/[0.14]")}>
                  <div className="flex items-center justify-between gap-1 text-[14px] font-medium text-white"><span className="truncate">{t.label}</span>{on && <Check size={13} className="shrink-0" />}</div>
                  <ThemeStrip bg={t.look.bg} up={t.look.up} down={t.look.down} />
                </button>
                {t.own && (
                  <button
                    title="Delete this theme"
                    onClick={() => update((s) => ({ ...s, themes: s.themes.filter((x) => x.id !== t.id), look: s.look.theme === t.id ? { ...s.look, theme: "custom" } : s.look }))}
                    className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-chip border border-white/[0.12] text-[#B4B4BA] hover:text-white hidden group-hover:flex items-center justify-center"
                  ><X size={10} /></button>
                )}
              </div>
            );
          })}
        </div>
        <div className="pt-2 flex items-center gap-2">
          {naming == null ? (
            <button
              onClick={() => setNaming("")}
              disabled={saved.length >= MAX_SAVED_THEMES}
              title={saved.length >= MAX_SAVED_THEMES ? `Up to ${MAX_SAVED_THEMES} saved themes` : "Save the current colours as a theme"}
              className="h-8 px-3 rounded-lg border border-white/[0.1] text-[13.5px] text-[#B4B4BA] hover:text-white hover:border-white/[0.2] disabled:opacity-40"
            >Save as theme…</button>
          ) : (
            <>
              <input
                autoFocus value={naming} maxLength={24} placeholder="Theme name"
                onChange={(e) => setNaming(e.target.value)}
                onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") saveTheme(); if (e.key === "Escape") setNaming(null); }}
                className="w-[200px] h-8 px-2.5 rounded-lg bg-elevated border border-white/[0.12] focus:border-white/[0.25] outline-none text-[13.5px] text-white placeholder:text-[#5A5A62]"
              />
              <button onClick={saveTheme} className="h-8 px-3 rounded-lg bg-white/[0.12] text-[13.5px] font-semibold text-white hover:bg-white/[0.16]">Save</button>
              <button onClick={() => setNaming(null)} className="h-8 px-2 text-[13.5px] text-[#8E8E96] hover:text-white">Cancel</button>
            </>
          )}
          {look.theme === "custom" && naming == null && <span className="text-[12.5px] text-[#8E8E96]">Custom: your own changes on top of a theme</span>}
        </div>
      </Section>
      <Section title="Candles">
        <Row label="Up colour"><ColorSwatch withHex alpha={false} value={look.up} onChange={(c) => setL({ up: c.slice(0, 7) })} /></Row>
        <Row label="Down colour"><ColorSwatch withHex alpha={false} value={look.down} onChange={(c) => setL({ down: c.slice(0, 7) })} /></Row>
      </Section>
      <Section title="Price axis">
        <Row label="Last price" hint="Label on the axis, dotted line across the chart, both or neither">
          <Seg value={look.lastPrice} options={[{ v: "both", label: "Both" }, { v: "label", label: "Label" }, { v: "line", label: "Line" }, { v: "off", label: "Off" }]} onChange={(v) => setL({ lastPrice: v }, true)} />
        </Row>
        <Row label="Candle countdown" hint="Time left in the bar, under the last-price label"><Toggle on={look.countdown} onChange={(v) => setL({ countdown: v }, true)} /></Row>
        <Row label="High / low labels" hint="Highest and lowest price on screen"><Toggle on={look.hiLo} onChange={(v) => setL({ hiLo: v }, true)} /></Row>
      </Section>
      <Section title="Canvas">
        <Row label="Background">
          <Seg value={look.bg === "card" ? "card" : "solid"} options={[{ v: "card", label: "Panel" }, { v: "solid", label: "Solid" }]} onChange={(v) => setL({ bg: v === "card" ? "card" : "#0E0F13" })} />
          {look.bg !== "card" && <ColorSwatch alpha={false} value={look.bg} onChange={(c) => setL({ bg: c.slice(0, 7) })} />}
        </Row>
        <Row label="Grid"><Seg value={look.grid} options={[{ v: "horz", label: "Rows" }, { v: "both", label: "Full" }, { v: "none", label: "None" }]} onChange={(v) => setL({ grid: v })} /></Row>
        <Row label="Crosshair"><Seg value={look.crosshair} options={[{ v: "dashed", label: "Dashed" }, { v: "dotted", label: "Dotted" }, { v: "solid", label: "Solid" }]} onChange={(v) => setL({ crosshair: v })} /></Row>
        <Row label="Snap crosshair to candles" hint="The horizontal line follows the close"><Toggle on={look.magnet} onChange={(v) => setL({ magnet: v }, true)} /></Row>
        <Row label="Watermark" hint="Coin and timeframe written faintly across the chart"><Toggle on={look.watermark} onChange={(v) => setL({ watermark: v }, true)} /></Row>
      </Section>
      <Section title="Spacing and time">
        <Row label="Space right of the last candle" hint="Empty bars kept on the right"><Num value={look.rightMargin} min={0} max={60} step={1} suffix="bars" width={96} onChange={(v) => setL({ rightMargin: Math.round(v ?? 8) }, true)} /></Row>
        <Row label="Keep time range on timeframe change" hint="Switching timeframe keeps the same start and end time on screen"><Toggle on={look.keepRange} onChange={(v) => setL({ keepRange: v }, true)} /></Row>
        <Row label="Axis text size"><Seg value={look.textSize} options={[11, 12, 13, 14].map((n) => ({ v: n as ChartLook["textSize"], label: String(n) }))} onChange={(v) => setL({ textSize: v }, true)} /></Row>
        <Row label="Timezone"><Select value={look.tz} width={180} options={TIMEZONES} onChange={(v) => setL({ tz: v }, true)} /></Row>
      </Section>
      <div>
        <button onClick={() => update((s) => ({ ...s, look: DEFAULT_LOOK }))} className="h-8 px-3 rounded-lg border border-white/[0.1] text-[13.5px] text-[#B4B4BA] hover:text-white hover:border-white/[0.2]">Reset chart look</button>
      </div>
    </div>
  );
}

// A seeded random walk, so the preview always shows the same candles.
const PREVIEW = (() => {
  let seed = 7, p = 100;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  return Array.from({ length: 34 }, () => {
    const o = p, c = o + (rnd() - 0.47) * 4;
    const h = Math.max(o, c) + rnd() * 1.6, l = Math.min(o, c) - rnd() * 1.6;
    p = c;
    return { o, h, l, c };
  });
})();

function ChartPreview({ look }: { look: ChartLook }) {
  const W = 540, H = 150, pad = 16;
  const hi = Math.max(...PREVIEW.map((b) => b.h)), lo = Math.min(...PREVIEW.map((b) => b.l));
  const y = (v: number) => pad + ((hi - v) / (hi - lo)) * (H - pad * 2);
  const step = (W - 60) / PREVIEW.length;
  const last = PREVIEW[PREVIEW.length - 1];
  const dash = look.crosshair === "dashed" ? "4 3" : look.crosshair === "dotted" ? "1 3" : undefined;
  const cx = pad + step * 21 + step / 2, cy = y(PREVIEW[21].c);
  return (
    <div className="rounded-xl border border-white/[0.06] overflow-hidden" style={{ background: look.bg === "card" ? "#070709" : look.bg }}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full block" style={{ height: H }}>
        {look.grid !== "none" && [0.2, 0.4, 0.6, 0.8].map((f) => <line key={f} x1={0} x2={W - 50} y1={H * f} y2={H * f} stroke="rgba(255,255,255,0.05)" />)}
        {look.grid === "both" && [0.2, 0.4, 0.6, 0.8].map((f) => <line key={f} y1={0} y2={H} x1={(W - 50) * f} x2={(W - 50) * f} stroke="rgba(255,255,255,0.05)" />)}
        {look.watermark && <text x={(W - 50) / 2} y={H / 2 + 14} textAnchor="middle" fill="rgba(237,237,239,0.07)" fontSize={44} fontWeight={600} fontFamily="Inter, sans-serif">BTC</text>}
        {PREVIEW.map((b, i) => {
          const x = pad + i * step + step / 2, col = b.c >= b.o ? look.up : look.down;
          return (
            <g key={i}>
              <line x1={x} x2={x} y1={y(b.h)} y2={y(b.l)} stroke={col} strokeWidth={1} />
              <rect x={x - step * 0.32} width={step * 0.64} y={y(Math.max(b.o, b.c))} height={Math.max(1, Math.abs(y(b.o) - y(b.c)))} fill={col} />
            </g>
          );
        })}
        {(look.lastPrice === "line" || look.lastPrice === "both") && <line x1={0} x2={W - 50} y1={y(last.c)} y2={y(last.c)} stroke={last.c >= last.o ? look.up : look.down} strokeDasharray="2 3" strokeWidth={1} />}
        {look.hiLo && (() => {
          const iH = PREVIEW.reduce((m, b, i) => (b.h > PREVIEW[m].h ? i : m), 0), iL = PREVIEW.reduce((m, b, i) => (b.l < PREVIEW[m].l ? i : m), 0);
          return (
            <g fontSize={10} fontFamily="Inter, sans-serif" fill="rgba(237,237,239,0.85)" textAnchor="middle">
              <text x={pad + iH * step + step / 2} y={y(PREVIEW[iH].h) - 4}>{PREVIEW[iH].h.toFixed(1)}</text>
              <text x={pad + iL * step + step / 2} y={y(PREVIEW[iL].l) + 12}>{PREVIEW[iL].l.toFixed(1)}</text>
            </g>
          );
        })()}
        <line x1={cx} x2={cx} y1={0} y2={H} stroke="rgba(237,237,239,0.35)" strokeDasharray={dash} />
        <line x1={0} x2={W - 50} y1={cy} y2={cy} stroke="rgba(237,237,239,0.35)" strokeDasharray={dash} />
        {[0.25, 0.5, 0.75].map((f) => (
          <text key={f} x={W - 44} y={H * f + 4} fill="#A6A6AD" fontSize={look.textSize} fontFamily="Inter, sans-serif">{(hi - (hi - lo) * f).toFixed(1)}</text>
        ))}
        {(look.lastPrice === "label" || look.lastPrice === "both") && (
          <g>
            <rect x={W - 48} y={y(last.c) - 9} width={46} height={18} rx={3} fill={last.c >= last.o ? look.up : look.down} />
            <text x={W - 44} y={y(last.c) + 4} fill={look.up === "#EDEDEF" && last.c >= last.o ? "#000" : "#fff"} fontSize={look.textSize} fontFamily="Inter, sans-serif">{last.c.toFixed(1)}</text>
          </g>
        )}
      </svg>
    </div>
  );
}

/** MMT-style palette strip: the chart background, then up, then down. */
function ThemeStrip({ bg, up, down }: { bg: string; up: string; down: string }) {
  return (
    <div className="mt-2.5 h-[18px] rounded-full overflow-hidden flex ring-1 ring-white/[0.06]">
      <span className="flex-1" style={{ background: bg === "card" ? "#070709" : bg }} />
      <span className="flex-[1.4]" style={{ background: up }} />
      <span className="flex-[1.4]" style={{ background: down }} />
    </div>
  );
}
