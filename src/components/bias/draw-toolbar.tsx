"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLineRight,
  ChartBarHorizontal,
  ArrowUpRight,
  CaretRight,
  Cursor,
  Eye,
  EyeSlash,
  GearSix,
  Plus,
  X,
  LineSegment,
  Lock,
  LockOpen,
  Magnet,
  Minus,
  PencilSimple,
  Rectangle,
  Ruler,
  TextT,
  Trash,
  TrendDown,
  TrendUp,
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { DRAW_COLORS, FIB_DEFAULT, type DrawingController, type DrawKind, type DrawOpts, type DrawUiState, type Extend, type FibLevel, type Tool } from "./drawings";

type ToolDef = { id: DrawKind; label: string; Icon: React.ComponentType<{ size?: number }> };
const POS_TOOLS: ToolDef[] = [
  { id: "long", label: "Long position", Icon: TrendUp },
  { id: "short", label: "Short position", Icon: TrendDown },
];
const LINE_TOOLS: ToolDef[] = [
  { id: "trend", label: "Trend line", Icon: LineSegment },
  { id: "ray", label: "Ray", Icon: ArrowUpRight },
  { id: "hline", label: "Horizontal line", Icon: Minus },
  { id: "hray", label: "Horizontal ray", Icon: ArrowLineRight },
];

function FibIcon({ size = 21 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round">
      <path d="M2.5 3.5h13M2.5 7h13M2.5 10.5h13M2.5 14.5h13" />
      <path d="M4 14.5L14 3.5" strokeDasharray="1.6 2" strokeWidth={1.1} />
    </svg>
  );
}

/** Slim vertical drawing toolbar on the chart's left edge (TradingView-style). */
export function DrawToolbar({ ui, ctrl }: { ui: DrawUiState; ctrl: DrawingController | null }) {
  const [confirmClear, setConfirmClear] = useState(false);
  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 2500);
    return () => clearTimeout(t);
  }, [confirmClear]);

  const pick = (t: Tool) => ctrl?.setTool(ui.tool === t && t !== "cursor" ? "cursor" : t);

  return (
    <div className="w-[50px] shrink-0 h-full border-r border-border flex flex-col items-center gap-1 py-2 select-none">
      <Btn on={ui.tool === "cursor"} title="Cursor (Esc)" onClick={() => ctrl?.setTool("cursor")}><Cursor size={21} /></Btn>

      <ToolGroup tools={LINE_TOOLS} storeKey="mako:draw:lastLine" ui={ui} ctrl={ctrl} />
      <Btn on={ui.tool === "rect"} title="Rectangle" onClick={() => pick("rect")}><Rectangle size={21} /></Btn>
      <Btn on={ui.tool === "fib"} title="Fib retracement" onClick={() => pick("fib")}><FibIcon /></Btn>
      <Btn on={ui.tool === "measure"} title="Measure (price, %, bars, time)" onClick={() => pick("measure")}><Ruler size={21} /></Btn>
      <Btn on={ui.tool === "text"} title="Text" onClick={() => pick("text")}><TextT size={21} /></Btn>
      <ToolGroup tools={POS_TOOLS} storeKey="mako:draw:lastPos" ui={ui} ctrl={ctrl} />
      <Btn on={ui.tool === "frvp"} title="Fixed range volume profile" onClick={() => pick("frvp")}><ChartBarHorizontal size={21} /></Btn>

      <span className="w-6 h-px bg-border my-1" />

      <Btn on={ui.magnet} title={ui.magnet ? "Magnet on: snaps to candle open/high/low/close" : "Magnet off"} onClick={() => ctrl?.setMagnet(!ui.magnet)}><Magnet size={21} /></Btn>
      <Btn on={ui.locked} title={ui.locked ? "Drawings locked" : "Lock all drawings"} onClick={() => ctrl?.setLocked(!ui.locked)}>
        {ui.locked ? <Lock size={21} /> : <LockOpen size={21} />}
      </Btn>
      <Btn on={ui.hidden} title={ui.hidden ? "Show drawings" : "Hide drawings"} onClick={() => ctrl?.setHidden(!ui.hidden)}>
        {ui.hidden ? <EyeSlash size={21} /> : <Eye size={21} />}
      </Btn>
      <button
        onClick={() => { if (!ui.count) return; if (confirmClear) { ctrl?.removeAll(); setConfirmClear(false); } else setConfirmClear(true); }}
        title={!ui.count ? "No drawings on this coin" : confirmClear ? "Click again to remove every drawing on this coin" : "Remove all drawings"}
        className={cn(
          "h-9 w-9 rounded-lg flex items-center justify-center transition-colors",
          confirmClear ? "bg-negative/15 text-negative" : "text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]"
        )}
      >
        <Trash size={21} />
      </button>
    </div>
  );
}

