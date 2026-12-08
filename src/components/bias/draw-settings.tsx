"use client";
// Selected-drawing bar + settings panel, laid out like OpenMarket's:
// a floating bar at the top of the chart, and under it a two-column panel
// (style on the left; stats / position / "show on" on the right) with
// Templates and Reset in the header. FRVP gets Source / Style / Show on tabs.
import { useEffect, useRef, useState } from "react";
import { CopySimple, DotsThree, GearSix, Lock, LockOpen, Plus, SortAscending, SortDescending, Trash, X } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { CHART_INTERVALS } from "@/lib/hooks/use-orderflow";
import {
  avBands, DRAW_COLORS, FIB_DEFAULT, FIBEXT_DEFAULT, FRVP_DEFAULT, fmtQty, hasSavedDefault, KINDS, levelColor, loadTemplates, posQty,
  type DrawingController, type DrawKind, type DrawOpts, type DrawStyle, type DrawUiState, type FibLevel, type FrvpStat,
  type LevelStyle, type LineStyle, type Pt, type StatKey,
} from "./drawings";
import { ColorSwatch, joinColor, splitColor } from "./draw-color";
import { usePrefs } from "@/lib/prefs/prefs";
import { themePair } from "./theme-colors";

type Sel = NonNullable<DrawUiState["selected"]>;
/** Price rounded to the chart axis precision (same rule as the price scale). */
function rp(p: number) {
  const a = Math.abs(p);
  const dp = a > 0 ? Math.min(8, Math.max(0, 5 - (Math.floor(Math.log10(a)) + 1))) : 2;
  return Number(p.toFixed(Math.max(dp, a >= 1000 ? 1 : dp)));
}
const LINE_FAMILY = new Set<DrawKind>(["trend", "ray", "extended", "info", "arrow"]);
const SHAPES = new Set<DrawKind>(["rect", "ellipse", "circle", "triangle"]);
const CHANNELS = new Set<DrawKind>(["channel", "regression", "flattop", "disjoint", "pitchfork"]);
const FIBS = new Set<DrawKind>(["fib", "fibext", "fibchannel"]);
const TEXTUAL = new Set<DrawKind>(["text", "note", "callout", "signpost"]);
const H_LINES = new Set<DrawKind>(["hline", "hray", "cross"]);

// ═══════════════════════════════ floating bar ═══════════════════════════════
export function DrawSelectionBar({ ui, ctrl }: { ui: DrawUiState; ctrl: DrawingController | null }) {
  const d = ui.selected;
  const setSettingsFor = (id: string | null) => ctrl?.setSettingsFor(id);
  const [moreFor, setMoreFor] = useState<string | null>(null);
  const more = !!d && moreFor === d.id;
  const setMore = (v: boolean) => setMoreFor(v && d ? d.id : null);
  if (!d || ui.editing) return null;
  const def = KINDS[d.kind];
  const open = ui.settingsFor === d.id;
  const pos = d.kind === "long" || d.kind === "short";
  return (
    <div data-snap-skip className="absolute top-2 left-2 right-2 z-30 flex flex-col items-center gap-2 pointer-events-none">
      <div onMouseDown={(e) => e.stopPropagation()} className="pointer-events-auto h-9 px-1.5 flex items-center gap-1 rounded-xl border border-white/[0.12] bg-popover/95 shadow-[0_12px_32px_rgba(0,0,0,0.55)] backdrop-blur">
        <span className="px-1.5 text-[12px] font-medium text-[#B4B4BA] whitespace-nowrap">{def.label}</span>
        {(def.colors || pos) && !pos && (
          <>
            <Sep />
            <ColorSwatch value={d.style.color} onChange={(c) => ctrl?.styleSelected({ color: c })} size={20} title="Line colour" />
            {DRAW_COLORS.slice(0, 4).map((c) => (
              <button
                key={c}
                onClick={() => ctrl?.styleSelected({ color: c })}
                title={c}
                className={cn("w-[18px] h-[18px] rounded-[5px] border transition-transform hover:scale-110", splitColor(d.style.color).hex === c ? "border-white" : "border-transparent")}
                style={{ background: c }}
              />
            ))}
          </>
        )}
        {(def.widths || pos) && (
          <>
            <Sep />
            <WidthPicker value={d.style.width} onChange={(w) => ctrl?.styleSelected({ width: w })} />
            <LineStylePicker value={lineOf(d.style)} onChange={(l) => ctrl?.styleSelected(lineStyle(l))} />
          </>
        )}
        <Sep />
        <BarBtn title={d.locked ? "Unlock drawing" : "Lock drawing (stops it moving)"} on={!!d.locked} onClick={() => ctrl?.toggleLockSelected()}>
          {d.locked ? <Lock size={16} /> : <LockOpen size={16} />}
        </BarBtn>
        <BarBtn title="Settings" on={open} onClick={() => setSettingsFor(open ? null : d.id)}><GearSix size={16} /></BarBtn>
        <div className="relative">
          <BarBtn title="More" on={more} onClick={() => setMore(!more)}><DotsThree size={18} weight="bold" /></BarBtn>
          {more && (
            <Menu onClose={() => setMore(false)} className="right-0 top-9 w-[180px]">
              <MenuItem icon={<CopySimple size={15} />} onClick={() => { ctrl?.cloneSelected(); setMore(false); }}>Clone</MenuItem>
              <MenuItem icon={<SortAscending size={15} />} onClick={() => { ctrl?.orderSelected(true); setMore(false); }}>Bring to front</MenuItem>
              <MenuItem icon={<SortDescending size={15} />} onClick={() => { ctrl?.orderSelected(false); setMore(false); }}>Send to back</MenuItem>
            </Menu>
          )}
        </div>
        <BarBtn title="Delete (Del)" danger onClick={() => ctrl?.deleteSelected()}><Trash size={16} /></BarBtn>
      </div>
      {open && <SettingsPanel key={d.id} d={d} ui={ui} ctrl={ctrl} onClose={() => setSettingsFor(null)} />}
    </div>
  );
}

