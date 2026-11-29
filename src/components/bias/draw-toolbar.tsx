"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLineRight,
  ArrowUpRight,
  CaretRight,
  Cursor,
  Eye,
  EyeSlash,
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
} from "@phosphor-icons/react";
import { cn } from "@/lib/utils";
import { DRAW_COLORS, type DrawingController, type DrawKind, type DrawUiState, type Tool } from "./drawings";

const LINE_TOOLS: { id: DrawKind; label: string; Icon: React.ComponentType<{ size?: number }> }[] = [
  { id: "trend", label: "Trend line", Icon: LineSegment },
  { id: "ray", label: "Ray", Icon: ArrowUpRight },
  { id: "hline", label: "Horizontal line", Icon: Minus },
  { id: "hray", label: "Horizontal ray", Icon: ArrowLineRight },
];

function FibIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round">
      <path d="M2.5 3.5h13M2.5 7h13M2.5 10.5h13M2.5 14.5h13" />
      <path d="M4 14.5L14 3.5" strokeDasharray="1.6 2" strokeWidth={1.1} />
    </svg>
  );
}

/** Slim vertical drawing toolbar on the chart's left edge (TradingView-style). */
export function DrawToolbar({ ui, ctrl }: { ui: DrawUiState; ctrl: DrawingController | null }) {
  const [lastLine, setLastLine] = useState<DrawKind>("trend");
  const [flyout, setFlyout] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const flyRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const v = localStorage.getItem("mako:draw:lastLine") as DrawKind | null;
      // Read after mount (localStorage isn't available during server render).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (v && LINE_TOOLS.some((t) => t.id === v)) setLastLine(v);
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    if (!flyout) return;
    const close = (e: MouseEvent) => { if (flyRef.current && !flyRef.current.contains(e.target as Node)) setFlyout(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [flyout]);
  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 2500);
    return () => clearTimeout(t);
  }, [confirmClear]);

  const pick = (t: Tool) => ctrl?.setTool(ui.tool === t && t !== "cursor" ? "cursor" : t);
  const pickLine = (t: DrawKind) => {
    setLastLine(t);
    try { localStorage.setItem("mako:draw:lastLine", t); } catch { /* ignore */ }
    setFlyout(false);
    ctrl?.setTool(t);
  };
  const line = LINE_TOOLS.find((t) => t.id === lastLine)!;
  const lineActive = LINE_TOOLS.some((t) => t.id === ui.tool);
  const activeLine = LINE_TOOLS.find((t) => t.id === ui.tool) ?? line;

  return (
    <div className="w-[42px] shrink-0 h-full border-r border-border flex flex-col items-center gap-0.5 py-1.5 select-none">
      <Btn on={ui.tool === "cursor"} title="Cursor (Esc)" onClick={() => ctrl?.setTool("cursor")}><Cursor size={18} /></Btn>

      <div ref={flyRef} className="relative">
        <div className="flex items-stretch">
          <Btn on={lineActive} title={activeLine.label} onClick={() => pick(activeLine.id)}><activeLine.Icon size={18} /></Btn>
          <button
            onClick={() => setFlyout((v) => !v)}
            title="More lines"
            className={cn("absolute -right-[5px] top-0 h-8 w-[9px] flex items-center justify-center rounded-r-md transition-colors", flyout ? "text-txt-primary" : "text-txt-dim hover:text-txt-primary")}
          >
            <CaretRight size={8} weight="bold" />
          </button>
        </div>
        {flyout && (
          <div className="absolute left-[38px] top-0 z-50 w-[188px] rounded-xl border border-border-strong bg-elevated shadow-2xl py-1.5">
            {LINE_TOOLS.map((t) => (
              <button
                key={t.id}
                onClick={() => pickLine(t.id)}
                className={cn("w-full h-8 px-3 flex items-center gap-2.5 text-left text-[12.5px] transition-colors hover:bg-white/[0.05]", ui.tool === t.id ? "text-txt-primary" : "text-txt-secondary")}
              >
                <t.Icon size={16} />
                {t.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <Btn on={ui.tool === "rect"} title="Rectangle" onClick={() => pick("rect")}><Rectangle size={18} /></Btn>
      <Btn on={ui.tool === "fib"} title="Fib retracement" onClick={() => pick("fib")}><FibIcon /></Btn>
      <Btn on={ui.tool === "measure"} title="Measure (price, %, bars, time)" onClick={() => pick("measure")}><Ruler size={18} /></Btn>
      <Btn on={ui.tool === "text"} title="Text" onClick={() => pick("text")}><TextT size={18} /></Btn>

      <span className="w-5 h-px bg-border my-1" />

      <Btn on={ui.magnet} title={ui.magnet ? "Magnet on: snaps to candle open/high/low/close" : "Magnet off"} onClick={() => ctrl?.setMagnet(!ui.magnet)}><Magnet size={18} /></Btn>
      <Btn on={ui.locked} title={ui.locked ? "Drawings locked" : "Lock all drawings"} onClick={() => ctrl?.setLocked(!ui.locked)}>
        {ui.locked ? <Lock size={18} /> : <LockOpen size={18} />}
      </Btn>
      <Btn on={ui.hidden} title={ui.hidden ? "Show drawings" : "Hide drawings"} onClick={() => ctrl?.setHidden(!ui.hidden)}>
        {ui.hidden ? <EyeSlash size={18} /> : <Eye size={18} />}
      </Btn>
      <button
        disabled={!ui.count}
        onClick={() => { if (confirmClear) { ctrl?.removeAll(); setConfirmClear(false); } else setConfirmClear(true); }}
        title={confirmClear ? "Click again to remove every drawing on this coin" : "Remove all drawings"}
        className={cn(
          "h-8 w-8 rounded-md flex items-center justify-center transition-colors",
          !ui.count ? "text-txt-dim opacity-40 cursor-default" : confirmClear ? "bg-negative/15 text-negative" : "text-txt-muted hover:text-txt-primary hover:bg-white/[0.05]"
        )}
      >
        <Trash size={18} />
      </button>
    </div>
  );
}

function Btn({ on, title, onClick, children }: { on: boolean; title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className={cn("h-8 w-8 rounded-md flex items-center justify-center transition-colors", on ? "bg-elevated-2 text-txt-primary" : "text-txt-muted hover:text-txt-primary hover:bg-white/[0.05]")}
    >
      {children}
    </button>
  );
}

/** Floating bar for the selected drawing: colour, width, dashed, edit text, delete. */
export function DrawSelectionBar({ ui, ctrl }: { ui: DrawUiState; ctrl: DrawingController | null }) {
  const d = ui.selected;
  if (!d || ui.editing) return null;
  const widths = [1, 1.5, 2.5];
  return (
    <div className="absolute top-2 left-1/2 -translate-x-1/2 z-30 h-9 px-2 flex items-center gap-1 rounded-full border border-border-strong bg-elevated/95 shadow-2xl">
      {DRAW_COLORS.map((c) => (
        <button
          key={c}
          onClick={() => ctrl?.styleSelected({ color: c })}
          title="Colour"
          className={cn("w-5 h-5 rounded-full border-2 transition-transform hover:scale-110", d.style.color === c ? "border-white" : "border-transparent")}
          style={{ background: c }}
        />
      ))}
      {d.kind !== "text" && d.kind !== "measure" && (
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
      <span className="w-px h-5 bg-border mx-1" />
      <button onClick={() => ctrl?.deleteSelected()} title="Delete (Del)" className="h-7 w-7 rounded-full flex items-center justify-center text-txt-secondary hover:text-negative hover:bg-white/[0.05]">
        <Trash size={15} />
      </button>
    </div>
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
      style={{ left: e.x, top: e.y - 11, color, width: Math.max(120, val.length * 7.6 + 24) }}
    />
  );
}
