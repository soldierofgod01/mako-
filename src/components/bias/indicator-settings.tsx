"use client";
// Indicator / study settings, modelled on OpenMarket's docked panel:
// Inputs (what's calculated) · Style (how it looks) · Visibility (which timeframes),
// with Reset, and one-line explanations under dropdown choices.
import { useEffect, useState } from "react";
import { X } from "@phosphor-icons/react";
import { Glide } from "@/components/ui/glide";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CHART_INTERVALS } from "@/lib/hooks/use-orderflow";
import type { FieldValue, SettingField, Values } from "./chart-settings";
import { Chip, LineGlyph, Num, Row, Section, Seg, Select, ThemeReset, Toggle } from "./draw-settings";
import { usePrefs } from "@/lib/prefs/prefs";
import { themePair } from "./theme-colors";
import { ColorSwatch } from "./draw-color";

type Tab = "inputs" | "style" | "show";
const IVS = Object.entries(CHART_INTERVALS) as [string, number][];

export interface SettingsTarget {
  key: string;
  title: string;
  desc?: string;
  fields: SettingField[];
  values: Values;
  set: (k: string, v: FieldValue) => void;
  reset: () => void;
  showOn: number[] | undefined;
  setShowOn: (v: number[] | undefined) => void;
}

export function IndicatorSettingsPanel({ target, iv, onClose }: { target: SettingsTarget; iv: number; onClose: () => void }) {
  const has = (t: "inputs" | "style") => target.fields.some((f) => (f.tab ?? "inputs") === t);
  const tabs: Tab[] = [...(has("inputs") ? ["inputs" as const] : []), ...(has("style") ? ["style" as const] : []), "show"];
  const [tab, setTab] = useState<Tab>(tabs[0]);
  // A different indicator opened in the same panel starts on its first tab.
  const [forKey, setForKey] = useState(target.key);
  if (forKey !== target.key) { setForKey(target.key); setTab(tabs[0]); }
  useEffect(() => {
    // defaultPrevented: a menu open on top took this Esc.
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented) onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const shown = target.fields.filter((f) => (f.tab ?? "inputs") === tab && (!f.when || f.when(target.values)));
  // Group into sections, keeping field order; untitled fields first.
  const groups: { title: string; fields: SettingField[] }[] = [];
  for (const f of shown) {
    const title = f.section ?? "";
    const g = groups.find((x) => x.title === title);
    if (g) g.fields.push(f); else groups.push({ title, fields: [f] });
  }
  groups.sort((a, b) => (a.title === "" ? -1 : b.title === "" ? 1 : 0));

  return (
    <div
      data-snap-skip
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="pointer-events-auto w-[340px] max-h-[min(560px,calc(100%-16px))] flex flex-col rounded-xl border border-white/[0.12] bg-popover shadow-[0_16px_48px_rgba(0,0,0,0.6)]"
    >
      <div className="h-12 shrink-0 pl-4 pr-2 flex items-center gap-1.5 border-b border-white/[0.07]">
        <span className="flex-1 min-w-0 truncate text-[12px] font-bold uppercase tracking-[0.06em] text-white">{target.title}</span>
        <Button size="sm" onClick={target.reset} tip="Back to the default settings">Reset</Button>
        <Button square size="sm" onClick={onClose} aria-label="Close"><X size={14} /></Button>
      </div>
      <div className="relative isolate shrink-0 px-4 flex items-center gap-5 border-b border-white/[0.07]">
        <Glide on={tab} className="border-b-2 border-white" />
        {tabs.map((t) => (
          <button key={t} data-glide={t} onClick={() => setTab(t)} className={cn("h-10 -mb-px text-[13px] font-semibold transition-colors", tab === t ? "text-white" : "text-txt-muted hover:text-white")}>
            {t === "inputs" ? "Inputs" : t === "style" ? "Style" : "Visibility"}
          </button>
        ))}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3.5">
        {tab === "show" ? (
          <ShowOn value={target.showOn} onChange={target.setShowOn} iv={iv} />
        ) : (
          <>
            {target.desc && tab === tabs[0] && <p className="text-[12px] leading-[1.45] text-txt-muted mb-2">{target.desc}</p>}
            {groups.map((g) =>
              g.title ? (
                <Section key={g.title} title={g.title}>{g.fields.map((f) => <FieldRow key={f.key} f={f} target={target} />)}</Section>
              ) : (
                <div key="_" className="flex flex-col gap-0.5">{g.fields.map((f) => <FieldRow key={f.key} f={f} target={target} />)}</div>
              )
            )}
          </>
        )}
      </div>
    </div>
  );
}

function FieldRow({ f, target }: { f: SettingField; target: SettingsTarget }) {
  const v = target.values[f.key];
  const set = (x: FieldValue) => target.set(f.key, x);
  const look = usePrefs((s) => s.look);
  let ctl: React.ReactNode = null;
  switch (f.type) {
    case "select":
      ctl = <Select value={v as string | number} options={f.options ?? []} onChange={set} width={176} />;
      break;
    case "number":
      ctl = <Num value={v as number} onChange={(x) => x != null && set(x)} min={f.min} max={f.max} step={f.step} suffix={f.suffix} width={f.suffix && f.suffix.length > 4 ? 148 : 104} />;
      break;
    case "toggle":
      ctl = <Toggle on={!!v} onChange={set} />;
      break;
    case "color":
      ctl = f.auto ? (
        <>
          <ThemeReset own={v === "auto" ? undefined : String(v)} reset={() => set("auto")} />
          <ColorSwatch value={v === "auto" ? themePair(look)[f.auto] : String(v)} onChange={set} withHex />
        </>
      ) : <ColorSwatch value={String(v)} onChange={set} withHex />;
      break;
    case "width":
      ctl = <Seg value={v as number} onChange={set} options={[1, 2, 3, 4].map((w) => ({ v: w, title: `${w}px`, label: <span className="w-4 rounded-full bg-current" style={{ height: w }} /> }))} />;
      break;
    case "line":
      ctl = <Seg value={v as string} onChange={set} options={(["solid", "dashed", "dotted"] as const).map((l) => ({ v: l, title: l, label: <LineGlyph l={l} /> }))} />;
      break;
  }
  return <Row label={f.label} hint={f.hint}>{ctl}</Row>;
}

function ShowOn({ value, onChange, iv }: { value: number[] | undefined; onChange: (v: number[] | undefined) => void; iv: number }) {
  const all = value == null;
  const cur = new Set(value ?? IVS.map(([, ms]) => ms));
  const put = (s: Set<number>) => onChange(s.size === IVS.length ? undefined : IVS.map(([, ms]) => ms).filter((ms) => s.has(ms)));
  return (
    <Section title="Show on">
      <Row label="All timeframes"><Toggle on={all} onChange={(v) => onChange(v ? undefined : [iv])} /></Row>
      <div className="flex flex-wrap gap-1 py-1">
        {IVS.map(([label, ms]) => (
          <Chip key={label} on={cur.has(ms)} onClick={() => { const s = new Set(cur); if (s.has(ms)) s.delete(ms); else s.add(ms); if (s.size) put(s); }} title={ms === iv ? "Current timeframe" : undefined}>
            <span className={cn(ms === iv && "underline underline-offset-2")}>{label}</span>
          </Chip>
        ))}
      </div>
      <div className="flex items-center gap-3 text-[13px] underline-offset-4 [&>button]:underline [&>button]:decoration-white/20">
        <button onClick={() => put(new Set(IVS.filter(([, ms]) => ms >= iv).map(([, ms]) => ms)))} className="text-txt-secondary hover:text-white">This and above</button>
        <button onClick={() => put(new Set(IVS.filter(([, ms]) => ms <= iv).map(([, ms]) => ms)))} className="text-txt-secondary hover:text-white">This and below</button>
        <button onClick={() => put(new Set([iv]))} className="text-txt-secondary hover:text-white">Only this</button>
      </div>
      <p className="mt-2 text-[12px] text-txt-muted">Hidden timeframes keep the indicator in the legend, greyed out.</p>
    </Section>
  );
}