function Sep() { return <span className="w-px h-5 bg-border mx-0.5 shrink-0" />; }
function BarBtn({ title, on, danger, onClick, children }: { title: string; on?: boolean; danger?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} title={title} className={cn("h-7 w-7 rounded-lg flex items-center justify-center transition-colors", on ? "bg-elevated-2 text-txt-primary" : danger ? "text-txt-secondary hover:text-negative hover:bg-elevated" : "text-txt-secondary hover:text-txt-primary hover:bg-elevated")}>
      {children}
    </button>
  );
}
function lineOf(st: DrawStyle): LineStyle { return st.line ?? (st.dash ? "dashed" : "solid"); }
function lineStyle(l: LineStyle): Partial<DrawStyle> { return { line: l, dash: l === "dashed" }; }
export function LineGlyph({ l, w = 18 }: { l: LineStyle; w?: number }) {
  return <svg width={w} height="6" viewBox={`0 0 ${w} 6`}><line x1="1" y1="3" x2={w - 1} y2="3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeDasharray={l === "dashed" ? "4 3" : l === "dotted" ? "0.1 3" : undefined} /></svg>;
}
function WidthPicker({ value, onChange }: { value: number; onChange: (w: number) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} title="Line width" className={cn("h-7 px-2 rounded-lg flex items-center gap-1.5 text-[12px] ds-num transition-colors", open ? "bg-elevated-2 text-txt-primary" : "text-txt-secondary hover:text-txt-primary hover:bg-elevated")}>
        <span className="w-3.5 rounded-full bg-current" style={{ height: Math.max(1, Math.min(4, value)) }} />{value}px
      </button>
      {open && (
        <Menu onClose={() => setOpen(false)} className="left-0 top-9 w-[120px]">
          {[1, 1.5, 2, 3, 4].map((w) => (
            <MenuItem key={w} on={value === w} onClick={() => { onChange(w); setOpen(false); }} icon={<span className="w-5 rounded-full bg-current" style={{ height: w }} />}>{w}px</MenuItem>
          ))}
        </Menu>
      )}
    </div>
  );
}
function LineStylePicker({ value, onChange }: { value: LineStyle; onChange: (l: LineStyle) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} title="Line style" className={cn("h-7 px-1.5 rounded-lg flex items-center transition-colors", open ? "bg-elevated-2 text-txt-primary" : "text-txt-secondary hover:text-txt-primary hover:bg-elevated")}>
        <LineGlyph l={value} />
      </button>
      {open && (
        <Menu onClose={() => setOpen(false)} className="left-0 top-9 w-[130px]">
          {(["solid", "dashed", "dotted"] as LineStyle[]).map((l) => (
            <MenuItem key={l} on={value === l} onClick={() => { onChange(l); setOpen(false); }} icon={<LineGlyph l={l} />}>{l[0].toUpperCase() + l.slice(1)}</MenuItem>
          ))}
        </Menu>
      )}
    </div>
  );
}
function Menu({ onClose, className, style, children }: { onClose: () => void; className?: string; style?: React.CSSProperties; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (!ref.current?.parentElement?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [onClose]);
  return <div ref={ref} style={style} onMouseDown={(e) => e.stopPropagation()} className={cn("absolute z-50 rounded-xl border border-white/[0.12] bg-popover shadow-2xl py-1", className)}>{children}</div>;
}
function MenuItem({ icon, on, onClick, children, sub }: { icon?: React.ReactNode; on?: boolean; onClick: () => void; children: React.ReactNode; sub?: string }) {
  return (
    <button onClick={onClick} className={cn("w-full px-3 py-1.5 flex items-center gap-2.5 text-left text-[12.5px] transition-colors hover:bg-elevated", on ? "text-white bg-elevated-2" : "text-[#D4D4D8]")}>
      {icon && <span className="w-5 flex justify-center shrink-0">{icon}</span>}
      <span className="flex-1 min-w-0">
        <span className="block truncate">{children}</span>
        {sub && <span className="block text-[11.5px] text-[#8E8E96] leading-snug whitespace-normal">{sub}</span>}
      </span>
    </button>
  );
}

// ═══════════════════════════════ form controls ═══════════════════════════════
export function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="pt-3 first:pt-0">
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8E8E96]">{title}</span>
        {right}
      </div>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  );
}
export function Row({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="min-h-[34px] flex items-center justify-between gap-3" title={hint}>
      <span className="text-[13px] text-[#E4E4E7] whitespace-nowrap">{label}</span>
      <div className="flex items-center gap-1.5 min-w-0">{children}</div>
    </div>
  );
}
export function Toggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button onClick={() => onChange(!on)} className={cn("h-[26px] w-[58px] rounded-full flex items-center px-2.5 text-[11px] font-semibold tracking-wide border transition-colors", on ? "bg-white/[0.14] border-white/[0.16] text-white" : "bg-elevated border-white/[0.08] text-[#8E8E96] hover:text-white")}>
      <span className="flex-1 text-left">{on ? "ON" : "OFF"}</span>
      <span className={cn("w-[7px] h-[7px] rounded-full shrink-0", on ? "bg-white" : "bg-[#5A5A62]")} />
    </button>
  );
}
export function Seg<T extends string | number | boolean>({ value, options, onChange }: { value: T; options: { v: T; label: React.ReactNode; title?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="h-8 flex items-center rounded-lg bg-elevated border border-white/[0.08] p-[2px]">
      {options.map((o) => (
        <button key={String(o.v)} title={o.title} onClick={() => onChange(o.v)} className={cn("h-full min-w-[30px] px-2.5 rounded-md text-[12.5px] font-semibold flex items-center justify-center transition-colors", value === o.v ? "bg-white/[0.14] text-white" : "text-[#9B9BA0] hover:text-white")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
export function Select<T extends string | number>({ value, options, onChange, width = 132 }: { value: T; options: { v: T; label: string; sub?: string }[]; onChange: (v: T) => void; width?: number }) {
  // The list is position: fixed, placed from the button, so a scrolling settings panel
  // can't clip it; it opens upward when there isn't room below.
  const [pos, setPos] = useState<React.CSSProperties | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const cur = options.find((o) => o.v === value);
  const wide = options.some((o) => o.sub);
  const toggle = () => {
    if (pos) { setPos(null); return; }
    const r = btn.current?.getBoundingClientRect();
    if (!r) return;
    const listH = Math.min(280, options.length * (wide ? 46 : 32) + 10);
    const up = r.bottom + 4 + listH > window.innerHeight - 8 && r.top - 4 - listH > 8;
    const w = Math.max(width, wide ? 260 : 0);
    setPos({ position: "fixed", left: Math.max(8, r.right - w), width: w, ...(up ? { top: r.top - 4 - listH } : { top: r.bottom + 4 }) });
  };
  useEffect(() => {
    if (!pos) return;
    // Scrolling anything else moves the button away from the list: close it.
    const close = (e: Event) => {
      const t = e.target as HTMLElement | null;
      const inList = !!t && typeof t.closest === "function" && (!!t.closest("[data-select-list]") || !!t.querySelector?.(":scope > [data-select-list]"));
      if (!inList) setPos(null);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [pos]);
  return (
    <div className="relative">
      <button ref={btn} onClick={toggle} style={{ width }} className="h-8 px-2.5 rounded-lg bg-elevated border border-white/[0.1] flex items-center justify-between gap-2 text-[12.5px] font-medium text-white hover:border-white/[0.2]">
        <span className="truncate">{cur?.label ?? String(value)}</span>
        <span className="text-[#8E8E96] text-[9px]">▼</span>
      </button>
      {pos && (
        <Menu onClose={() => setPos(null)} style={pos} className="max-h-[280px] overflow-y-auto">
          <div data-select-list>
            {options.map((o) => <MenuItem key={String(o.v)} on={o.v === value} sub={o.sub} onClick={() => { onChange(o.v); setPos(null); }}>{o.label}</MenuItem>)}
          </div>
        </Menu>
      )}
    </div>
  );
}
export function Num({ value, onChange, suffix, prefix, width = 76, step, min, max, placeholder }: { value: number | undefined; onChange: (v: number | undefined) => void; suffix?: string; prefix?: string; width?: number; step?: number; min?: number; max?: number; placeholder?: string }) {
  const [txt, setTxt] = useState(value == null ? "" : String(value));
  const [was, setWas] = useState(value);
  if (was !== value) { setWas(value); setTxt(value == null ? "" : String(value)); }
  const commit = () => {
    if (txt === (value == null ? "" : String(value))) return; // focus + blur without an edit changes nothing
    const v = parseFloat(txt.replace(/[,$\s]/g, ""));
    if (!isFinite(v)) { if (txt.trim() === "" && placeholder) onChange(undefined); else setTxt(value == null ? "" : String(value)); return; }
    let c = v; if (min != null) c = Math.max(min, c); if (max != null) c = Math.min(max, c);
    onChange(c);
  };
  return (
    <div style={{ width }} className="h-8 px-2 flex items-center gap-1 rounded-lg bg-elevated border border-white/[0.1] focus-within:border-white/[0.25]">
      {prefix && <span className="text-[11.5px] text-[#8E8E96]">{prefix}</span>}
      <input
        value={txt}
        placeholder={placeholder}
        inputMode="decimal"
        step={step}
        onChange={(e) => setTxt(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); e.stopPropagation(); }}
        className="w-full min-w-0 bg-transparent outline-none text-[12.5px] font-semibold ds-num text-white text-right placeholder:text-[#5A5A62] placeholder:font-normal"
      />
      {suffix && <span className="text-[11.5px] text-[#8E8E96]">{suffix}</span>}
    </div>
  );
}
export function Chip({ on, onClick, children, title }: { on: boolean; onClick: () => void; children: React.ReactNode; title?: string }) {
  return (
    <button onClick={onClick} title={title} className={cn("h-8 px-3 rounded-lg text-[12.5px] font-semibold ds-num border transition-colors", on ? "bg-white/[0.14] border-white/[0.18] text-white" : "bg-panel border-white/[0.08] text-[#8E8E96] hover:text-white")}>
      {children}
    </button>
  );
}
function Collapse({ title, sub, children, defaultOpen = false }: { title: string; sub?: string; children: React.ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="pt-3">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between mb-1">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#8E8E96]">{title}{sub && <span className="ml-2 normal-case tracking-normal font-normal text-txt-muted">{sub}</span>}</span>
        <span className={cn("text-[#8E8E96] text-[9px] transition-transform", open && "rotate-180")}>▼</span>
      </button>
      {open && <div className="flex flex-col gap-0.5">{children}</div>}
    </div>
  );
}

// ═══════════════════════════════ panel ═══════════════════════════════
interface P { d: Sel; o: DrawOpts; set: (p: Partial<DrawOpts>) => void; style: (p: Partial<DrawStyle>) => void; ctrl: DrawingController | null; ui: DrawUiState }

function SettingsPanel({ d, ui, ctrl, onClose }: { d: Sel; ui: DrawUiState; ctrl: DrawingController | null; onClose: () => void }) {
  const o: DrawOpts = { ...(KINDS[d.kind].opts?.() ?? {}), ...(d.opts ?? {}) };
  const p: P = { d, o, ui, ctrl, set: (x) => ctrl?.optsSelected(x), style: (x) => ctrl?.styleSelected(x) };
  const [tab, setTab] = useState<"source" | "style" | "show">("source");
  const k = d.kind;
  const frvp = k === "frvp";

  const left = (
    <>
      {LINE_FAMILY.has(k) && <LineFamily {...p} />}
      {H_LINES.has(k) && <HLine {...p} />}
      {SHAPES.has(k) && <Shape {...p} />}
      {CHANNELS.has(k) && <Channel {...p} />}
      {FIBS.has(k) && <Fib {...p} />}
      {(k === "long" || k === "short") && <Position {...p} />}
      {k === "avwap" && <Avwap {...p} />}
      {TEXTUAL.has(k) && <TextKind {...p} />}
      {!LINE_FAMILY.has(k) && !H_LINES.has(k) && !SHAPES.has(k) && !CHANNELS.has(k) && !FIBS.has(k) && !TEXTUAL.has(k) && !["long", "short", "avwap", "frvp", "prange", "drange", "measure"].includes(k) && <BasicLine {...p} />}
      {["prange", "drange", "measure"].includes(k) && <div className="text-[12px] text-txt-muted">Colours follow the move (green up, red down).</div>}
    </>
  );
  const right = (
    <>
      {LINE_FAMILY.has(k) && <Stats {...p} />}
      <Coords {...p} />
      <ShowOn {...p} />
    </>
  );

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className="pointer-events-auto w-[640px] max-w-full max-h-[min(600px,calc(100vh-220px))] flex flex-col rounded-xl border border-white/[0.12] bg-popover shadow-[0_16px_48px_rgba(0,0,0,0.6)]"
    >
      <div className="h-12 shrink-0 px-4 flex items-center gap-2 border-b border-white/[0.07]">
        <span className="flex-1 min-w-0 truncate text-[12px] font-bold uppercase tracking-[0.06em] text-white">{KINDS[k].label}</span>
        <Templates d={d} ctrl={ctrl} />
        <button onClick={() => ctrl?.resetSelected()} title="Reset this drawing to the original settings" className="h-7 px-2.5 rounded-lg text-[12.5px] font-medium text-[#D4D4D8] hover:text-white hover:bg-elevated-2">Reset</button>
        <button onClick={onClose} title="Close" className="h-7 w-7 rounded-lg flex items-center justify-center text-txt-muted hover:text-txt-primary hover:bg-elevated"><X size={14} /></button>
      </div>
      {frvp && (
        <div className="shrink-0 px-4 flex items-center gap-5 border-b border-white/[0.07]">
          {(["source", "style", "show"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={cn("h-10 text-[13px] font-semibold border-b-2 -mb-px transition-colors", tab === t ? "text-white border-white" : "text-[#8E8E96] border-transparent hover:text-white")}>
              {t === "source" ? "Source" : t === "style" ? "Style" : "Show on"}
            </button>
          ))}
        </div>
      )}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3.5">
        {frvp ? (
          tab === "source" ? <FrvpSource {...p} /> : tab === "style" ? <FrvpStyle {...p} /> : <><Coords {...p} /><ShowOn {...p} /></>
        ) : (
          <div className="grid gap-x-8 gap-y-0" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
            <div className="min-w-0">{left}</div>
            <div className="min-w-0">{right}</div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── templates ──
function Templates({ d, ctrl }: { d: Sel; ctrl: DrawingController | null }) {
  const [open, setOpen] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const [flash, setFlash] = useState("");
  const list = open ? loadTemplates(d.kind) : [];
  const done = (msg: string) => { setFlash(msg); setTimeout(() => setFlash(""), 1400); };
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className={cn("h-7 px-3 rounded-lg text-[12px] font-medium border transition-colors", open ? "bg-white/[0.14] border-white/[0.18] text-white" : "bg-elevated border-white/[0.12] text-white hover:bg-elevated-2")}>
        {flash || "Templates"}
      </button>
      {open && (
        <Menu onClose={() => { setOpen(false); setNaming(null); }} className="right-0 top-9 w-[260px]">
          {list.length === 0 && <div className="px-3 py-1.5 text-[12px] text-[#8E8E96]">No saved templates</div>}
          {list.map((t) => (
            <div key={t.name} className="group flex items-center hover:bg-elevated">
              <button onClick={() => { ctrl?.applyTemplate(t); setOpen(false); done("Applied"); }} className="flex-1 min-w-0 px-3 py-1.5 text-left text-[12.5px] text-txt-secondary hover:text-txt-primary truncate">{t.name}</button>
              <button onClick={() => ctrl?.deleteTemplate(d.kind, t.name)} title="Delete template" className="px-2 opacity-0 group-hover:opacity-100 text-txt-muted hover:text-negative"><X size={12} /></button>
            </div>
          ))}
          {naming == null ? (
            <MenuItem icon={<Plus size={14} />} onClick={() => setNaming("")}>Save as template…</MenuItem>
          ) : (
            <div className="px-2 py-1.5 flex items-center gap-1.5">
              <input
                autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} placeholder="Template name"
                onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter" && naming.trim()) { ctrl?.saveTemplate(naming); setNaming(null); setOpen(false); done("Saved"); } if (e.key === "Escape") setNaming(null); }}
                className="flex-1 min-w-0 h-7 px-2.5 rounded-lg bg-elevated border border-white/[0.1] outline-none text-[12.5px] text-white placeholder:text-[#5A5A62]"
              />
              <button onClick={() => { if (naming.trim()) { ctrl?.saveTemplate(naming); setNaming(null); setOpen(false); done("Saved"); } }} className="h-7 px-2.5 rounded-lg text-[12px] bg-elevated-2 text-txt-primary">Save</button>
            </div>
          )}
          <div className="my-1 border-t border-border" />
          <MenuItem onClick={() => { ctrl?.saveAsDefault(); setOpen(false); done("Default set"); }} sub="New ones get this look. Placement and text stay with this drawing.">Use these settings for new ones</MenuItem>
          {hasSavedDefault(d.kind) && <MenuItem onClick={() => { ctrl?.clearDefault(d.kind); setOpen(false); done("Default cleared"); }}>Reset to original settings</MenuItem>}
        </Menu>
      )}
    </div>
  );
}

// ── shared sections ──
function LineRows({ d, style, widths = true }: { d: Sel; style: P["style"]; widths?: boolean }) {
  return (
    <>
      <Row label="Color"><ColorSwatch withHex value={d.style.color} onChange={(c) => style({ color: c })} /></Row>
      {widths && <Row label="Width"><Num value={d.style.width} onChange={(v) => v != null && style({ width: v })} prefix="↔" suffix="px" min={0.5} max={12} width={84} /></Row>}
      {widths && <Row label="Style"><LineStyleSeg value={lineOf(d.style)} onChange={(l) => style(lineStyle(l))} /></Row>}
    </>
  );
}
function LineStyleSeg({ value, onChange }: { value: LineStyle; onChange: (l: LineStyle) => void }) {
  return <Seg value={value} onChange={onChange} options={(["solid", "dashed", "dotted"] as LineStyle[]).map((l) => ({ v: l, label: <LineGlyph l={l} w={22} />, title: l }))} />;
}
function TextSection({ d, o, set, ctrl, align = true }: P & { align?: boolean }) {
  return (
    <Section title="Text">
      <textarea
        value={d.text ?? ""}
        onChange={(e) => ctrl?.setTextSelected(e.target.value)}
        onKeyDown={(e) => e.stopPropagation()}
        placeholder="Type text…"
        rows={2}
        className="w-full mb-1 px-2.5 py-1.5 rounded-lg bg-elevated border border-white/[0.1] outline-none text-[13px] text-white placeholder:text-[#5A5A62] resize-none focus:border-white/[0.25]"
      />
      <Row label="Color"><ColorSwatch withHex value={o.textColor ?? splitColor(d.style.color).hex} onChange={(c) => set({ textColor: c })} /></Row>
      <Row label="Size">
        <Num value={o.textPx ?? 13} onChange={(v) => v != null && set({ textPx: v })} prefix="T" min={8} max={40} width={68} />
        <Chip on={!!o.bold} onClick={() => set({ bold: !o.bold })} title="Bold"><b>B</b></Chip>
        <Chip on={!!o.italic} onClick={() => set({ italic: !o.italic })} title="Italic"><i>I</i></Chip>
      </Row>
      {align && (
        <Row label="Position">
          <Select value={o.textH ?? (d.kind === "hline" || d.kind === "hray" ? "right" : "center")} width={86} onChange={(v) => set({ textH: v })} options={[{ v: "left", label: "Left" }, { v: "center", label: "Center" }, { v: "right", label: "Right" }]} />
          <Select value={o.textV ?? (SHAPES.has(d.kind) ? "middle" : "top")} width={86} onChange={(v) => set({ textV: v })} options={[{ v: "top", label: "Top" }, { v: "middle", label: "Middle" }, { v: "bottom", label: "Bottom" }]} />
        </Row>
      )}
    </Section>
  );
}

function BasicLine(p: P) {
  const def = KINDS[p.d.kind];
  return <Section title="Line"><LineRows d={p.d} style={p.style} widths={!!def.widths} /></Section>;
}
function LineFamily(p: P) {
  const { o, set } = p;
  const ext = o.extend ?? "none";
  const setExt = (l: boolean, r: boolean) => set({ extend: l && r ? "both" : l ? "left" : r ? "right" : "none" });
  const L = ext === "left" || ext === "both", R = ext === "right" || ext === "both";
  return (
    <>
      <Section title="Line">
        <LineRows d={p.d} style={p.style} />
        <Row label="Extend left"><Toggle on={L} onChange={(v) => setExt(v, R)} /></Row>
        <Row label="Extend right"><Toggle on={R} onChange={(v) => setExt(L, v)} /></Row>
        <Row label="Arrow at start"><Toggle on={!!o.arrowStart} onChange={(v) => set({ arrowStart: v })} /></Row>
        <Row label="Arrow at end"><Toggle on={!!o.arrowEnd} onChange={(v) => set({ arrowEnd: v })} /></Row>
        <Row label="Middle point"><Toggle on={!!o.midPoint} onChange={(v) => set({ midPoint: v })} /></Row>
        <Row label="Price labels"><Toggle on={!!o.priceLabels} onChange={(v) => set({ priceLabels: v })} /></Row>
      </Section>
      <TextSection {...p} />
    </>
  );
}
const STATS: { v: StatKey; label: string }[] = [{ v: "change", label: "Price change" }, { v: "pct", label: "Percent" }, { v: "bars", label: "Bars" }, { v: "time", label: "Time" }, { v: "angle", label: "Angle" }];
function Stats({ o, set }: P) {
  const cur = o.stats ?? [];
  return (
    <Section title="Stats">
      <div className="flex flex-wrap gap-1 mb-1">
        {STATS.map((s) => <Chip key={s.v} on={cur.includes(s.v)} onClick={() => set({ stats: cur.includes(s.v) ? cur.filter((x) => x !== s.v) : [...cur, s.v] })}>{s.label}</Chip>)}
      </div>
      {cur.length ? (
        <>
          <Row label="Position"><Select value={o.statsPos ?? "auto"} width={96} onChange={(v) => set({ statsPos: v })} options={[{ v: "auto", label: "Auto" }, { v: "left", label: "Left" }, { v: "center", label: "Center" }, { v: "right", label: "Right" }]} /></Row>
          <Row label="Always show" hint="Off: stats show only while the line is selected"><Toggle on={!!o.statsAlways} onChange={(v) => set({ statsAlways: v })} /></Row>
        </>
      ) : <div className="text-[12px] text-[#8E8E96]">Stats are hidden: turn on a stat above to show them.</div>}
    </Section>
  );
}
function HLine(p: P) {
  const { o, set } = p;
  return (
    <>
      <Section title="Line">
        <LineRows d={p.d} style={p.style} />
        <Row label="Price label"><Toggle on={o.axisLabel !== false} onChange={(v) => set({ axisLabel: v })} /></Row>
      </Section>
      {p.d.kind !== "cross" && <TextSection {...p} />}
    </>
  );
}
function FillRow({ d, o, set }: P) {
  const fill = o.fillColor ?? joinColor(splitColor(d.style.color).hex, 0.11);
  return (
    <Row label="Fill">
      <ColorSwatch withHex value={fill} onChange={(c) => set({ fillColor: c, fill: true })} />
      <span className="text-[12px] text-[#B4B4BA] ds-num w-9 text-right">{Math.round(splitColor(fill).a * 100)}%</span>
      <Toggle on={o.fill !== false} onChange={(v) => set({ fill: v })} />
    </Row>
  );
}
function Shape(p: P) {
  const { o, set, d } = p;
  return (
    <>
      <Section title="Fill"><FillRow {...p} /></Section>
      <Section title="Stroke">
        <LineRows d={d} style={p.style} />
        {d.kind === "rect" && <Row label="Middle line"><Toggle on={!!o.midLine} onChange={(v) => set({ midLine: v })} /></Row>}
      </Section>
      <TextSection {...p} />
      {d.kind === "rect" && (
        <Section title="Appearance">
          <Row label="Extend"><Select value={o.extend ?? "none"} width={96} onChange={(v) => set({ extend: v })} options={[{ v: "none", label: "None" }, { v: "left", label: "Left" }, { v: "right", label: "Right" }, { v: "both", label: "Both" }]} /></Row>
        </Section>
      )}
    </>
  );
}
function Channel(p: P) {
  const { o, set, d } = p;
  return (
    <>
      <Section title="Line"><LineRows d={d} style={p.style} /></Section>
      <Section title="Fill"><FillRow {...p} /></Section>
      {d.kind === "channel" && <Section title="Appearance"><Row label="Extend"><Select value={o.extend ?? "none"} width={96} onChange={(v) => set({ extend: v })} options={[{ v: "none", label: "None" }, { v: "left", label: "Left" }, { v: "right", label: "Right" }, { v: "both", label: "Both" }]} /></Row></Section>}
      {d.kind === "regression" && <Section title="Appearance"><Row label="Band width"><Seg value={o.dev ?? 2} onChange={(v) => set({ dev: v })} options={[1, 2, 3].map((v) => ({ v, label: `${v}σ` }))} /></Row></Section>}
    </>
  );
}
function TextKind(p: P) {
  const { o, set, d, ctrl } = p;
  return (
    <Section title="Text">
      <textarea
        value={d.text ?? ""} onChange={(e) => ctrl?.setTextSelected(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="Type text…" rows={2}
        className="w-full mb-1 px-2.5 py-1.5 rounded-lg bg-elevated border border-white/[0.1] outline-none text-[13px] text-white placeholder:text-[#5A5A62] resize-none focus:border-white/[0.25]"
      />
      <Row label="Color"><ColorSwatch withHex value={d.style.color} onChange={(c) => p.style({ color: c })} /></Row>
      <Row label="Size"><Seg value={o.size ?? "m"} onChange={(v) => set({ size: v })} options={[{ v: "s", label: "S" }, { v: "m", label: "M" }, { v: "l", label: "L" }]} /></Row>
      {d.kind === "text" && <Row label="Background"><Toggle on={!!o.bg} onChange={(v) => set({ bg: v })} /></Row>}
    </Section>
  );
}

// ── fib ──
function Fib(p: P) {
  const { o, set, d, ctrl } = p;
  const k = d.kind;
  const defaults = k === "fibext" ? FIBEXT_DEFAULT : FIB_DEFAULT;
  const levels = [...(o.levels ?? defaults)].sort((a, b) => a.v - b.v);
  const upd = (next: FibLevel[]) => set({ levels: next });
  const [adding, setAdding] = useState("");
  const add = () => { const v = parseFloat(adding); if (!isFinite(v) || levels.some((l) => Math.abs(l.v - v) < 1e-9)) return; upd([...levels, { v, on: true }]); setAdding(""); };
  return (
    <>
      <Section title="Color">
        <Row label="Color"><ColorSwatch withHex value={d.style.color} onChange={(c) => p.style({ color: c })} /></Row>
        <Row label="Background">
          <Num value={Math.round((o.fillAlpha ?? 0.05) * 100)} onChange={(v) => v != null && set({ fillAlpha: v / 100 })} suffix="%" min={0} max={60} width={70} />
          <Toggle on={o.fill !== false} onChange={(v) => set({ fill: v })} />
        </Row>
      </Section>
      <Section title="Text">
        <Row label="Size"><Seg value={o.labelPx ?? "s"} onChange={(v) => set({ labelPx: v })} options={[{ v: "s", label: "S" }, { v: "m", label: "M" }, { v: "l", label: "L" }]} /></Row>
        <Row label="Bold"><Chip on={!!o.bold} onClick={() => set({ bold: !o.bold })}><b>B</b></Chip></Row>
        <Row label="Position"><Select value={o.labelPos ?? "left"} width={96} onChange={(v) => set({ labelPos: v })} options={[{ v: "left", label: "Left" }, { v: "center", label: "Center" }, { v: "right", label: "Right" }]} /></Row>
      </Section>
      <Section title="Levels" right={<button onClick={() => upd(defaults.map((l) => ({ ...l })))} className="text-[11.5px] text-txt-muted hover:text-txt-primary">Reset</button>}>
        <div className="flex flex-wrap gap-1 mb-1">
          {levels.map((l, i) => (
            <Chip key={`${l.v}-${i}`} on={l.on} onClick={() => upd(levels.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))}>{o.fmtPct ? `${+(l.v * 100).toFixed(1)}%` : l.v}</Chip>
          ))}
        </div>
        <Row label="Color each level"><Toggle on={!!o.colorEach} onChange={(v) => set({ colorEach: v })} /></Row>
      </Section>
      <Collapse title="Level values" sub="edit, colour, add">
        <div className="flex flex-col gap-0.5">
          {levels.map((l, i) => (
            <div key={`${l.v}-${i}`} className="group h-7 flex items-center gap-2 rounded-md px-1 hover:bg-panel">
              <button onClick={() => upd(levels.map((x, j) => (j === i ? { ...x, on: !x.on } : x)))} className={cn("w-3.5 h-3.5 rounded-[3px] border shrink-0 flex items-center justify-center", l.on ? "bg-white border-white" : "border-white/25")}>
                {l.on && <span className="w-1.5 h-1.5 rounded-[1px] bg-black" />}
              </button>
              <Num value={l.v} width={86} onChange={(v) => v != null && !levels.some((x, j) => j !== i && Math.abs(x.v - v) < 1e-9) && upd(levels.map((x, j) => (j === i ? { ...x, v } : x)))} />
              {o.colorEach && <ColorSwatch size={20} value={l.c ?? levelColor(l.v)} onChange={(c) => upd(levels.map((x, j) => (j === i ? { ...x, c } : x)))} />}
              <button onClick={() => upd(levels.filter((_, j) => j !== i))} title="Remove level" className="ml-auto opacity-0 group-hover:opacity-100 text-txt-muted hover:text-txt-primary"><X size={12} /></button>
            </div>
          ))}
          <div className="mt-1 flex items-center gap-1.5">
            <input value={adding} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); e.stopPropagation(); }} placeholder="Add level, e.g. 0.705"
              className="flex-1 min-w-0 h-7 px-2.5 rounded-lg bg-elevated border border-white/[0.1] outline-none text-[12.5px] ds-num text-white placeholder:text-[#5A5A62]" />
            <button onClick={add} className="h-7 w-7 rounded-lg flex items-center justify-center text-txt-secondary hover:text-txt-primary hover:bg-elevated" title="Add level"><Plus size={14} /></button>
          </div>
        </div>
      </Collapse>
      <Collapse title="Lines" sub="width, style, diagonal">
        <Row label="Width"><Num value={d.style.width} onChange={(v) => v != null && p.style({ width: v })} prefix="↔" suffix="px" min={0.5} max={8} width={84} /></Row>
        <Row label="Style"><LineStyleSeg value={lineOf(d.style)} onChange={(l) => p.style(lineStyle(l))} /></Row>
      </Collapse>
      <Collapse title="More" sub="extend, reverse, log scale, format">
        {k === "fib" && <Row label="Extend"><Select value={o.extend ?? "none"} width={96} onChange={(v) => set({ extend: v })} options={[{ v: "none", label: "None" }, { v: "left", label: "Left" }, { v: "right", label: "Right" }, { v: "both", label: "Both" }]} /></Row>}
        {k === "fib" && <Row label="Reverse"><Toggle on={!!o.reverse} onChange={(v) => set({ reverse: v })} /></Row>}
        <Row label="Levels"><Toggle on={o.labels !== false} onChange={(v) => set({ labels: v })} /></Row>
        <Row label="Prices"><Toggle on={o.prices !== false} onChange={(v) => set({ prices: v })} /></Row>
        <Row label="Format"><Seg value={!!o.fmtPct} onChange={(v) => set({ fmtPct: v })} options={[{ v: false, label: "Value" }, { v: true, label: "Percent" }]} /></Row>
        {k === "fib" && <Row label="Fib levels based on log scale"><Toggle on={!!o.logFib} onChange={(v) => set({ logFib: v })} /></Row>}
        <button onClick={() => ctrl?.saveLevelsDefault(k, levels)} className="mt-1 self-start h-7 px-2.5 rounded-lg text-[12px] text-txt-secondary hover:text-txt-primary hover:bg-elevated">Use these levels by default</button>
      </Collapse>
    </>
  );
}

// ── long / short ──
function Position({ d, o, set, ctrl, style }: P) {
  const up = d.kind === "long";
  const [E, T, S] = d.pts.map((x) => x.p);
  const risk = Math.abs(E - S), rr = risk > 0 ? Math.abs(T - E) / risk : 0;
  const qty = posQty(o, risk);
  const pct = (x: number) => ((x - E) / E) * 100;
  const pts = (i: number, price: number): Pt[] => d.pts.map((q, j) => (j === i ? { ...q, p: price } : q));
  const valid = (e: number, t: number, s: number) => (up ? s < e && e < t : t < e && e < s);
  const saveDef = (patch: Partial<DrawOpts>) => { set(patch); ctrl?.savePosDefault(patch.account !== undefined ? patch.account : o.account, patch.riskPct ?? o.riskPct ?? 1); };
  const usd = o.riskIn === "usd";
  return (
    <>
      <Section title="Position">
        <Row label="Risk">
          {qty != null && <span className="text-[12px] text-[#B4B4BA] ds-num">Qty {fmtQty(qty, o.qtyDp)}</span>}
          {usd
            ? <Num value={o.riskUsd} onChange={(v) => set({ riskUsd: v })} prefix="$" width={86} placeholder="amount" />
            : <Num value={o.riskPct ?? 1} onChange={(v) => v != null && saveDef({ riskPct: v })} suffix="%" width={70} min={0.01} max={100} />}
        </Row>
        <Row label="Entry"><Num value={rp(E)} width={110} onChange={(v) => v != null && valid(v, T, S) && ctrl?.setPoints(pts(0, v))} /></Row>
        <Row label="Take profit">
          <span className="text-[11.5px] ds-num text-positive">{pct(T) >= 0 ? "+" : ""}{pct(T).toFixed(2)}%</span>
          <Num value={rp(T)} width={110} onChange={(v) => v != null && valid(E, v, S) && ctrl?.setPoints(pts(1, v))} />
        </Row>
        <Row label="Stop loss">
          <span className="text-[11.5px] ds-num text-negative">{pct(S) >= 0 ? "+" : ""}{pct(S).toFixed(2)}%</span>
          <Num value={rp(S)} width={110} onChange={(v) => v != null && valid(E, T, v) && ctrl?.setPoints(pts(2, v))} />
        </Row>
        <Row label="Risk / reward"><Num value={+rr.toFixed(2)} width={110} min={0.05} onChange={(v) => v != null && risk > 0 && ctrl?.setPoints(pts(1, up ? E + v * risk : E - v * risk))} /></Row>
      </Section>
      <Collapse title="More" defaultOpen>
        <Row label="Risk in"><Seg value={usd ? "usd" : "pct"} onChange={(v) => set({ riskIn: v })} options={[{ v: "pct", label: "%" }, { v: "usd", label: "USD" }]} /></Row>
        {!usd && <Row label="Account size"><Num value={o.account} onChange={(v) => saveDef({ account: v && v > 0 ? v : undefined })} suffix="USD" width={110} placeholder="optional" /></Row>}
        <Row label="Lot size"><Num value={o.lot} onChange={(v) => set({ lot: v && v > 0 ? v : undefined })} width={90} placeholder="none" /></Row>
        <Row label="Qty precision"><Select value={o.qtyDp ?? -1} width={90} onChange={(v) => set({ qtyDp: v < 0 ? undefined : v })} options={[{ v: -1, label: "Auto" }, ...[0, 1, 2, 3, 4, 5, 6].map((n) => ({ v: n, label: String(n) }))]} /></Row>
      </Collapse>
      <Collapse title="Style" defaultOpen>
        <Row label="Opacity"><Num value={Math.round((o.posAlpha ?? 0.16) * 100)} onChange={(v) => v != null && set({ posAlpha: v / 100 })} suffix="%" min={0} max={80} width={70} /></Row>
        <Row label="Always show labels" hint="Off: a narrow box shows only short labels until selected"><Toggle on={!!o.posAlways} onChange={(v) => set({ posAlways: v })} /></Row>
        <div className="flex flex-wrap gap-1 py-1">
          {([["target", "Target"], ["stop", "Stop"], ["points", "Points"], ["qty", "Qty"], ["rr", "Risk / reward"]] as const).map(([v, label]) => {
            const cur = o.posLabels ?? ["target", "stop", "qty", "rr"];
            return <Chip key={v} on={cur.includes(v)} onClick={() => set({ posLabels: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] })}>{label}</Chip>;
          })}
        </div>
        <Row label="Width"><Num value={d.style.width} onChange={(v) => v != null && style({ width: v })} prefix="↔" suffix="px" min={0.5} max={6} width={84} /></Row>
        <Row label="Style"><LineStyleSeg value={lineOf(d.style)} onChange={(l) => style(lineStyle(l))} /></Row>
      </Collapse>
    </>
  );
}

// ── anchored VWAP ──
function Avwap(p: P) {
  const { o, set, d } = p;
  const bands = avBands(o);
  const setBand = (i: number, patch: Partial<{ on: boolean; m: number }>) => set({ avBands: bands.map((b, j) => (j === i ? { ...b, ...patch } : b)), bands: undefined });
  return (
    <>
      <Section title="Stroke">
        <LineRows d={d} style={p.style} />
        <Row label="Color by direction"><Toggle on={!!o.byDir} onChange={(v) => set({ byDir: v })} /></Row>
        {o.byDir && <Row label="Rising color"><ColorSwatch withHex value={o.upColor ?? "#1FB880"} onChange={(c) => set({ upColor: c })} /></Row>}
        {o.byDir && <Row label="Falling color"><ColorSwatch withHex value={o.downColor ?? "#EF4444"} onChange={(c) => set({ downColor: c })} /></Row>}
      </Section>
      <Section title="Appearance">
        <Row label="Source"><Select value={o.src ?? "hlc3"} width={120} onChange={(v) => set({ src: v })} options={[{ v: "hlc3", label: "(H + L + C)/3" }, { v: "close", label: "Close" }, { v: "hl2", label: "(H + L)/2" }, { v: "ohlc4", label: "(O + H + L + C)/4" }]} /></Row>
        <Row label="Bands calculation"><span className="text-[12.5px] text-[#B4B4BA]">Standard deviation</span></Row>
        {bands.map((b, i) => (
          <Row key={i} label={`Band ${i + 1}`}>
            <Num value={b.m} onChange={(v) => v != null && setBand(i, { m: v })} prefix="×σ" min={0.1} max={6} width={80} />
            <Toggle on={b.on} onChange={(v) => setBand(i, { on: v })} />
          </Row>
        ))}
      </Section>
      <Section title="Fill">
        <Row label="Band fill">
          <Num value={Math.round((o.fillAlpha ?? 0.06) * 100)} onChange={(v) => v != null && set({ fillAlpha: v / 100 })} suffix="%" min={0} max={50} width={70} />
          <Toggle on={!!o.bandFill} onChange={(v) => set({ bandFill: v })} />
        </Row>
      </Section>
    </>
  );
}

// ── FRVP ──
const DISPLAY: { v: NonNullable<DrawOpts["display"]>; label: string; sub: string }[] = [
  { v: "total", label: "Total", sub: "All the volume, coloured by buying and selling" },
  { v: "delta", label: "Delta", sub: "Buying minus selling, coloured by the winner" },
  { v: "outline", label: "Outline", sub: "A thin line along the row ends, no bars" },
  { v: "cluster", label: "Volume cluster", sub: "One cell per row, shaded by its volume" },
  { v: "deltacluster", label: "Delta cluster", sub: "One cell per row, shaded by buying minus selling" },
  { v: "ladder", label: "Delta ladder", sub: "Selling to the left, buying to the right of a centre line" },
  { v: "none", label: "None", sub: "No rows, only the levels, the stats and the range candle" },
];
function FrvpSource({ o, set }: P) {
  const ticks = o.rowsMode === "ticks";
  return (
    <div className="grid gap-x-6" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
      <div>
        <Section title="Data">
          <Row label="Unit" hint="Volume labels and stats in dollars or in coins"><Seg value={o.unit ?? "usd"} onChange={(v) => set({ unit: v })} options={[{ v: "usd", label: "USD" }, { v: "coin", label: "Coin" }]} /></Row>
        </Section>
        <Section title="Calculation">
          <Row label="Value area" hint="Share of the range's volume inside VAH–VAL"><Num value={o.va ?? 70} onChange={(v) => v != null && set({ va: v })} suffix="%" min={5} max={99} width={70} /></Row>
          <Row label="Rows layout"><Select value={ticks ? "ticks" : "rows"} width={136} onChange={(v) => set({ rowsMode: v })} options={[{ v: "rows", label: "Number of rows" }, { v: "ticks", label: "Price per row" }]} /></Row>
          {ticks
            ? <Row label="Price per row"><Num value={o.tick} onChange={(v) => set({ tick: v && v > 0 ? v : undefined })} prefix="$" width={96} placeholder="e.g. 25" /></Row>
            : <Row label="Rows"><Num value={o.rows ?? 48} onChange={(v) => v != null && set({ rows: Math.round(v) })} min={6} max={300} width={70} /></Row>}
        </Section>
      </div>
      <div>
        <Section title="Display">
          <Row label="Display mode"><Select value={o.display ?? "total"} width={136} onChange={(v) => set({ display: v })} options={DISPLAY} /></Row>
          <Row label="Orientation"><Seg value={o.orient ?? "left"} onChange={(v) => set({ orient: v })} options={[{ v: "left", label: "Left" }, { v: "right", label: "Right" }]} /></Row>
          <Row label="Bar width" hint="Longest row as a share of the range width"><Num value={o.widthPct ?? 35} onChange={(v) => v != null && set({ widthPct: v })} suffix="%" min={5} max={100} width={70} /></Row>
          <Row label="Range candle"><Select value={o.rangeCandle ?? "none"} width={120} onChange={(v) => set({ rangeCandle: v })} options={[{ v: "none", label: "None" }, { v: "candle", label: "Candle" }, { v: "hollow", label: "Hollow" }, { v: "oc", label: "Open-Close" }]} /></Row>
        </Section>
        <Section title="Labels">
          <Row label="Show values"><Toggle on={!!o.showValues} onChange={(v) => set({ showValues: v })} /></Row>
          {o.showValues && <Row label="Value text"><Select value={o.valueText ?? "volume"} width={136} onChange={(v) => set({ valueText: v })} options={[
            { v: "volume", label: "Volume", sub: "Buying plus selling" }, { v: "bidask", label: "Bid x Ask", sub: "Selling x buying, side by side" }, { v: "delta", label: "Delta", sub: "Buying minus selling" },
            { v: "pcttotal", label: "% of total", sub: "The row's share of the profile's volume" }, { v: "pctpoc", label: "% of POC", sub: "The row as a percent of the POC row" },
          ]} /></Row>}
          {o.showValues && <Row label="Volume decimals"><Select value={o.decimals ?? -1} width={90} onChange={(v) => set({ decimals: v })} options={[{ v: -1, label: "Auto" }, ...[0, 1, 2, 3].map((n) => ({ v: n, label: String(n) }))]} /></Row>}
        </Section>
      </div>
    </div>
  );
}
/** Shown when a colour has been picked by hand: go back to following the chart theme. */
export function ThemeReset({ own, reset }: { own: string | undefined; reset: () => void }) {
  if (own === undefined) return <span className="text-[11.5px] text-[#8E8E96]">Theme</span>;
  return <button onClick={reset} className="text-[11.5px] text-[#B4B4BA] hover:text-white underline underline-offset-4 decoration-white/20">Use theme</button>;
}

function FrvpStyle({ d, o, set }: P) {
  const look = usePrefs((s) => s.look);
  const theme = themePair(look);
  const border = o.border ?? { on: o.box !== false, color: joinColor(splitColor(d.style.color).hex, 0.35), line: "dashed" as LineStyle, width: 1 };
  const dflt = FRVP_DEFAULT();
  const lv = (key: "poc" | "vah" | "val", name: string) => {
    const L: LevelStyle = o[key] ?? dflt[key]!;
    const put = (patch: Partial<LevelStyle>) => set({ [key]: { ...L, ...patch } } as Partial<DrawOpts>);
    return (
      <Section key={key} title={name} right={<Toggle on={L.on} onChange={(v) => put({ on: v })} />}>
        {L.on && (
          <>
            <Row label="Color"><ColorSwatch withHex value={L.color} onChange={(c) => put({ color: c })} /></Row>
            <Row label="Show label"><Toggle on={L.label} onChange={(v) => put({ label: v })} /></Row>
            <Row label="Naked extension" hint="Extend the line right until price trades back through it"><Toggle on={L.naked || (key === "poc" && !!o.extendPoc)} onChange={(v) => put({ naked: v })} /></Row>
          </>
        )}
      </Section>
    );
  };
  const stats = o.frvpStats ?? [];
  const STAT_LABELS: [FrvpStat, string][] = [["total", "Total"], ["delta", "Delta"], ["poc", "POC"], ["vah", "VAH"], ["val", "VAL"], ["vwap", "VWAP"], ["abovepoc", "Above POC"], ["belowpoc", "Below POC"], ["change", "Change"], ["high", "High"], ["low", "Low"], ["from", "From"], ["to", "To"]];
  return (
    <div className="grid gap-x-6" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
      <div>
        <Section title="Range">
          <Row label="Boundary lines"><Toggle on={!!o.boundary} onChange={(v) => set({ boundary: v })} /></Row>
          <Row label="Border"><Toggle on={border.on} onChange={(v) => set({ border: { ...border, on: v }, box: v })} /></Row>
          {border.on && (
            <>
              <Row label="Border color"><ColorSwatch withHex value={border.color} onChange={(c) => set({ border: { ...border, color: c } })} /></Row>
              <Row label="Border style"><LineStyleSeg value={border.line} onChange={(l) => set({ border: { ...border, line: l } })} /></Row>
              <Row label="Thickness"><Num value={border.width} onChange={(v) => v != null && set({ border: { ...border, width: v } })} prefix="↔" suffix="px" min={0.5} max={4} width={84} /></Row>
            </>
          )}
          <Row label="Background">
            {o.bg !== false && <ColorSwatch withHex value={o.bgColor ?? joinColor(splitColor(d.style.color).hex, 0.03)} onChange={(c) => set({ bgColor: c })} />}
            <Toggle on={o.bg !== false} onChange={(v) => set({ bg: v })} />
          </Row>
        </Section>
        <Section title="Colors">
          <Row label="Buy"><ThemeReset own={o.buyColor} reset={() => set({ buyColor: undefined, buyOut: undefined })} /><ColorSwatch withHex value={o.buyColor ?? theme.up} onChange={(c) => set({ buyColor: c })} /></Row>
          <Row label="Sell"><ThemeReset own={o.sellColor} reset={() => set({ sellColor: undefined, sellOut: undefined })} /><ColorSwatch withHex value={o.sellColor ?? theme.down} onChange={(c) => set({ sellColor: c })} /></Row>
          <Row label="Buy (outside VA)"><ColorSwatch withHex value={o.buyOut ?? joinColor(splitColor(o.buyColor ?? theme.up).hex, 0.15)} onChange={(c) => set({ buyOut: c })} /></Row>
          <Row label="Sell (outside VA)"><ColorSwatch withHex value={o.sellOut ?? joinColor(splitColor(o.sellColor ?? theme.down).hex, 0.15)} onChange={(c) => set({ sellOut: c })} /></Row>
        </Section>
      </div>
      <div>
        {lv("poc", "Point of control (POC)")}
        {lv("vah", "Value area high (VAH)")}
        {lv("val", "Value area low (VAL)")}
        <Section title="Profile stats">
          <div className="flex flex-wrap gap-1">
            {STAT_LABELS.map(([v, label]) => <Chip key={v} on={stats.includes(v)} onClick={() => set({ frvpStats: stats.includes(v) ? stats.filter((x) => x !== v) : [...stats, v] })}>{label}</Chip>)}
          </div>
        </Section>
      </div>
    </div>
  );
}

// ── position (coordinates) ──
const toLocal = (t: number) => { const d = new Date(t); const z = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
function Coords({ d, ctrl }: P) {
  const k = d.kind;
  const def = KINDS[k];
  if (typeof def.points !== "number" || k === "long" || k === "short") return null;
  const names = d.pts.length === 1 ? [""] : d.pts.length === 2 ? ["Start", "End"] : d.pts.map((_, i) => `Point ${i + 1}`);
  const priceOnly = k === "hline" || k === "hray";
  const timeOnly = k === "vline" || k === "frvp" || k === "regression" || k === "fibtime" || k === "drange";
  return (
    <Section title="Position">
      {d.pts.map((pt, i) => (
        <Row key={i} label={priceOnly ? "Price" : names[i] || (timeOnly ? "Time" : "Point")}>
          {!timeOnly && <Num value={rp(pt.p)} width={timeOnly || priceOnly ? 120 : 92} onChange={(v) => v != null && ctrl?.setPoint(i, { p: v })} />}
          {!priceOnly && (
            <input
              type="datetime-local"
              value={toLocal(pt.t)}
              onChange={(e) => { const t = new Date(e.target.value).getTime(); if (isFinite(t)) ctrl?.setPoint(i, { t }); }}
              onKeyDown={(e) => e.stopPropagation()}
              className="h-8 w-[146px] px-1.5 rounded-lg bg-elevated border border-white/[0.1] outline-none text-[11.5px] font-semibold ds-num text-white [color-scheme:dark]"
            />
          )}
        </Row>
      ))}
    </Section>
  );
}

// ── show on ──
const IVS = Object.entries(CHART_INTERVALS) as [string, number][];
function ShowOn({ o, set, ui }: P) {
  const all = o.ivs == null;
  const cur = new Set(o.ivs ?? IVS.map(([, ms]) => ms));
  const put = (s: Set<number>) => set({ ivs: s.size === IVS.length ? undefined : IVS.map(([, ms]) => ms).filter((ms) => s.has(ms)) });
  return (
    <Section title="Show on">
      <Row label="All intervals"><Toggle on={all} onChange={(v) => set({ ivs: v ? undefined : [ui.iv] })} /></Row>
      <div className="flex flex-wrap gap-1 py-1">
        {IVS.map(([label, ms]) => (
          <Chip key={label} on={cur.has(ms)} onClick={() => { const s = new Set(cur); if (s.has(ms)) s.delete(ms); else s.add(ms); if (s.size) put(s); }} title={ms === ui.iv ? "Current timeframe" : undefined}>
            <span className={cn(ms === ui.iv && "underline underline-offset-2")}>{label}</span>
          </Chip>
        ))}
      </div>
      <div className="flex items-center gap-3 text-[12.5px] underline-offset-4 [&>button]:underline [&>button]:decoration-white/20">
        <button onClick={() => put(new Set(IVS.filter(([, ms]) => ms >= ui.iv).map(([, ms]) => ms)))} className="text-[#B4B4BA] hover:text-white">This and above</button>
        <button onClick={() => put(new Set(IVS.filter(([, ms]) => ms <= ui.iv).map(([, ms]) => ms)))} className="text-[#B4B4BA] hover:text-white">This and below</button>
        <button onClick={() => put(new Set([ui.iv]))} className="text-[#B4B4BA] hover:text-white">Only this</button>
      </div>
    </Section>
  );
}