/** A toolbar button for a family of tools: shows the last one used; the caret opens the rest. */
function ToolGroup({ tools, storeKey, ui, ctrl }: { tools: ToolDef[]; storeKey: string; ui: DrawUiState; ctrl: DrawingController | null }) {
  const [last, setLast] = useState<DrawKind>(tools[0].id);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      const v = localStorage.getItem(storeKey) as DrawKind | null;
      // Read after mount (localStorage isn't available during server render).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (v && tools.some((t) => t.id === v)) setLast(v);
    } catch { /* ignore */ }
  }, [storeKey, tools]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const choose = (t: DrawKind) => {
    setLast(t);
    try { localStorage.setItem(storeKey, t); } catch { /* ignore */ }
    setOpen(false);
    ctrl?.setTool(t);
  };
  const active = tools.find((t) => t.id === ui.tool);
  const shown = active ?? tools.find((t) => t.id === last) ?? tools[0];
  return (
    <div ref={ref} className="relative">
      <Btn on={!!active} title={shown.label} onClick={() => ctrl?.setTool(active ? "cursor" : shown.id)}><shown.Icon size={21} /></Btn>
      <button
        onClick={() => setOpen((v) => !v)}
        title="More"
        className={cn("absolute -right-[6px] top-0 h-9 w-[10px] flex items-center justify-center rounded-r-md transition-colors", open ? "text-txt-primary" : "text-txt-muted hover:text-txt-primary")}
      >
        <CaretRight size={9} weight="bold" />
      </button>
      {open && (
        <div className="absolute left-[44px] top-0 z-50 w-[196px] rounded-xl border border-border-strong bg-elevated shadow-2xl py-1.5">
          {tools.map((t) => (
            <button
              key={t.id}
              onClick={() => choose(t.id)}
              className={cn("w-full h-8 px-3 flex items-center gap-2.5 text-left text-[12.5px] transition-colors hover:bg-white/[0.05]", ui.tool === t.id ? "text-txt-primary" : "text-txt-secondary")}
            >
              <t.Icon size={16} />
              {t.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Btn({ on, title, onClick, children }: { on: boolean; title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={cn("h-9 w-9 rounded-lg flex items-center justify-center transition-colors", on ? "bg-elevated-2 text-txt-primary" : "text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]")}
    >
      {children}
    </button>
  );
}

/** Floating bar for the selected drawing: colour, width, dashed, edit text, delete. */
export function DrawSelectionBar({ ui, ctrl }: { ui: DrawUiState; ctrl: DrawingController | null }) {
  const d = ui.selected;
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  if (!d || ui.editing) return null;
  const widths = [1, 1.5, 2.5];
  const hasSettings = d.kind !== "measure" && d.kind !== "ray";
  const open = settingsFor === d.id;
  return (
    <div className="absolute bottom-10 left-1/2 -translate-x-1/2 z-30 flex flex-col-reverse items-center gap-2">
    <div className="h-9 px-2 flex items-center gap-1 rounded-full border border-border-strong bg-elevated/95 shadow-2xl">
      {d.kind !== "measure" && d.kind !== "long" && d.kind !== "short" && DRAW_COLORS.map((c) => (
        <button
          key={c}
          onClick={() => ctrl?.styleSelected({ color: c })}
          title="Colour"
          className={cn("w-5 h-5 rounded-full border-2 transition-transform hover:scale-110", d.style.color === c ? "border-white" : "border-transparent")}
          style={{ background: c }}
        />
      ))}
      {d.kind !== "text" && d.kind !== "measure" && d.kind !== "long" && d.kind !== "short" && d.kind !== "frvp" && (
        <>
          <span className="w-px h-5 bg-border mx-1" />
          {widths.map((w) => (
            <button
              key={w}
              onClick={() => ctrl?.styleSelected({ width: w })}
              title={`Line width ${w}`}
              className={cn("h-7 w-7 rounded-full flex items-center justify-center transition-colors", d.style.width === w ? "bg-elevated-2" : "hover:bg-white/[0.05]")}
            >
              <span className="w-3.5 rounded-full bg-txt-primary" style={{ height: Math.max(1, w) }} />
            </button>
          ))}
          <button
            onClick={() => ctrl?.styleSelected({ dash: !d.style.dash })}
            title={d.style.dash ? "Solid line" : "Dashed line"}
            className={cn("h-7 px-2.5 rounded-full text-[12px] font-medium transition-colors", d.style.dash ? "bg-elevated-2 text-txt-primary" : "text-txt-secondary hover:bg-white/[0.05]")}
          >
            Dashed
          </button>
        </>
      )}
      {d.kind === "text" && (
        <button onClick={() => ctrl?.editSelectedText()} title="Edit text" className="h-7 w-7 rounded-full flex items-center justify-center text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]">
          <PencilSimple size={15} />
        </button>
      )}
      {hasSettings && (
        <button
          onClick={() => setSettingsFor(open ? null : d.id)}
          title="Settings"
          className={cn("h-7 w-7 rounded-full flex items-center justify-center transition-colors", open ? "bg-elevated-2 text-txt-primary" : "text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]")}
        >
          <GearSix size={15} />
        </button>
      )}
      <span className="w-px h-5 bg-border mx-1" />
      <button onClick={() => ctrl?.deleteSelected()} title="Delete (Del)" className="h-7 w-7 rounded-full flex items-center justify-center text-txt-secondary hover:text-negative hover:bg-white/[0.05]">
        <Trash size={15} />
      </button>
    </div>
    {open && hasSettings && <DrawSettings key={d.id} d={d} ctrl={ctrl} />}
    </div>
  );
}

// ─── Per-drawing settings ────────────────────────────────────────

function Pills<T extends string | number | boolean>({ label, value, options, onChange }: { label: string; value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div>
      <div className="text-[11.5px] text-txt-muted mb-1">{label}</div>
      <div className="flex flex-wrap gap-1">
        {options.map((o) => (
          <button
            key={String(o.v)}
            onClick={() => onChange(o.v)}
            className={cn("h-7 px-3 rounded-full text-[12px] font-medium transition-colors", value === o.v ? "bg-elevated-2 text-txt-primary" : "text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]")}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
const ON_OFF = [{ v: true, label: "On" }, { v: false, label: "Off" }];
const EXTEND: { v: Extend; label: string }[] = [{ v: "none", label: "None" }, { v: "left", label: "Left" }, { v: "right", label: "Right" }, { v: "both", label: "Both" }];

function DrawSettings({ d, ctrl }: { d: NonNullable<DrawUiState["selected"]>; ctrl: DrawingController | null }) {
  const o: DrawOpts = d.opts ?? {};
  const set = (patch: Partial<DrawOpts>) => ctrl?.optsSelected(patch);
  return (
    <div onMouseDown={(e) => e.stopPropagation()} className="w-[300px] max-h-[min(520px,calc(100vh-260px))] overflow-y-auto rounded-xl border border-border-strong bg-elevated shadow-2xl p-3 flex flex-col gap-3">
      {d.kind === "fib" && <FibLevels levels={o.levels ?? FIB_DEFAULT} onChange={(levels) => set({ levels })} onDefault={(levels) => ctrl?.saveFibDefault(levels)} />}
      {(d.kind === "trend" || d.kind === "fib") && <Pills label="Extend lines" value={o.extend ?? "none"} options={EXTEND} onChange={(v) => set({ extend: v })} />}
      {d.kind === "fib" && (
        <>
          <Pills label="Prices on labels" value={o.prices !== false} options={ON_OFF} onChange={(v) => set({ prices: v })} />
          <Pills label="Background fill" value={o.fill !== false} options={ON_OFF} onChange={(v) => set({ fill: v })} />
          <Pills label="Direction" value={!!o.reverse} options={[{ v: false, label: "Normal" }, { v: true, label: "Reversed" }]} onChange={(v) => set({ reverse: v })} />
        </>
      )}
      {d.kind === "rect" && <Pills label="Fill" value={o.fill !== false} options={ON_OFF} onChange={(v) => set({ fill: v })} />}
      {(d.kind === "hline" || d.kind === "hray") && <Pills label="Price label on axis" value={o.axisLabel !== false} options={ON_OFF} onChange={(v) => set({ axisLabel: v })} />}
      {(d.kind === "long" || d.kind === "short") && (
        <PositionSettings opts={o} onChange={(patch) => { set(patch); ctrl?.savePosDefault(patch.account !== undefined ? patch.account : o.account, patch.riskPct ?? o.riskPct ?? 1); }} />
      )}
      {d.kind === "frvp" && (
        <>
          <Pills label="Rows" value={o.rows ?? 48} options={[{ v: 24, label: "24" }, { v: 48, label: "48" }, { v: 80, label: "80" }, { v: 120, label: "120" }]} onChange={(v) => set({ rows: v })} />
          <Pills label="Width" value={o.widthPct ?? 35} options={[{ v: 20, label: "Narrow" }, { v: 35, label: "Medium" }, { v: 55, label: "Wide" }]} onChange={(v) => set({ widthPct: v })} />
          <Pills label="Range box" value={o.box !== false} options={ON_OFF} onChange={(v) => set({ box: v })} />
          <Pills label="Extend POC right" value={!!o.extendPoc} options={ON_OFF} onChange={(v) => set({ extendPoc: v })} />
        </>
      )}
      {d.kind === "text" && (
        <>
          <Pills label="Size" value={o.size ?? "m"} options={[{ v: "s", label: "Small" }, { v: "m", label: "Medium" }, { v: "l", label: "Large" }]} onChange={(v) => set({ size: v })} />
          <Pills label="Background" value={!!o.bg} options={ON_OFF} onChange={(v) => set({ bg: v })} />
        </>
      )}
    </div>
  );
}

/** Account size + risk % → position size on the long/short box. Saved as the default for new positions. */
function PositionSettings({ opts, onChange }: { opts: DrawOpts; onChange: (p: Partial<DrawOpts>) => void }) {
  const [acct, setAcct] = useState(opts.account ? String(opts.account) : "");
  const commit = () => {
    const v = parseFloat(acct.replace(/[,$\s]/g, ""));
    onChange({ account: isFinite(v) && v > 0 ? v : undefined });
  };
  const risk = opts.riskPct ?? 1;
  return (
    <>
      <div>
        <div className="text-[11.5px] text-txt-muted mb-1">Account size (USD)</div>
        <input
          value={acct}
          onChange={(e) => setAcct(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); e.stopPropagation(); }}
          placeholder="e.g. 25000 (optional)"
          className="w-full h-8 px-3 rounded-full bg-panel border border-border outline-none text-[12.5px] ds-num text-txt-primary placeholder:text-txt-dim"
        />
        <div className="mt-1 text-[11px] text-txt-dim">Set it to see position size and dollar P&amp;L on the box.</div>
      </div>
      <div>
        <div className="text-[11.5px] text-txt-muted mb-1">Risk per trade</div>
        <div className="flex flex-wrap gap-1">
          {[0.25, 0.5, 1, 2, 3].map((r) => (
            <button
              key={r}
              onClick={() => onChange({ riskPct: r })}
              className={cn("h-7 px-3 rounded-full text-[12px] font-medium ds-num transition-colors", risk === r ? "bg-elevated-2 text-txt-primary" : "text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]")}
            >
              {r}%
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

/** Editable fib level list: toggle, edit value, remove, add, reset, save as default. */
function FibLevels({ levels, onChange, onDefault }: { levels: FibLevel[]; onChange: (l: FibLevel[]) => void; onDefault: (l: FibLevel[]) => void }) {
  const [saved, setSaved] = useState(false);
  const [adding, setAdding] = useState("");
  const sorted = [...levels].sort((a, b) => a.v - b.v);
  const update = (i: number, patch: Partial<FibLevel>) => onChange(sorted.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const add = () => {
    const v = parseFloat(adding);
    if (!isFinite(v) || sorted.some((l) => Math.abs(l.v - v) < 1e-9)) return;
    onChange([...sorted, { v, on: true }]);
    setAdding("");
  };
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[11.5px] text-txt-muted">Levels</span>
        <button onClick={() => onChange(FIB_DEFAULT.map((l) => ({ ...l })))} className="text-[11.5px] text-txt-muted hover:text-txt-primary">Reset</button>
      </div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-1">
        {sorted.map((l, i) => (
          <div key={`${l.v}-${i}`} className="group h-7 flex items-center gap-1.5 rounded-md px-1.5 hover:bg-white/[0.04]">
            <button
              onClick={() => update(i, { on: !l.on })}
              className={cn("w-3.5 h-3.5 rounded-[3px] border shrink-0 flex items-center justify-center", l.on ? "bg-accent border-accent" : "border-border-strong")}
              title={l.on ? "Hide level" : "Show level"}
            >
              {l.on && <span className="w-1.5 h-1.5 rounded-[1px] bg-black" />}
            </button>
            <LevelInput value={l.v} onCommit={(v) => { if (!sorted.some((x, j) => j !== i && Math.abs(x.v - v) < 1e-9)) update(i, { v }); }} />
            <button onClick={() => onChange(sorted.filter((_, j) => j !== i))} title="Remove level" className="opacity-0 group-hover:opacity-100 text-txt-muted hover:text-txt-primary">
              <X size={12} />
            </button>
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        <input
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") add(); e.stopPropagation(); }}
          placeholder="Add level, e.g. 0.705"
          className="flex-1 min-w-0 h-7 px-2.5 rounded-full bg-panel border border-border outline-none text-[12px] ds-num text-txt-primary placeholder:text-txt-dim"
        />
        <button onClick={add} className="h-7 w-7 rounded-full flex items-center justify-center text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]" title="Add level"><Plus size={14} /></button>
      </div>
      <button
        onClick={() => { onDefault(sorted); setSaved(true); setTimeout(() => setSaved(false), 1500); }}
        className="mt-2 h-7 px-3 rounded-full text-[12px] font-medium text-txt-secondary hover:text-txt-primary hover:bg-white/[0.05]"
      >
        {saved ? "Saved for new fibs" : "Use these levels for new fibs"}
      </button>
    </div>
  );
}

function LevelInput({ value, onCommit }: { value: number; onCommit: (v: number) => void }) {
  const [txt, setTxt] = useState(String(value));
  const [was, setWas] = useState(value);
  if (was !== value) { setWas(value); setTxt(String(value)); }
  const commit = () => { const v = parseFloat(txt); if (isFinite(v)) onCommit(v); else setTxt(String(value)); };
  return (
    <input
      value={txt}
      onChange={(e) => setTxt(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); e.stopPropagation(); }}
      className="w-full min-w-0 bg-transparent outline-none text-[12.5px] ds-num text-txt-primary"
    />
  );
}

/** In-place text box for a text drawing. Enter saves, Esc / empty discards. */
export function DrawTextEditor({ ui, ctrl }: { ui: DrawUiState; ctrl: DrawingController | null }) {
  const e = ui.editing;
  const [val, setVal] = useState(e?.text ?? "");
  const [forId, setForId] = useState(e?.id ?? null);
  if ((e?.id ?? null) !== forId) { setForId(e?.id ?? null); setVal(e?.text ?? ""); }
  if (!e) return null;
  const color = ui.selected?.style.color ?? "#EDEDEF";
  const px = { s: 11.5, m: 13, l: 16 }[ui.selected?.opts?.size ?? "m"];
  return (
    <input
      autoFocus
      value={val}
      onChange={(ev) => setVal(ev.target.value)}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") ctrl?.commitText(e.id, val);
        if (ev.key === "Escape") ctrl?.commitText(e.id, e.text);
        ev.stopPropagation();
      }}
      onBlur={() => ctrl?.commitText(e.id, val)}
      placeholder="Type a note"
      className="absolute z-40 h-[22px] min-w-[120px] px-1 -ml-1 rounded bg-[#0B0B0D]/90 border border-border-strong outline-none text-[13px] font-medium placeholder:text-txt-dim"
      style={{ left: e.x, top: e.y - 11, color, fontSize: px, width: Math.max(120, val.length * px * 0.6 + 24) }}
    />
  );
}
