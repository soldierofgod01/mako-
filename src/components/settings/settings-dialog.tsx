"use client";
// ════════════════════════════════════════════════════════════════
// Settings — the user's own Mako. Opened from the account button in the
// nav rail (and the chart toolbar's gear, which lands on Chart).
//   Profile    name, handle, mark + tint
//   Trading    coin / timeframe Mako opens on, start page, toolbar timeframes
//   Chart      theme presets, candle colours, background, grid, crosshair,
//              price line, text size, timezone — with a live preview
//   Appearance accent colour for selected states
// Everything applies instantly and saves to the account.
// ════════════════════════════════════════════════════════════════
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useUser } from "@clerk/nextjs";
import { ChartLineUp, Check, Palette, Sliders, UserCircle, X, type Icon as PhIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import {
  ACCENTS, CHART_THEMES, DEFAULT_LOOK, DEFAULT_PINNED, MARKS, MAX_SAVED_THEMES, TIMEZONES, accentHex, cleanHandle, displayName, themeLookOf, usePrefs,
  type AccentId, type ChartLook, type SettingsTab, type StartPage,
} from "@/lib/prefs/prefs";
import { CHART_INTERVALS, INTERVAL_LABEL, type ChartInterval } from "@/lib/hooks/use-orderflow";
import { onSyncStatus, syncStatus } from "@/lib/prefs/sync";
import { APP_THEMES, appTheme, type AppTheme, type AppThemeId } from "@/lib/prefs/app-themes";
import { Avatar } from "./avatar";
import { Num, Row, Section, Seg, Select, Toggle } from "@/components/bias/draw-settings";
import { ColorSwatch } from "@/components/bias/draw-color";

const TABS: { id: SettingsTab; label: string; icon: PhIcon }[] = [
  { id: "profile", label: "Profile", icon: UserCircle },
  { id: "trading", label: "Trading", icon: Sliders },
  { id: "chart", label: "Chart", icon: ChartLineUp },
  { id: "appearance", label: "Appearance", icon: Palette },
];

export function SettingsDialog() {
  const open = usePrefs((s) => s.settingsOpen);
  const close = usePrefs((s) => s.closeSettings);
  const openTab = usePrefs((s) => s.openSettings);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open, close]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-[2px]" onMouseDown={close}>
      <div onMouseDown={(e) => e.stopPropagation()} className="w-[min(820px,calc(100vw-48px))] h-[min(600px,calc(100vh-48px))] flex rounded-2xl border border-white/[0.1] bg-popover shadow-[0_24px_64px_rgba(0,0,0,0.6)] overflow-hidden">
        {/* Tab rail */}
        <div className="w-[188px] shrink-0 border-r border-white/[0.06] p-3 flex flex-col">
          <div className="px-2 pt-1 pb-4 text-[16px] font-semibold text-white">Settings</div>
          <nav className="flex flex-col gap-0.5">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => openTab(t.id)}
                className={cn("h-9 px-2.5 rounded-lg flex items-center gap-2.5 text-[13.5px] font-medium transition-colors", open === t.id ? "bg-white/[0.08] text-sel" : "text-[#9B9BA0] hover:text-white hover:bg-white/[0.04]")}
              >
                <t.icon size={17} />
                {t.label}
              </button>
            ))}
          </nav>
          <SyncNote />
        </div>
        {/* Content */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="h-14 shrink-0 px-6 flex items-center justify-between">
            <span className="text-[15px] font-semibold text-white">{TABS.find((t) => t.id === open)?.label}</span>
            <button onClick={close} title="Close" className="h-8 w-8 rounded-lg flex items-center justify-center text-[#B4B4BA] hover:text-white hover:bg-white/[0.06]"><X size={16} /></button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto px-6 pb-6">
            {open === "profile" && <ProfileTab />}
            {open === "trading" && <TradingTab />}
            {open === "chart" && <ChartTab />}
            {open === "appearance" && <AppearanceTab />}
          </div>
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
    <div className="mt-auto px-2 pb-1 flex items-center gap-1.5 text-[11.5px] text-[#8E8E96]">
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
  return (
    <div className="flex flex-col gap-5">
      {/* Card preview */}
      <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 flex items-center gap-4">
        <Avatar mark={profile.mark} tint={profile.tint} initial={name.charAt(0).toUpperCase()} size={56} />
        <div className="min-w-0">
          <div className="text-[17px] font-semibold text-white truncate">{name}</div>
          <div className="text-[13px] text-[#9B9BA0] truncate">{profile.handle ? `@${profile.handle}` : email}</div>
        </div>
      </div>

      <Section title="About you">
        <Row label="Display name">
          <TextInput value={profile.name} placeholder={email.split("@")[0]} max={32} onChange={(v) => setP({ name: v })} />
        </Row>
        <Row label="Handle" hint="Shown under your name. Letters, numbers and _ only">
          <TextInput value={profile.handle} prefix="@" placeholder="yourhandle" max={20} onChange={(v) => setP({ handle: cleanHandle(v) })} />
        </Row>
      </Section>

      <Section title="Mark">
        <div className="grid grid-cols-7 gap-2 pt-1">
          {MARKS.map((m) => (
            <button key={m.id} title={m.label} onClick={() => setP({ mark: m.id })} className={cn("h-14 rounded-xl flex items-center justify-center border transition-colors", profile.mark === m.id ? "border-white/[0.3] bg-white/[0.06]" : "border-white/[0.06] hover:border-white/[0.16] hover:bg-white/[0.03]")}>
              <Avatar mark={m.id} tint={profile.tint} initial={name.charAt(0).toUpperCase()} size={34} />
            </button>
          ))}
        </div>
      </Section>

      <Section title="Mark colour">
        <AccentPicker value={profile.tint} onChange={(id) => setP({ tint: id })} />
      </Section>
    </div>
  );
}

function TextInput({ value, onChange, placeholder, prefix, max }: { value: string; onChange: (v: string) => void; placeholder?: string; prefix?: string; max: number }) {
  return (
    <div className="w-[240px] h-9 px-2.5 flex items-center gap-1 rounded-lg bg-white/[0.04] border border-white/[0.1] focus-within:border-white/[0.25]">
      {prefix && <span className="text-[13px] text-[#8E8E96]">{prefix}</span>}
      <input
        value={value}
        maxLength={max}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.stopPropagation()}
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
      <Section title="Toolbar timeframes" right={<button onClick={() => setT({ pinned: DEFAULT_PINNED })} className="text-[11.5px] text-[#8E8E96] hover:text-white">Reset</button>}>
        <div className="text-[12.5px] text-[#8E8E96] pb-2">The buttons above the chart. The rest stay in the timeframe menu.</div>
        <div className="grid grid-cols-7 gap-1.5">
          {ALL_TF.map((i) => {
            const on = trading.pinned.includes(i);
            return (
              <button key={i} onClick={() => togglePin(i)} className={cn("h-9 rounded-lg text-[13px] font-semibold ds-num border transition-colors", on ? "bg-white/[0.12] border-white/[0.18] text-sel" : "bg-white/[0.02] border-white/[0.07] text-[#8E8E96] hover:text-white")}>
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
        <div className="grid grid-cols-4 gap-2 pt-1">
          {tiles.map((t) => {
            const on = look.theme === t.id;
            return (
              <div key={t.id} className="relative group">
                <button title={t.sub} onClick={() => setL({ ...t.look, theme: t.id }, true)} className={cn("w-full rounded-xl border p-2 text-left transition-colors", on ? "border-white/[0.3] bg-white/[0.06]" : "border-white/[0.06] hover:border-white/[0.16]")}>
                  <MiniCandles up={t.look.up} down={t.look.down} bg={t.look.bg} />
                  <div className="mt-1.5 flex items-center justify-between gap-1 text-[12px] font-medium text-white"><span className="truncate">{t.label}</span>{on && <Check size={12} className="shrink-0" />}</div>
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
              className="h-8 px-3 rounded-lg border border-white/[0.1] text-[12.5px] text-[#B4B4BA] hover:text-white hover:border-white/[0.2] disabled:opacity-40"
            >Save as theme…</button>
          ) : (
            <>
              <input
                autoFocus value={naming} maxLength={24} placeholder="Theme name"
                onChange={(e) => setNaming(e.target.value)}
                onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") saveTheme(); if (e.key === "Escape") setNaming(null); }}
                className="w-[200px] h-8 px-2.5 rounded-lg bg-white/[0.04] border border-white/[0.1] focus:border-white/[0.25] outline-none text-[12.5px] text-white placeholder:text-[#5A5A62]"
              />
              <button onClick={saveTheme} className="h-8 px-3 rounded-lg bg-white/[0.12] text-[12.5px] font-semibold text-white hover:bg-white/[0.16]">Save</button>
              <button onClick={() => setNaming(null)} className="h-8 px-2 text-[12.5px] text-[#8E8E96] hover:text-white">Cancel</button>
            </>
          )}
          {look.theme === "custom" && naming == null && <span className="text-[11.5px] text-[#8E8E96]">Custom: your own changes on top of a theme</span>}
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
        <button onClick={() => update((s) => ({ ...s, look: DEFAULT_LOOK }))} className="h-8 px-3 rounded-lg border border-white/[0.1] text-[12.5px] text-[#B4B4BA] hover:text-white hover:border-white/[0.2]">Reset chart look</button>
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
    <div className="rounded-xl border border-white/[0.08] overflow-hidden" style={{ background: look.bg === "card" ? "#070709" : look.bg }}>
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

function MiniCandles({ up, down, bg }: { up: string; down: string; bg: string }) {
  const bars = [[3, 7, 2, 8], [7, 5, 4, 8.5], [5, 9, 4.5, 10], [9, 8, 7, 10.5], [8, 11, 7.5, 12], [11, 9.5, 9, 12]];
  return (
    <svg viewBox="0 0 60 30" className="w-full h-[38px] rounded-md block" style={{ background: bg === "card" ? "#070709" : bg }}>
      {bars.map(([o, c, l, h], i) => {
        const x = 7 + i * 9, Y = (v: number) => 28 - v * 2, col = c >= o ? up : down;
        return (
          <g key={i}>
            <line x1={x} x2={x} y1={Y(h)} y2={Y(l)} stroke={col} strokeWidth={0.8} />
            <rect x={x - 2.5} width={5} y={Y(Math.max(o, c))} height={Math.max(0.8, Math.abs(Y(o) - Y(c)))} fill={col} />
          </g>
        );
      })}
    </svg>
  );
}

// ─── Appearance ──────────────────────────────────────────────────
function AppearanceTab() {
  const accent = usePrefs((s) => s.accent);
  const themeId = usePrefs((s) => s.appTheme);
  const radius = usePrefs((s) => s.radius);
  const update = usePrefs((s) => s.update);
  const theme = appTheme(themeId);
  // Picking an app theme also gives the chart its candle colours (changeable after in Chart).
  const pickTheme = (id: AppThemeId) => update((s) => {
    const t = appTheme(id);
    return { ...s, appTheme: id, look: { ...s.look, up: t.up, down: t.down, theme: id === "mako" ? "mako" : "custom" } };
  });
  return (
    <div className="flex flex-col gap-5">
      <Section title="App theme">
        <div className="text-[12.5px] text-[#8E8E96] pb-2">Colours for the whole app: panels, text, accent and up/down. Your candle colours follow; change them after in Chart.</div>
        <div className="grid grid-cols-4 gap-2">
          {APP_THEMES.map((t) => {
            const on = themeId === t.id;
            return (
              <button key={t.id} title={t.sub} onClick={() => pickTheme(t.id)} className={cn("rounded-xl border p-1.5 text-left transition-colors", on ? "border-white/[0.35] bg-white/[0.06]" : "border-white/[0.07] hover:border-white/[0.18]")}>
                <ThemeSwatch t={t} />
                <div className="mt-1.5 px-0.5 flex items-center justify-between text-[12px] font-medium text-white">{t.label}{on && <Check size={12} />}</div>
              </button>
            );
          })}
        </div>
      </Section>
      <Section title="Accent colour">
        <div className="text-[12.5px] text-[#8E8E96] pb-2">Tints whatever is selected: the page you&apos;re on, active tabs, timeframes and filters.</div>
        <div className="flex flex-wrap gap-2 pt-1">
          <button onClick={() => update((s) => ({ ...s, accent: "theme" }))} className={cn("h-9 pl-2 pr-3 rounded-full border flex items-center gap-2 text-[12.5px] font-medium transition-colors", accent === "theme" ? "border-white/[0.3] bg-white/[0.06] text-white" : "border-white/[0.07] text-[#9B9BA0] hover:text-white hover:border-white/[0.16]")}>
            <span className="w-5 h-5 rounded-full" style={{ background: theme.accent, boxShadow: accent === "theme" ? `0 0 0 2px #141417, 0 0 0 3px ${theme.accent}` : undefined }} />
            Theme&apos;s own
          </button>
        </div>
        <AccentPicker value={accent === "theme" ? null : accent} onChange={(id) => update((s) => ({ ...s, accent: id }))} />
      </Section>
      <Section title="Shape">
        <Row label="Corner radius" hint="How rounded the panels are">
          <Seg value={radius} options={[{ v: "none", label: "None" }, { v: "small", label: "Small" }, { v: "default", label: "Default" }, { v: "large", label: "Large" }]} onChange={(v) => update((s) => ({ ...s, radius: v }))} />
        </Row>
      </Section>
      <Section title="Preview">
        <div className="flex items-center gap-1.5 pt-1">
          {["15m", "1h", "4h"].map((l, i) => (
            <span key={l} className={cn("h-8 px-3 rounded-full text-[12.5px] font-medium ds-num flex items-center", i === 1 ? "bg-elevated-2 text-sel" : "text-txt-secondary")}>{l}</span>
          ))}
          <span className="w-px h-5 bg-white/[0.08] mx-2" />
          {["All", "Favourites", "Movers"].map((l, i) => (
            <span key={l} className={cn("h-8 px-3.5 rounded-full text-[12.5px] font-medium border flex items-center", i === 0 ? "bg-elevated-2 border-border-strong text-sel" : "border-transparent text-txt-muted")}>{l}</span>
          ))}
          <span className="ml-auto text-[12.5px] ds-num text-positive">+2.41%</span>
          <span className="text-[12.5px] ds-num text-negative">−1.08%</span>
        </div>
      </Section>
    </div>
  );
}

/** A miniature of the app in a theme's colours: void, a card with text lines, a raised pill, accent, up/down bars. */
function ThemeSwatch({ t }: { t: AppTheme }) {
  return (
    <div className="h-[64px] rounded-lg p-1.5 flex gap-1" style={{ background: t.void }}>
      <div className="w-3 rounded-[4px] flex flex-col items-center gap-1 pt-1" style={{ background: t.base, boxShadow: `inset 0 0 0 1px ${t.edge}` }}>
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: t.accent }} />
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: t.txt3 }} />
      </div>
      <div className="flex-1 rounded-[5px] p-1.5 flex flex-col gap-1" style={{ background: t.base, boxShadow: `inset 0 0 0 1px ${t.edge}` }}>
        <div className="flex items-center gap-1">
          <span className="h-1.5 w-7 rounded-full" style={{ background: t.txt1 }} />
          <span className="h-1.5 w-4 rounded-full" style={{ background: t.txt3 }} />
          <span className="ml-auto h-2.5 w-5 rounded-full" style={{ background: t.elevated2 }} />
        </div>
        <div className="flex-1 flex items-end gap-[3px] px-0.5">
          {[5, 8, 6, 10, 7, 12, 9, 14].map((h, i) => (
            <span key={i} className="w-1 rounded-[1px]" style={{ height: h * 1.6, background: [0, 1, 3, 5, 7].includes(i) ? t.up : t.down }} />
          ))}
        </div>
      </div>
    </div>
  );
}

function AccentPicker({ value, onChange }: { value: AccentId | null; onChange: (id: AccentId) => void }) {
  return (
    <div className="flex flex-wrap gap-2 pt-1">
      {ACCENTS.map((a) => {
        const on = value === a.id;
        return (
          <button key={a.id} onClick={() => onChange(a.id)} className={cn("h-9 pl-2 pr-3 rounded-full border flex items-center gap-2 text-[12.5px] font-medium transition-colors", on ? "border-white/[0.3] bg-white/[0.06] text-white" : "border-white/[0.07] text-[#9B9BA0] hover:text-white hover:border-white/[0.16]")}>
            <span className="w-5 h-5 rounded-full" style={{ background: accentHex(a.id), boxShadow: on ? `0 0 0 2px #141417, 0 0 0 3px ${accentHex(a.id)}` : undefined }} />
            {a.label}
          </button>
        );
      })}
    </div>
  );
}
